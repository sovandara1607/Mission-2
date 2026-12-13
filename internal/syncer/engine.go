package syncer

import (
	"context"
	"fmt"
	"sort"
	"strings"
	"sync"

	"mission2-filesync/internal/storage"
)

const (
	ModeMirror      = "mirror"
	ModeArchiveOnly = "archive_only"
	ModeFullSync    = "full_sync"
)

// NodeActionResult records an operation outcome against one storage node.
type NodeActionResult struct {
	NodeID        string `json:"node_id"`
	Role          string `json:"role"`
	Status        string `json:"status"`
	URL           string `json:"url,omitempty"`
	VersionNumber int    `json:"version_number,omitempty"`
	VersionPath   string `json:"version_path,omitempty"`
	VersionURL    string `json:"version_url,omitempty"`
	Error         string `json:"error,omitempty"`
}

// DriftItem describes a mismatch between Main (#2) and Standby (#3) or Archived (#4).
type DriftItem struct {
	NodeID string `json:"node_id"`
	Kind   string `json:"kind"` // missing_folder, extra_folder, missing_file, extra_file, checksum_mismatch
	Path   string `json:"path"`
	Detail string `json:"detail"`
}

// CompareResult contains live filesystem trees from #2, #3, #4 and parity status.
type CompareResult struct {
	AllIdentical bool                 `json:"all_identical"`
	Drifts       []DriftItem          `json:"drifts"`
	Main         storage.TreeResponse `json:"main"`
	Standby      storage.TreeResponse `json:"standby"`
	Archived     storage.TreeResponse `json:"archived"`
}

// ArchivedVersionEvent captures a version snapshot created on Server #4 during sync.
type ArchivedVersionEvent struct {
	FilePath      string `json:"file_path"`
	VersionNumber int    `json:"version_number"`
	ArchivePath   string `json:"archive_path"`
	ArchiveURL    string `json:"archive_url"`
	SHA256        string `json:"sha256"`
	Size          int64  `json:"size"`
}

// SyncResult summarizes one-direction sync from Main (#2) -> Standby (#3) and/or Archived (#4).
type SyncResult struct {
	Target          string                 `json:"target"`
	Mode            string                 `json:"mode"`
	FoldersCreated  int                    `json:"folders_created"`
	FilesCopied     int                    `json:"files_copied"`
	FilesPruned     int                    `json:"files_pruned"`
	FoldersPruned   int                    `json:"folders_pruned"`
	AllIdentical    bool                   `json:"all_identical"`
	ArchivedUploads []ArchivedVersionEvent `json:"archived_uploads,omitempty"`
	Errors          []string               `json:"errors,omitempty"`
}

// Engine orchestrates one-direction replication & sync from Main (#2) to Standby (#3) and Archived (#4).
type Engine struct {
	client   *Client
	main     NodeEndpoint
	standby  NodeEndpoint
	archived NodeEndpoint
}

func NewEngine(main, standby, archived NodeEndpoint) *Engine {
	return NewEngineWithToken(main, standby, archived, "")
}

func NewEngineWithToken(main, standby, archived NodeEndpoint, internalToken string) *Engine {
	return &Engine{
		client:   NewClientWithToken(internalToken),
		main:     main,
		standby:  standby,
		archived: archived,
	}
}

func (e *Engine) Endpoints() []NodeEndpoint {
	return []NodeEndpoint{e.main, e.standby, e.archived}
}

func (e *Engine) EndpointByRole(role string) (NodeEndpoint, bool) {
	switch role {
	case storage.RoleMain:
		return e.main, true
	case storage.RoleStandby:
		return e.standby, true
	case storage.RoleArchived:
		return e.archived, true
	default:
		return NodeEndpoint{}, false
	}
}

func (e *Engine) FolderURLs(relPath string) (mainURL, standbyURL, archiveURL string) {
	esc := storage.EscapeRelPath(relPath)
	return strings.TrimRight(e.main.PublicURL, "/") + "/storage/files/" + esc,
		strings.TrimRight(e.standby.PublicURL, "/") + "/storage/files/" + esc,
		strings.TrimRight(e.archived.PublicURL, "/") + "/storage/files/" + esc
}

func (e *Engine) FileURLs(relPath string) (mainURL, standbyURL, archiveURL string) {
	return e.FolderURLs(relPath)
}

