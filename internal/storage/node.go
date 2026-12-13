package storage

import (
	"crypto/sha256"
	"crypto/subtle"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"net/url"
	"os"
	"path"
	"path/filepath"
	"sort"
	"strconv"
	"strings"
	"sync"
	"time"
)

const (
	RoleMain     = "main"
	RoleStandby  = "standby"
	RoleArchived = "archived"

	versionsDirName = ".versions"
)

// Config holds configuration for a storage node server (#2 Main, #3 Standby, or #4 Archived).
type Config struct {
	NodeID        string
	Name          string
	Role          string
	Port          string
	DataDir       string
	PublicURL     string
	InternalToken string
}

// FileEntry describes an active file stored on a storage node.
type FileEntry struct {
	Path    string    `json:"path"`
	Name    string    `json:"name"`
	Folder  string    `json:"folder"`
	Size    int64     `json:"size"`
	SHA256  string    `json:"sha256"`
	ModTime time.Time `json:"mod_time"`
	URL     string    `json:"url"`
}

// VersionEntry describes an immutable version snapshot stored on the archived node.
type VersionEntry struct {
	OriginalPath  string    `json:"original_path"`
	VersionName   string    `json:"version_name"`
	VersionPath   string    `json:"version_path"`
	VersionNumber int       `json:"version_number"`
	Size          int64     `json:"size"`
	SHA256        string    `json:"sha256"`
	ModTime       time.Time `json:"mod_time"`
	URL           string    `json:"url"`
}

// TreeResponse is returned by GET /storage/tree.
type TreeResponse struct {
	NodeID    string         `json:"node_id"`
	Name      string         `json:"name"`
	Role      string         `json:"role"`
	PublicURL string         `json:"public_url"`
	Folders   []string       `json:"folders"`
	Files     []FileEntry    `json:"files"`
	Versions  []VersionEntry `json:"versions"`
}

// HealthResponse is returned by GET /health.
type HealthResponse struct {
	NodeID       string `json:"node_id"`
	Name         string `json:"name"`
	Role         string `json:"role"`
	Status       string `json:"status"`
	PublicURL    string `json:"public_url"`
	FolderCount  int    `json:"folder_count"`
	FileCount    int    `json:"file_count"`
	VersionCount int    `json:"version_count"`
	TotalBytes   int64  `json:"total_bytes"`
}

// UploadResponse is returned after uploading or writing a file.
type UploadResponse struct {
	Path          string `json:"path"`
	Size          int64  `json:"size"`
	SHA256        string `json:"sha256"`
	URL           string `json:"url"`
	VersionNumber int    `json:"version_number,omitempty"`
	VersionPath   string `json:"version_path,omitempty"`
	VersionURL    string `json:"version_url,omitempty"`
}

// Node implements the HTTP storage node handler.
type Node struct {
	cfg Config
	mu  sync.Mutex
	mux *http.ServeMux
}

// NewNode creates and initializes a storage node backed by cfg.DataDir.
func NewNode(cfg Config) (*Node, error) {
	if cfg.NodeID == "" {
		return nil, errors.New("node_id is required")
	}
	if cfg.Role != RoleMain && cfg.Role != RoleStandby && cfg.Role != RoleArchived {
		return nil, fmt.Errorf("invalid role %q: must be main, standby, or archived", cfg.Role)
	}
	if cfg.DataDir == "" {
		return nil, errors.New("data_dir is required")
	}
	absDir, err := filepath.Abs(cfg.DataDir)
	if err != nil {
		return nil, fmt.Errorf("resolve data_dir: %w", err)
	}
	cfg.DataDir = absDir
	cfg.PublicURL = strings.TrimRight(cfg.PublicURL, "/")

	if err := os.MkdirAll(cfg.DataDir, 0o755); err != nil {
		return nil, fmt.Errorf("create data_dir: %w", err)
	}
	if cfg.Role == RoleArchived {
		if err := os.MkdirAll(filepath.Join(cfg.DataDir, versionsDirName), 0o755); err != nil {
			return nil, fmt.Errorf("create versions dir: %w", err)
		}
	}

	n := &Node{
		cfg: cfg,
		mux: http.NewServeMux(),
	}
	n.routes()
	return n, nil
}