func (e *Engine) CheckHealthAll(ctx context.Context) map[string]storage.HealthResponse {
	nodes := e.Endpoints()
	out := make(map[string]storage.HealthResponse, len(nodes))
	var mu sync.Mutex
	var wg sync.WaitGroup
	for _, ep := range nodes {
		wg.Add(1)
		go func(node NodeEndpoint) {
			defer wg.Done()
			h, err := e.client.Health(ctx, node.InternalURL)
			if err != nil {
				h = storage.HealthResponse{
					NodeID:    node.ID,
					Name:      node.Name,
					Role:      node.Role,
					Status:    "offline",
					PublicURL: node.PublicURL,
				}
			}
			mu.Lock()
			out[node.ID] = h
			mu.Unlock()
		}(ep)
	}
	wg.Wait()
	return out
}

// CreateFolderAll implements Test Case #1: create folder across Main (#2), Standby (#3), and Archived (#4).
func (e *Engine) CreateFolderAll(ctx context.Context, relPath string) ([]NodeActionResult, error) {
	nodes := e.Endpoints()
	results := make([]NodeActionResult, len(nodes))
	var wg sync.WaitGroup
	for i, ep := range nodes {
		wg.Add(1)
		go func(idx int, node NodeEndpoint) {
			defer wg.Done()
			err := e.client.CreateFolder(ctx, node.InternalURL, relPath)
			res := NodeActionResult{
				NodeID: node.ID,
				Role:   node.Role,
				URL:    strings.TrimRight(node.PublicURL, "/") + "/storage/files/" + storage.EscapeRelPath(relPath),
			}
			if err != nil {
				res.Status = "error"
				res.Error = err.Error()
			} else {
				res.Status = "created"
			}
			results[idx] = res
		}(i, ep)
	}
	wg.Wait()

	for _, r := range results {
		if r.Status == "error" {
			return results, fmt.Errorf("folder creation failed on %s: %s", r.NodeID, r.Error)
		}
	}
	return results, nil
}

// UploadFileMain stores an uploaded file only on Main (#2); Standby (#3) and Archived (#4) receive it via cron or manual Sync.
func (e *Engine) UploadFileMain(ctx context.Context, relPath string, data []byte) ([]NodeActionResult, storage.UploadResponse, error) {
	mainRes, err := e.client.PutFile(ctx, e.main.InternalURL, relPath, data)
	if err != nil {
		return []NodeActionResult{{NodeID: e.main.ID, Role: e.main.Role, Status: "error", Error: err.Error()}},
			storage.UploadResponse{}, fmt.Errorf("main storage write failed: %w", err)
	}
	return []NodeActionResult{{
		NodeID: e.main.ID,
		Role:   e.main.Role,
		Status: "stored",
		URL:    mainRes.URL,
	}}, mainRes, nil
}

// UploadFileAll writes to Main (#2) first, then replicates to Standby (#3) and Archived (#4).
func (e *Engine) UploadFileAll(ctx context.Context, relPath string, data []byte) ([]NodeActionResult, storage.UploadResponse, error) {
	results := make([]NodeActionResult, 0, 3)

	// 1. Store on Main (#2)
	mainRes, err := e.client.PutFile(ctx, e.main.InternalURL, relPath, data)
	if err != nil {
		results = append(results, NodeActionResult{NodeID: e.main.ID, Role: e.main.Role, Status: "error", Error: err.Error()})
		return results, storage.UploadResponse{}, fmt.Errorf("main storage write failed: %w", err)
	}
	results = append(results, NodeActionResult{
		NodeID: e.main.ID,
		Role:   e.main.Role,
		Status: "stored",
		URL:    mainRes.URL,
	})

	// 2. Replicate in parallel to Standby (#3) and Archived (#4)
	var standbyOut, archiveOut NodeActionResult
	var archiveResp storage.UploadResponse
	var wg sync.WaitGroup

	wg.Add(2)
	go func() {
		defer wg.Done()
		r, err := e.client.PutFile(ctx, e.standby.InternalURL, relPath, data)
		standbyOut = NodeActionResult{NodeID: e.standby.ID, Role: e.standby.Role}
		if err != nil {
			standbyOut.Status = "error"
			standbyOut.Error = err.Error()
		} else {
			standbyOut.Status = "replicated"
			standbyOut.URL = r.URL
		}
	}()
	go func() {
		defer wg.Done()
		r, err := e.client.PutFile(ctx, e.archived.InternalURL, relPath, data)
		archiveOut = NodeActionResult{NodeID: e.archived.ID, Role: e.archived.Role}
		if err != nil {
			archiveOut.Status = "error"
			archiveOut.Error = err.Error()
		} else {
			archiveResp = r
			archiveOut.Status = "archived"
			archiveOut.URL = r.URL
			archiveOut.VersionNumber = r.VersionNumber
			archiveOut.VersionPath = r.VersionPath
			archiveOut.VersionURL = r.VersionURL
		}
	}()
	wg.Wait()

	results = append(results, standbyOut, archiveOut)
	if standbyOut.Status == "error" || archiveOut.Status == "error" {
		return results, mainRes, fmt.Errorf("partial replication: standby=%s archive=%s", standbyOut.Status, archiveOut.Status)
	}

	combined := mainRes
	combined.VersionNumber = archiveResp.VersionNumber
	combined.VersionPath = archiveResp.VersionPath
	combined.VersionURL = archiveResp.VersionURL
	return results, combined, nil
}

// DeleteFileMainAndStandby implements Test Case #3: remove from #2 Main and #3 Standby, preserve #4 Archived.
func (e *Engine) DeleteFileMainAndStandby(ctx context.Context, relPath string) ([]NodeActionResult, error) {
	results := make([]NodeActionResult, 3)
	var wg sync.WaitGroup
	wg.Add(2)

	go func() {
		defer wg.Done()
		_, err := e.client.DeleteFile(ctx, e.main.InternalURL, relPath, false)
		r := NodeActionResult{NodeID: e.main.ID, Role: e.main.Role}
		if err != nil {
			r.Status = "error"
			r.Error = err.Error()
		} else {
			r.Status = "deleted"
		}
		results[0] = r
	}()

	go func() {
		defer wg.Done()
		_, err := e.client.DeleteFile(ctx, e.standby.InternalURL, relPath, false)
		r := NodeActionResult{NodeID: e.standby.ID, Role: e.standby.Role}
		if err != nil {
			r.Status = "error"
			r.Error = err.Error()
		} else {
			r.Status = "deleted"
		}
		results[1] = r
	}()

	wg.Wait()

	// Server #4 Archived intentionally keeps the file untouched (Test Case #3).
	results[2] = NodeActionResult{
		NodeID: e.archived.ID,
		Role:   e.archived.Role,
		Status: "preserved",
		URL:    strings.TrimRight(e.archived.PublicURL, "/") + "/storage/files/" + storage.EscapeRelPath(relPath),
	}

	if results[0].Status == "error" || results[1].Status == "error" {
		return results, fmt.Errorf("delete failed: main=%s standby=%s", results[0].Error, results[1].Error)
	}
	return results, nil
}

func (e *Engine) DownloadFile(ctx context.Context, role, relPath string) ([]byte, error) {
	ep, ok := e.EndpointByRole(role)
	if !ok {
		return nil, fmt.Errorf("unknown storage role %q", role)
	}
	return e.client.DownloadFile(ctx, ep.InternalURL, relPath)
}

func (e *Engine) DownloadVersion(ctx context.Context, versionPath string) ([]byte, error) {
	return e.client.DownloadVersion(ctx, e.archived.InternalURL, versionPath)
}

func (e *Engine) FetchTree(ctx context.Context, role string) (storage.TreeResponse, error) {
	ep, ok := e.EndpointByRole(role)
	if !ok {
		return storage.TreeResponse{}, fmt.Errorf("unknown role %q", role)
	}
	return e.client.Tree(ctx, ep.InternalURL)
}