// Handler returns the HTTP handler wrapped with CORS headers and optional internal token auth.
func (n *Node) Handler() http.Handler {
	return withCORS(withInternalAuth(n.cfg.InternalToken, n.mux))
}

func (n *Node) routes() {
	n.mux.HandleFunc("GET /health", n.handleHealth)
	n.mux.HandleFunc("GET /storage/tree", n.handleTree)
	n.mux.HandleFunc("POST /storage/folders", n.handleCreateFolder)
	n.mux.HandleFunc("DELETE /storage/folders", n.handleDeleteFolder)
	n.mux.HandleFunc("POST /storage/files", n.handleUploadFileMultipart)
	n.mux.HandleFunc("PUT /storage/files", n.handleUploadFileRaw)
	n.mux.HandleFunc("DELETE /storage/files", n.handleDeleteFile)
	n.mux.HandleFunc("GET /storage/files/{path...}", n.handleGetFile)
	n.mux.HandleFunc("GET /storage/versions/{path...}", n.handleGetVersion)
}

// SanitizeRelPath validates and normalizes a relative storage path, preserving spaces.
func SanitizeRelPath(raw string) (string, error) {
	if strings.ContainsRune(raw, 0) {
		return "", errors.New("invalid path: null byte")
	}
	s := strings.TrimSpace(raw)
	s = strings.ReplaceAll(s, "\\", "/")
	if s == "" {
		return "", errors.New("path cannot be empty")
	}
	if strings.HasPrefix(s, "/") {
		return "", errors.New("path must be relative")
	}
	parts := strings.Split(s, "/")
	cleaned := make([]string, 0, len(parts))
	for _, p := range parts {
		if p == "" || p == "." {
			continue
		}
		if p == ".." {
			return "", errors.New("path traversal not allowed")
		}
		if p == versionsDirName {
			return "", errors.New("reserved directory name")
		}
		cleaned = append(cleaned, p)
	}
	if len(cleaned) == 0 {
		return "", errors.New("path cannot be empty")
	}
	return strings.Join(cleaned, "/"), nil
}

// EscapeRelPath URL-escapes each segment of a relative path (preserving slashes).
func EscapeRelPath(rel string) string {
	if rel == "" {
		return ""
	}
	parts := strings.Split(rel, "/")
	for i, p := range parts {
		parts[i] = url.PathEscape(p)
	}
	return strings.Join(parts, "/")
}

func (n *Node) fileURL(rel string) string {
	return n.cfg.PublicURL + "/storage/files/" + EscapeRelPath(rel)
}

func (n *Node) versionURL(rel string) string {
	return n.cfg.PublicURL + "/storage/versions/" + EscapeRelPath(rel)
}

func (n *Node) absPath(rel string) string {
	return filepath.Join(n.cfg.DataDir, filepath.FromSlash(rel))
}

func (n *Node) versionsRoot() string {
	return filepath.Join(n.cfg.DataDir, versionsDirName)
}

func (n *Node) handleHealth(w http.ResponseWriter, r *http.Request) {
	tree, err := n.buildTree()
	if err != nil {
		writeJSONError(w, http.StatusInternalServerError, err.Error())
		return
	}
	var totalBytes int64
	for _, f := range tree.Files {
		totalBytes += f.Size
	}
	writeJSON(w, http.StatusOK, HealthResponse{
		NodeID:       n.cfg.NodeID,
		Name:         n.cfg.Name,
		Role:         n.cfg.Role,
		Status:       "online",
		PublicURL:    n.cfg.PublicURL,
		FolderCount:  len(tree.Folders),
		FileCount:    len(tree.Files),
		VersionCount: len(tree.Versions),
		TotalBytes:   totalBytes,
	})
}

func (n *Node) handleTree(w http.ResponseWriter, r *http.Request) {
	tree, err := n.buildTree()
	if err != nil {
		writeJSONError(w, http.StatusInternalServerError, err.Error())
		return
	}
	writeJSON(w, http.StatusOK, tree)
}