// CompareAllServers returns live trees from #2, #3, #4 along with exact parity checks.
func (e *Engine) CompareAllServers(ctx context.Context) (CompareResult, error) {
	var mainTree, standbyTree, archTree storage.TreeResponse
	var mainErr, standbyErr, archErr error
	var wg sync.WaitGroup
	wg.Add(3)
	go func() { defer wg.Done(); mainTree, mainErr = e.client.Tree(ctx, e.main.InternalURL) }()
	go func() { defer wg.Done(); standbyTree, standbyErr = e.client.Tree(ctx, e.standby.InternalURL) }()
	go func() { defer wg.Done(); archTree, archErr = e.client.Tree(ctx, e.archived.InternalURL) }()
	wg.Wait()

	if mainErr != nil {
		return CompareResult{}, fmt.Errorf("main tree: %w", mainErr)
	}
	if standbyErr != nil {
		return CompareResult{}, fmt.Errorf("standby tree: %w", standbyErr)
	}
	if archErr != nil {
		return CompareResult{}, fmt.Errorf("archived tree: %w", archErr)
	}

	drifts := make([]DriftItem, 0)
	drifts = append(drifts, diffTrees(mainTree, standbyTree)...)
	drifts = append(drifts, diffTrees(mainTree, archTree)...)

	return CompareResult{
		AllIdentical: len(drifts) == 0,
		Drifts:       drifts,
		Main:         mainTree,
		Standby:      standbyTree,
		Archived:     archTree,
	}, nil
}

// SyncFromMain executes one-direction sync from Main (#2) to Standby (#3) and/or Archived (#4).
// For Test Case #4 ("Sync" button), target="all" and mode="full_sync" reconciles all 3 active trees identically.
func (e *Engine) SyncFromMain(ctx context.Context, target, mode string) (SyncResult, error) {
	if target == "" {
		target = "all"
	}
	if mode == "" {
		mode = ModeFullSync
	}
	res := SyncResult{
		Target: target,
		Mode:   mode,
	}

	mainTree, err := e.client.Tree(ctx, e.main.InternalURL)
	if err != nil {
		return res, fmt.Errorf("read main storage tree: %w", err)
	}

	runStandby := target == "standby" || target == "all"
	runArchived := target == "archived" || target == "all"

	if runStandby {
		deleteExtras := mode == ModeMirror || mode == ModeFullSync
		if err := e.reconcileTarget(ctx, mainTree, e.standby, deleteExtras, &res); err != nil {
			res.Errors = append(res.Errors, fmt.Sprintf("standby: %v", err))
		}
	}

	if runArchived {
		// In archive_only (scheduled backup), never delete from #4.
		// In full_sync (manual Sync button TC#4), prune extra active files/folders (force=true snapshots into .versions/ first) so all 3 active servers match.
		deleteExtras := mode == ModeFullSync
		if err := e.reconcileTarget(ctx, mainTree, e.archived, deleteExtras, &res); err != nil {
			res.Errors = append(res.Errors, fmt.Sprintf("archived: %v", err))
		}
	}

	cmp, cmpErr := e.CompareAllServers(ctx)
	if cmpErr == nil {
		res.AllIdentical = cmp.AllIdentical
	}
	if len(res.Errors) > 0 {
		return res, fmt.Errorf("%s", strings.Join(res.Errors, "; "))
	}
	return res, nil
}