func (n *Node) buildTree() (TreeResponse, error) {
	n.mu.Lock()
	defer n.mu.Unlock()

	resp := TreeResponse{
		NodeID:    n.cfg.NodeID,
		Name:      n.cfg.Name,
		Role:      n.cfg.Role,
		PublicURL: n.cfg.PublicURL,
		Folders:   []string{},
		Files:     []FileEntry{},
		Versions:  []VersionEntry{},
	}

	err := filepath.WalkDir(n.cfg.DataDir, func(p string, d os.DirEntry, err error) error {
		if err != nil {
			return err
		}
		if p == n.cfg.DataDir {
			return nil
		}
		relFS, err := filepath.Rel(n.cfg.DataDir, p)
		if err != nil {
			return err
		}
		rel := filepath.ToSlash(relFS)
		if rel == versionsDirName || strings.HasPrefix(rel, versionsDirName+"/") {
			if d.IsDir() {
				return filepath.SkipDir
			}
			return nil
		}
		if d.IsDir() {
			resp.Folders = append(resp.Folders, rel)
			return nil
		}
		// Skip transient temp files created during atomic writes.
		if strings.HasPrefix(d.Name(), ".tmp-") {
			return nil
		}
		info, err := d.Info()
		if err != nil {
			return err
		}
		sum, err := hashFile(p)
		if err != nil {
			return err
		}
		folder := path.Dir(rel)
		if folder == "." {
			folder = ""
		}
		resp.Files = append(resp.Files, FileEntry{
			Path:    rel,
			Name:    path.Base(rel),
			Folder:  folder,
			Size:    info.Size(),
			SHA256:  sum,
			ModTime: info.ModTime().UTC(),
			URL:     n.fileURL(rel),
		})
		return nil
	})
	if err != nil {
		return resp, err
	}

	if n.cfg.Role == RoleArchived {
		vRoot := n.versionsRoot()
		if _, statErr := os.Stat(vRoot); statErr == nil {
			err = filepath.WalkDir(vRoot, func(p string, d os.DirEntry, err error) error {
				if err != nil || p == vRoot || d.IsDir() {
					return err
				}
				relFS, err := filepath.Rel(vRoot, p)
				if err != nil {
					return err
				}
				vRel := filepath.ToSlash(relFS)
				origPath := path.Dir(vRel)
				if origPath == "." {
					origPath = ""
				}
				vName := path.Base(vRel)
				info, err := d.Info()
				if err != nil {
					return err
				}
				sum, err := hashFile(p)
				if err != nil {
					return err
				}
				resp.Versions = append(resp.Versions, VersionEntry{
					OriginalPath:  origPath,
					VersionName:   vName,
					VersionPath:   vRel,
					VersionNumber: parseVersionNumber(vName),
					Size:          info.Size(),
					SHA256:        sum,
					ModTime:       info.ModTime().UTC(),
					URL:           n.versionURL(vRel),
				})
				return nil
			})
			if err != nil {
				return resp, err
			}
		}
	}

	sort.Strings(resp.Folders)
	sort.Slice(resp.Files, func(i, j int) bool { return resp.Files[i].Path < resp.Files[j].Path })
	sort.Slice(resp.Versions, func(i, j int) bool {
		if resp.Versions[i].OriginalPath == resp.Versions[j].OriginalPath {
			return resp.Versions[i].VersionNumber < resp.Versions[j].VersionNumber
		}
		return resp.Versions[i].OriginalPath < resp.Versions[j].OriginalPath
	})

	return resp, nil
}

func (n *Node) handleCreateFolder(w http.ResponseWriter, r *http.Request) {
	var req struct {
		Path string `json:"path"`
	}
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
		writeJSONError(w, http.StatusBadRequest, "invalid json body")
		return
	}
	rel, err := SanitizeRelPath(req.Path)
	if err != nil {
		writeJSONError(w, http.StatusBadRequest, err.Error())
		return
	}

	n.mu.Lock()
	defer n.mu.Unlock()
	if err := os.MkdirAll(n.absPath(rel), 0o755); err != nil {
		writeJSONError(w, http.StatusInternalServerError, err.Error())
		return
	}

	writeJSON(w, http.StatusCreated, map[string]string{
		"status": "created",
		"path":   rel,
		"url":    n.fileURL(rel),
	})
}