func (e *Engine) reconcileTarget(ctx context.Context, mainTree storage.TreeResponse, target NodeEndpoint, deleteExtras bool, stats *SyncResult) error {
	targetTree, err := e.client.Tree(ctx, target.InternalURL)
	if err != nil {
		return err
	}

	targetFolders := make(map[string]bool, len(targetTree.Folders))
	for _, f := range targetTree.Folders {
		targetFolders[f] = true
	}
	mainFolders := make(map[string]bool, len(mainTree.Folders))
	for _, f := range mainTree.Folders {
		mainFolders[f] = true
	}

	// 1. Create missing folders (sorted shallow -> deep)
	sortedFolders := append([]string(nil), mainTree.Folders...)
	sort.Strings(sortedFolders)
	for _, f := range sortedFolders {
		if !targetFolders[f] {
			if err := e.client.CreateFolder(ctx, target.InternalURL, f); err != nil {
				return fmt.Errorf("create folder %q: %w", f, err)
			}
			stats.FoldersCreated++
		}
	}

	// 2. Copy missing or checksum-mismatched files from Main (#2) -> target
	targetFiles := make(map[string]storage.FileEntry, len(targetTree.Files))
	for _, f := range targetTree.Files {
		targetFiles[f.Path] = f
	}
	mainFiles := make(map[string]storage.FileEntry, len(mainTree.Files))
	for _, f := range mainTree.Files {
		mainFiles[f.Path] = f
		tf, exists := targetFiles[f.Path]
		if !exists || tf.SHA256 != f.SHA256 {
			data, err := e.client.DownloadFile(ctx, e.main.InternalURL, f.Path)
			if err != nil {
				return fmt.Errorf("download %q from main: %w", f.Path, err)
			}
			upResp, err := e.client.PutFile(ctx, target.InternalURL, f.Path, data)
			if err != nil {
				return fmt.Errorf("push %q to %s: %w", f.Path, target.ID, err)
			}
			stats.FilesCopied++
			if target.Role == storage.RoleArchived && upResp.VersionNumber > 0 {
				stats.ArchivedUploads = append(stats.ArchivedUploads, ArchivedVersionEvent{
					FilePath:      f.Path,
					VersionNumber: upResp.VersionNumber,
					ArchivePath:   upResp.VersionPath,
					ArchiveURL:    upResp.VersionURL,
					SHA256:        upResp.SHA256,
					Size:          upResp.Size,
				})
			}
		}
	}

	if !deleteExtras {
		return nil
	}

	// 3. Remove extra active files not present on Main (#2).
	// On Archived (#4), force=true ensures a version snapshot is saved in .versions/ before removing active copy.
	force := target.Role == storage.RoleArchived
	for _, tf := range targetTree.Files {
		if _, ok := mainFiles[tf.Path]; !ok {
			if _, err := e.client.DeleteFile(ctx, target.InternalURL, tf.Path, force); err != nil {
				return fmt.Errorf("prune file %q on %s: %w", tf.Path, target.ID, err)
			}
			stats.FilesPruned++
		}
	}

	// 4. Remove extra folders (deepest first so parent removal doesn't fail or double-count)
	extraFolders := make([]string, 0)
	for _, tf := range targetTree.Folders {
		if !mainFolders[tf] {
			extraFolders = append(extraFolders, tf)
		}
	}
	sort.Slice(extraFolders, func(i, j int) bool {
		return len(extraFolders[i]) > len(extraFolders[j])
	})
	for _, f := range extraFolders {
		if err := e.client.DeleteFolder(ctx, target.InternalURL, f, force); err != nil {
			return fmt.Errorf("prune folder %q on %s: %w", f, target.ID, err)
		}
		stats.FoldersPruned++
	}

	return nil
}

func diffTrees(mainTree, other storage.TreeResponse) []DriftItem {
	var drifts []DriftItem

	mainFolders := make(map[string]bool, len(mainTree.Folders))
	for _, f := range mainTree.Folders {
		mainFolders[f] = true
	}
	otherFolders := make(map[string]bool, len(other.Folders))
	for _, f := range other.Folders {
		otherFolders[f] = true
		if !mainFolders[f] {
			drifts = append(drifts, DriftItem{
				NodeID: other.NodeID,
				Kind:   "extra_folder",
				Path:   f,
				Detail: fmt.Sprintf("folder exists on %s but not on main", other.NodeID),
			})
		}
	}
	for _, f := range mainTree.Folders {
		if !otherFolders[f] {
			drifts = append(drifts, DriftItem{
				NodeID: other.NodeID,
				Kind:   "missing_folder",
				Path:   f,
				Detail: fmt.Sprintf("folder missing on %s", other.NodeID),
			})
		}
	}

	mainFiles := make(map[string]storage.FileEntry, len(mainTree.Files))
	for _, f := range mainTree.Files {
		mainFiles[f.Path] = f
	}
	otherFiles := make(map[string]storage.FileEntry, len(other.Files))
	for _, f := range other.Files {
		otherFiles[f.Path] = f
		mf, ok := mainFiles[f.Path]
		if !ok {
			drifts = append(drifts, DriftItem{
				NodeID: other.NodeID,
				Kind:   "extra_file",
				Path:   f.Path,
				Detail: fmt.Sprintf("file retained on %s but removed from main", other.NodeID),
			})
			continue
		}
		if mf.SHA256 != f.SHA256 {
			drifts = append(drifts, DriftItem{
				NodeID: other.NodeID,
				Kind:   "checksum_mismatch",
				Path:   f.Path,
				Detail: fmt.Sprintf("sha256 differs on %s", other.NodeID),
			})
		}
	}
	for _, f := range mainTree.Files {
		if _, ok := otherFiles[f.Path]; !ok {
			drifts = append(drifts, DriftItem{
				NodeID: other.NodeID,
				Kind:   "missing_file",
				Path:   f.Path,
				Detail: fmt.Sprintf("file missing on %s", other.NodeID),
			})
		}
	}

	return drifts
}