func (n *Node) handleDeleteFolder(w http.ResponseWriter, r *http.Request) {
	rel, err := SanitizeRelPath(r.URL.Query().Get("path"))
	if err != nil {
		writeJSONError(w, http.StatusBadRequest, err.Error())
		return
	}
	force := r.URL.Query().Get("force") == "true"

	n.mu.Lock()
	defer n.mu.Unlock()

	target := n.absPath(rel)
	info, err := os.Stat(target)
	if os.IsNotExist(err) {
		writeJSON(w, http.StatusOK, map[string]string{"status": "already_absent", "path": rel})
		return
	}
	if err != nil {
		writeJSONError(w, http.StatusInternalServerError, err.Error())
		return
	}
	if !info.IsDir() {
		writeJSONError(w, http.StatusBadRequest, "target is not a directory")
		return
	}

	if n.cfg.Role == RoleArchived && !force {
		writeJSON(w, http.StatusOK, map[string]string{
			"status":  "preserved",
			"path":    rel,
			"message": "archived storage retains deleted folders",
		})
		return
	}

	// If archived with force=true (manual Sync TC#4), snapshot all files before pruning active folder.
	if n.cfg.Role == RoleArchived && force {
		if err := n.snapshotDirFilesLocked(target, rel); err != nil {
			writeJSONError(w, http.StatusInternalServerError, err.Error())
			return
		}
	}

	if err := os.RemoveAll(target); err != nil {
		writeJSONError(w, http.StatusInternalServerError, err.Error())
		return
	}
	writeJSON(w, http.StatusOK, map[string]string{"status": "deleted", "path": rel})
}

func (n *Node) handleUploadFileMultipart(w http.ResponseWriter, r *http.Request) {
	if err := r.ParseMultipartForm(128 << 20); err != nil {
		writeJSONError(w, http.StatusBadRequest, "invalid multipart form")
		return
	}
	rawPath := r.FormValue("path")
	file, header, err := r.FormFile("file")
	if err != nil {
		writeJSONError(w, http.StatusBadRequest, "file field is required")
		return
	}
	defer file.Close()

	if strings.TrimSpace(rawPath) == "" {
		rawPath = header.Filename
	}
	rel, err := SanitizeRelPath(rawPath)
	if err != nil {
		writeJSONError(w, http.StatusBadRequest, err.Error())
		return
	}
	n.writeUploadedFile(w, rel, file)
}

func (n *Node) handleUploadFileRaw(w http.ResponseWriter, r *http.Request) {
	rel, err := SanitizeRelPath(r.URL.Query().Get("path"))
	if err != nil {
		writeJSONError(w, http.StatusBadRequest, err.Error())
		return
	}
	defer r.Body.Close()
	n.writeUploadedFile(w, rel, r.Body)
}

func (n *Node) writeUploadedFile(w http.ResponseWriter, rel string, src io.Reader) {
	n.mu.Lock()
	defer n.mu.Unlock()

	dst := n.absPath(rel)
	parent := filepath.Dir(dst)
	if err := os.MkdirAll(parent, 0o755); err != nil {
		writeJSONError(w, http.StatusInternalServerError, err.Error())
		return
	}

	tmp, err := os.CreateTemp(parent, ".tmp-*")
	if err != nil {
		writeJSONError(w, http.StatusInternalServerError, err.Error())
		return
	}
	tmpPath := tmp.Name()
	cleanupTmp := true
	defer func() {
		if cleanupTmp {
			_ = os.Remove(tmpPath)
		}
	}()

	hasher := sha256.New()
	size, err := io.Copy(io.MultiWriter(tmp, hasher), src)
	if closeErr := tmp.Close(); closeErr != nil && err == nil {
		err = closeErr
	}
	if err != nil {
		writeJSONError(w, http.StatusInternalServerError, err.Error())
		return
	}
	if err := os.Rename(tmpPath, dst); err != nil {
		writeJSONError(w, http.StatusInternalServerError, err.Error())
		return
	}
	cleanupTmp = false
	sum := hex.EncodeToString(hasher.Sum(nil))

	resp := UploadResponse{
		Path:   rel,
		Size:   size,
		SHA256: sum,
		URL:    n.fileURL(rel),
	}

	if n.cfg.Role == RoleArchived {
		vNum, vRel, err := n.createVersionSnapshotLocked(rel, dst)
		if err != nil {
			writeJSONError(w, http.StatusInternalServerError, err.Error())
			return
		}
		resp.VersionNumber = vNum
		resp.VersionPath = vRel
		resp.VersionURL = n.versionURL(vRel)
	}

	writeJSON(w, http.StatusCreated, resp)
}

func (n *Node) handleGetFile(w http.ResponseWriter, r *http.Request) {
	raw := r.PathValue("path")
	if unescaped, err := url.PathUnescape(raw); err == nil {
		raw = unescaped
	}
	rel, err := SanitizeRelPath(raw)
	if err != nil {
		writeJSONError(w, http.StatusBadRequest, err.Error())
		return
	}
	target := n.absPath(rel)
	info, err := os.Stat(target)
	if err != nil || info.IsDir() {
		writeJSONError(w, http.StatusNotFound, "file not found")
		return
	}
	http.ServeFile(w, r, target)
}

func (n *Node) handleGetVersion(w http.ResponseWriter, r *http.Request) {
	raw := r.PathValue("path")
	if unescaped, err := url.PathUnescape(raw); err == nil {
		raw = unescaped
	}
	rel, err := SanitizeRelPath(raw)
	if err != nil {
		writeJSONError(w, http.StatusBadRequest, err.Error())
		return
	}
	target := filepath.Join(n.versionsRoot(), filepath.FromSlash(rel))
	info, err := os.Stat(target)
	if err != nil || info.IsDir() {
		writeJSONError(w, http.StatusNotFound, "version not found")
		return
	}
	http.ServeFile(w, r, target)
}

func (n *Node) handleDeleteFile(w http.ResponseWriter, r *http.Request) {
	rel, err := SanitizeRelPath(r.URL.Query().Get("path"))
	if err != nil {
		writeJSONError(w, http.StatusBadRequest, err.Error())
		return
	}
	force := r.URL.Query().Get("force") == "true"

	n.mu.Lock()
	defer n.mu.Unlock()

	target := n.absPath(rel)
	info, err := os.Stat(target)
	if os.IsNotExist(err) {
		writeJSON(w, http.StatusOK, map[string]any{
			"status": "already_absent",
			"path":   rel,
		})
		return
	}
	if err != nil {
		writeJSONError(w, http.StatusInternalServerError, err.Error())
		return
	}
	if info.IsDir() {
		writeJSONError(w, http.StatusBadRequest, "target is a directory")
		return
	}

	if n.cfg.Role == RoleArchived {
		if err := n.ensureLatestSnapshotLocked(rel, target); err != nil {
			writeJSONError(w, http.StatusInternalServerError, err.Error())
			return
		}
		if !force {
			writeJSON(w, http.StatusOK, map[string]any{
				"status":  "preserved",
				"path":    rel,
				"message": "archived storage retains deleted files",
			})
			return
		}
		if err := os.Remove(target); err != nil {
			writeJSONError(w, http.StatusInternalServerError, err.Error())
			return
		}
		writeJSON(w, http.StatusOK, map[string]any{
			"status":                     "pruned_archived",
			"path":                       rel,
			"archived_version_preserved": true,
		})
		return
	}

	if err := os.Remove(target); err != nil {
		writeJSONError(w, http.StatusInternalServerError, err.Error())
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{
		"status": "deleted",
		"path":   rel,
	})
}

func (n *Node) snapshotDirFilesLocked(absDir, relDir string) error {
	return filepath.WalkDir(absDir, func(p string, d os.DirEntry, err error) error {
		if err != nil || d.IsDir() {
			return err
		}
		relFromSub, err := filepath.Rel(absDir, p)
		if err != nil {
			return err
		}
		fullRel := path.Join(relDir, filepath.ToSlash(relFromSub))
		return n.ensureLatestSnapshotLocked(fullRel, p)
	})
}

func (n *Node) ensureLatestSnapshotLocked(rel, srcFile string) error {
	vDir := filepath.Join(n.versionsRoot(), filepath.FromSlash(rel))
	entries, err := os.ReadDir(vDir)
	if err == nil && len(entries) > 0 {
		srcSum, err := hashFile(srcFile)
		if err != nil {
			return err
		}
		var latestName string
		maxNum := 0
		for _, e := range entries {
			if e.IsDir() {
				continue
			}
			num := parseVersionNumber(e.Name())
			if num >= maxNum {
				maxNum = num
				latestName = e.Name()
			}
		}
		if latestName != "" {
			latestSum, err := hashFile(filepath.Join(vDir, latestName))
			if err == nil && latestSum == srcSum {
				return nil
			}
		}
	}
	_, _, err = n.createVersionSnapshotLocked(rel, srcFile)
	return err
}

func (n *Node) createVersionSnapshotLocked(rel, srcFile string) (int, string, error) {
	vDir := filepath.Join(n.versionsRoot(), filepath.FromSlash(rel))
	if err := os.MkdirAll(vDir, 0o755); err != nil {
		return 0, "", err
	}
	entries, err := os.ReadDir(vDir)
	if err != nil {
		return 0, "", err
	}
	maxNum := 0
	for _, e := range entries {
		if e.IsDir() {
			continue
		}
		if num := parseVersionNumber(e.Name()); num > maxNum {
			maxNum = num
		}
	}
	nextNum := maxNum + 1
	ts := time.Now().UTC().Format("20060102T150405Z")
	vName := fmt.Sprintf("v%d_%s_%s", nextNum, ts, path.Base(rel))
	vAbs := filepath.Join(vDir, vName)
	if err := copyFile(srcFile, vAbs); err != nil {
		return 0, "", err
	}
	vRel := path.Join(rel, vName)
	return nextNum, vRel, nil
}

func parseVersionNumber(name string) int {
	if !strings.HasPrefix(name, "v") {
		return 0
	}
	rest := name[1:]
	idx := strings.IndexByte(rest, '_')
	if idx <= 0 {
		return 0
	}
	num, err := strconv.Atoi(rest[:idx])
	if err != nil {
		return 0
	}
	return num
}

func hashFile(p string) (string, error) {
	f, err := os.Open(p)
	if err != nil {
		return "", err
	}
	defer f.Close()
	h := sha256.New()
	if _, err := io.Copy(h, f); err != nil {
		return "", err
	}
	return hex.EncodeToString(h.Sum(nil)), nil
}

func copyFile(src, dst string) error {
	in, err := os.Open(src)
	if err != nil {
		return err
	}
	defer in.Close()

	out, err := os.Create(dst)
	if err != nil {
		return err
	}
	defer out.Close()

	if _, err := io.Copy(out, in); err != nil {
		return err
	}
	return out.Close()
}

func withInternalAuth(token string, next http.Handler) http.Handler {
	if token == "" {
		return next
	}
	expected := []byte(token)
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.URL.Path == "/health" || r.Method == http.MethodOptions {
			next.ServeHTTP(w, r)
			return
		}
		got := []byte(r.Header.Get("X-Internal-Token"))
		if subtle.ConstantTimeCompare(got, expected) != 1 {
			writeJSONError(w, http.StatusUnauthorized, "unauthorized internal storage request")
			return
		}
		next.ServeHTTP(w, r)
	})
}

func withCORS(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Access-Control-Allow-Origin", "*")
		w.Header().Set("Access-Control-Allow-Methods", "GET, POST, PUT, PATCH, DELETE, OPTIONS")
		w.Header().Set("Access-Control-Allow-Headers", "Content-Type, Authorization, X-Internal-Token")
		if r.Method == http.MethodOptions {
			w.WriteHeader(http.StatusNoContent)
			return
		}
		next.ServeHTTP(w, r)
	})
}

func writeJSON(w http.ResponseWriter, code int, v any) {
	w.Header().Set("Content-Type", "application/json")
	w.WriteHeader(code)
	_ = json.NewEncoder(w).Encode(v)
}

func writeJSONError(w http.ResponseWriter, code int, msg string) {
	writeJSON(w, code, map[string]string{"error": msg})
}
