package api

import (
	"bytes"
	"encoding/json"
	"fmt"
	"io"
	"mime"
	"net/http"
	"path"
	"strconv"
	"strings"
	"time"
	"unicode/utf8"

	"mission2-filesync/internal/auth"
	"mission2-filesync/internal/db"
	"mission2-filesync/internal/storage"
)

func (s *Server) handleListFiles(w http.ResponseWriter, r *http.Request) {
	u, _ := auth.UserFromContext(r.Context())
	folderFilter := strings.TrimSpace(r.URL.Query().Get("folder"))
	if folderFilter != "" {
		clean, err := storage.SanitizeRelPath(folderFilter)
		if err != nil {
			writeJSONError(w, http.StatusBadRequest, err.Error())
			return
		}
		folderFilter = clean
	}
	includeArchived := r.URL.Query().Get("include_archived") != "false"

	files, err := s.store.ListFiles(r.Context(), folderFilter, includeArchived)
	if err != nil {
		writeJSONError(w, http.StatusInternalServerError, err.Error())
		return
	}

	if u.Role == "admin" {
		writeJSON(w, http.StatusOK, files)
		return
	}

	// Filter files by folders the user has read permission to
	visibleFolders, err := s.store.ListFoldersForUser(r.Context(), u)
	if err != nil {
		writeJSONError(w, http.StatusInternalServerError, err.Error())
		return
	}
	allowed := make(map[string]bool, len(visibleFolders))
	for _, f := range visibleFolders {
		allowed[f.Path] = true
	}
	filtered := make([]db.FileRecord, 0, len(files))
	for _, fi := range files {
		if allowed[fi.FolderPath] {
			filtered = append(filtered, fi)
		}
	}
	writeJSON(w, http.StatusOK, filtered)
}

// handleUploadFile implements Test Case #2 (multipart upload via Web-App).
func (s *Server) handleUploadFile(w http.ResponseWriter, r *http.Request) {
	if err := r.ParseMultipartForm(128 << 20); err != nil {
		writeJSONError(w, http.StatusBadRequest, "invalid multipart payload")
		return
	}
	folderInput := strings.TrimSpace(r.FormValue("folder"))
	file, header, err := r.FormFile("file")
	if err != nil {
		writeJSONError(w, http.StatusBadRequest, "file field is required")
		return
	}
	defer file.Close()

	data, err := io.ReadAll(file)
	if err != nil {
		writeJSONError(w, http.StatusBadRequest, "failed reading uploaded file")
		return
	}
	contentType := detectContentType(header.Filename, header.Header.Get("Content-Type"), data)
	s.saveAndReplicateFile(w, r, folderInput, header.Filename, data, contentType)
}

// handleCreateFile implements Test Case #2 (creating a file directly from Web-App).
func (s *Server) handleCreateFile(w http.ResponseWriter, r *http.Request) {
	var req struct {
		Folder  string `json:"folder"`
		Name    string `json:"name"`
		Content string `json:"content"`
	}
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
		writeJSONError(w, http.StatusBadRequest, "invalid json payload")
		return
	}
	if strings.TrimSpace(req.Name) == "" {
		writeJSONError(w, http.StatusBadRequest, "file name is required")
		return
	}
	contentType := detectContentType(req.Name, "text/plain; charset=utf-8", []byte(req.Content))
	s.saveAndReplicateFile(w, r, req.Folder, req.Name, []byte(req.Content), contentType)
}

func (s *Server) saveAndReplicateFile(w http.ResponseWriter, r *http.Request, folderInput, fileName string, data []byte, contentType string) {
	start := time.Now()
	u, _ := auth.UserFromContext(r.Context())

	var folderPath string
	var folderID *int
	if strings.TrimSpace(folderInput) != "" {
		cleanFolder, err := storage.SanitizeRelPath(folderInput)
		if err != nil {
			writeJSONError(w, http.StatusBadRequest, err.Error())
			return
		}
		folderPath = cleanFolder
		folder, err := s.store.GetFolderByPath(r.Context(), folderPath)
		if err != nil {
			if db.IsNotFound(err) {
				writeJSONError(w, http.StatusNotFound, fmt.Sprintf("folder %q does not exist", folderPath))
				return
			}
			writeJSONError(w, http.StatusInternalServerError, err.Error())
			return
		}
		_, canWrite, _, err := s.store.CheckFolderAccess(r.Context(), u, folder.ID)
		if err != nil {
			writeJSONError(w, http.StatusInternalServerError, err.Error())
			return
		}
		if !canWrite {
			writeJSONError(w, http.StatusForbidden, "write permission denied on folder")
			return
		}
		folderID = &folder.ID
	} else if u.Role != "admin" {
		writeJSONError(w, http.StatusForbidden, "select an assigned folder to upload files")
		return
	}

	rawRel := path.Base(strings.TrimSpace(fileName))
	if folderPath != "" {
		rawRel = path.Join(folderPath, rawRel)
	}
	rel, err := storage.SanitizeRelPath(rawRel)
	if err != nil {
		writeJSONError(w, http.StatusBadRequest, err.Error())
		return
	}

	nodeResults, upResp, err := s.syncer.UploadFileMain(r.Context(), rel, data)
	if err != nil {
		_ = s.store.AddSyncLog(r.Context(), db.SyncLog{
			Action:      "upload_file",
			TriggerType: "manual",
			Actor:       u.Username,
			SourceNode:  "main",
			TargetNodes: "main",
			Status:      "error",
			Summary:     fmt.Sprintf("Failed storing file %q on #2 Main: %v", rel, err),
			DurationMs:  time.Since(start).Milliseconds(),
		})
		writeJSONError(w, http.StatusBadGateway, err.Error())
		return
	}

	mainURL, standbyURL, archiveURL := s.syncer.FileURLs(rel)
	rec, err := s.store.UpsertFile(r.Context(), db.FileRecord{
		FolderID:        folderID,
		Path:            rel,
		Name:            path.Base(rel),
		FolderPath:      folderPath,
		Size:            upResp.Size,
		SHA256:          upResp.SHA256,
		ContentType:     contentType,
		CurrentVersion:  0,
		MainURL:         mainURL,
		StandbyURL:      standbyURL,
		ArchiveURL:      archiveURL,
		OnMain:          true,
		OnStandby:       false,
		OnArchived:      false,
		DeletedFromMain: false,
		CreatedBy:       &u.ID,
	})
	if err != nil {
		writeJSONError(w, http.StatusInternalServerError, err.Error())
		return
	}

	_ = s.store.TouchServerSync(r.Context(), []string{"main"}, "online")
	details, _ := json.Marshal(map[string]any{"file": rel, "nodes": nodeResults})
	_ = s.store.AddSyncLog(r.Context(), db.SyncLog{
		Action:      "upload_file",
		TriggerType: "manual",
		Actor:       u.Username,
		SourceNode:  "main",
		TargetNodes: "main",
		Status:      "success",
		Summary:     fmt.Sprintf("Stored %q on #2 Main (pending sync to #3 Standby & #4 Archived)", rel),
		Details:     details,
		DurationMs:  time.Since(start).Milliseconds(),
	})

	writeJSON(w, http.StatusCreated, map[string]any{
		"file":  rec,
		"nodes": nodeResults,
	})
}

func (s *Server) handleDownloadFile(w http.ResponseWriter, r *http.Request) {
	u, _ := auth.UserFromContext(r.Context())
	id, err := strconv.Atoi(r.PathValue("id"))
	if err != nil {
		writeJSONError(w, http.StatusBadRequest, "invalid file id")
		return
	}
	rec, err := s.store.GetFileByID(r.Context(), id)
	if err != nil {
		if db.IsNotFound(err) {
			writeJSONError(w, http.StatusNotFound, "file not found")
			return
		}
		writeJSONError(w, http.StatusInternalServerError, err.Error())
		return
	}
	if rec.FolderID != nil {
		canRead, _, _, err := s.store.CheckFolderAccess(r.Context(), u, *rec.FolderID)
		if err != nil || !canRead {
			writeJSONError(w, http.StatusForbidden, "read permission denied")
			return
		}
	} else if u.Role != "admin" {
		writeJSONError(w, http.StatusForbidden, "read permission denied")
		return
	}

	var data []byte
	if rawVer := strings.TrimSpace(r.URL.Query().Get("version")); rawVer != "" {
		vNum, convErr := strconv.Atoi(rawVer)
		if convErr != nil || vNum <= 0 {
			writeJSONError(w, http.StatusBadRequest, "invalid version parameter")
			return
		}
		versions, verErr := s.store.ListFileVersions(r.Context(), id)
		if verErr != nil {
			writeJSONError(w, http.StatusInternalServerError, verErr.Error())
			return
		}
		var archivePath string
		for _, v := range versions {
			if v.VersionNumber == vNum {
				archivePath = v.ArchivePath
				break
			}
		}
		if archivePath == "" {
			writeJSONError(w, http.StatusNotFound, "requested version not found")
			return
		}
		data, err = s.syncer.DownloadVersion(r.Context(), archivePath)
	} else {
		nodeRole := r.URL.Query().Get("node")
		if nodeRole == "" {
			if rec.OnMain {
				nodeRole = storage.RoleMain
			} else if rec.OnStandby {
				nodeRole = storage.RoleStandby
			} else {
				nodeRole = storage.RoleArchived
			}
		}
		data, err = s.syncer.DownloadFile(r.Context(), nodeRole, rec.Path)
	}
	if err != nil {
		writeJSONError(w, http.StatusNotFound, err.Error())
		return
	}

	dispType := "attachment"
	if r.URL.Query().Get("inline") == "true" || r.URL.Query().Get("inline") == "1" {
		dispType = "inline"
	}
	if disp := mime.FormatMediaType(dispType, map[string]string{"filename": rec.Name}); disp != "" {
		w.Header().Set("Content-Disposition", disp)
	}
	ct := detectContentType(rec.Name, rec.ContentType, data)
	w.Header().Set("Content-Type", ct)
	w.Header().Set("X-Content-Type-Options", "nosniff")
	modTime := rec.UpdatedAt
	if modTime.IsZero() {
		modTime = time.Now().UTC()
	}
	http.ServeContent(w, r, rec.Name, modTime, bytes.NewReader(data))
}

// handleDeleteFile implements Test Case #3: remove from Server #2 and Server #3, preserve on Server #4.
func (s *Server) handleDeleteFile(w http.ResponseWriter, r *http.Request) {
	start := time.Now()
	u, _ := auth.UserFromContext(r.Context())
	id, err := strconv.Atoi(r.PathValue("id"))
	if err != nil {
		writeJSONError(w, http.StatusBadRequest, "invalid file id")
		return
	}
	rec, err := s.store.GetFileByID(r.Context(), id)
	if err != nil {
		if db.IsNotFound(err) {
			writeJSONError(w, http.StatusNotFound, "file not found")
			return
		}
		writeJSONError(w, http.StatusInternalServerError, err.Error())
		return
	}
	if rec.FolderID != nil {
		_, _, canDelete, err := s.store.CheckFolderAccess(r.Context(), u, *rec.FolderID)
		if err != nil || !canDelete {
			writeJSONError(w, http.StatusForbidden, "delete permission denied")
			return
		}
	} else if u.Role != "admin" {
		writeJSONError(w, http.StatusForbidden, "delete permission denied")
		return
	}

	results, err := s.syncer.DeleteFileMainAndStandby(r.Context(), rec.Path)
	if err != nil {
		writeJSONError(w, http.StatusBadGateway, err.Error())
		return
	}

	if err := s.store.UpdateFilePresence(r.Context(), rec.Path, false, false, rec.OnArchived, true); err != nil {
		writeJSONError(w, http.StatusInternalServerError, err.Error())
		return
	}

	updated, _ := s.store.GetFileByID(r.Context(), rec.ID)
	details, _ := json.Marshal(map[string]any{"file": rec.Path, "nodes": results})
	delSummary := fmt.Sprintf("Deleted %q from #2 Main and #3 Standby; preserved in #4 Archived", rec.Path)
	if !rec.OnArchived {
		delSummary = fmt.Sprintf("Deleted %q from #2 Main (not yet synced to #4 Archived)", rec.Path)
	}
	_ = s.store.AddSyncLog(r.Context(), db.SyncLog{
		Action:      "delete_file",
		TriggerType: "manual",
		Actor:       u.Username,
		SourceNode:  "main",
		TargetNodes: "main,standby",
		Status:      "success",
		Summary:     delSummary,
		Details:     details,
		DurationMs:  time.Since(start).Milliseconds(),
	})

	writeJSON(w, http.StatusOK, map[string]any{
		"file":  updated,
		"nodes": results,
	})
}

func (s *Server) handleListFileVersions(w http.ResponseWriter, r *http.Request) {
	u, _ := auth.UserFromContext(r.Context())
	id, err := strconv.Atoi(r.PathValue("id"))
	if err != nil {
		writeJSONError(w, http.StatusBadRequest, "invalid file id")
		return
	}
	rec, err := s.store.GetFileByID(r.Context(), id)
	if err != nil {
		writeJSONError(w, http.StatusNotFound, "file not found")
		return
	}
	if rec.FolderID != nil {
		canRead, _, _, err := s.store.CheckFolderAccess(r.Context(), u, *rec.FolderID)
		if err != nil || !canRead {
			writeJSONError(w, http.StatusForbidden, "read permission denied")
			return
		}
	} else if u.Role != "admin" {
		writeJSONError(w, http.StatusForbidden, "read permission denied")
		return
	}

	versions, err := s.store.ListFileVersions(r.Context(), id)
	if err != nil {
		writeJSONError(w, http.StatusInternalServerError, err.Error())
		return
	}
	writeJSON(w, http.StatusOK, versions)
}

func (s *Server) handleRestoreFile(w http.ResponseWriter, r *http.Request) {
	start := time.Now()
	u, _ := auth.UserFromContext(r.Context())
	id, err := strconv.Atoi(r.PathValue("id"))
	if err != nil {
		writeJSONError(w, http.StatusBadRequest, "invalid file id")
		return
	}
	rec, err := s.store.GetFileByID(r.Context(), id)
	if err != nil {
		writeJSONError(w, http.StatusNotFound, "file not found")
		return
	}
	if rec.FolderID != nil {
		_, canWrite, _, err := s.store.CheckFolderAccess(r.Context(), u, *rec.FolderID)
		if err != nil || !canWrite {
			writeJSONError(w, http.StatusForbidden, "write permission denied")
			return
		}
	} else if u.Role != "admin" {
		writeJSONError(w, http.StatusForbidden, "write permission denied")
		return
	}

	var req struct {
		VersionNumber int `json:"version_number"`
	}
	_ = json.NewDecoder(r.Body).Decode(&req)

	versions, err := s.store.ListFileVersions(r.Context(), id)
	if err != nil {
		writeJSONError(w, http.StatusInternalServerError, err.Error())
		return
	}

	var chosen *db.FileVersion
	if req.VersionNumber > 0 {
		for i := range versions {
			if versions[i].VersionNumber == req.VersionNumber {
				chosen = &versions[i]
				break
			}
		}
	} else if len(versions) > 0 {
		chosen = &versions[0]
	}

	var data []byte
	if chosen != nil && chosen.ArchivePath != "" {
		data, err = s.syncer.DownloadVersion(r.Context(), chosen.ArchivePath)
	} else {
		data, err = s.syncer.DownloadFile(r.Context(), storage.RoleArchived, rec.Path)
	}
	if err != nil {
		writeJSONError(w, http.StatusNotFound, fmt.Sprintf("archived payload unavailable: %v", err))
		return
	}

	if rec.FolderPath != "" {
		_, _ = s.syncer.CreateFolderAll(r.Context(), rec.FolderPath)
	}
	nodes, upResp, err := s.syncer.UploadFileAll(r.Context(), rec.Path, data)
	if err != nil {
		writeJSONError(w, http.StatusBadGateway, err.Error())
		return
	}

	rec.Size = upResp.Size
	rec.SHA256 = upResp.SHA256
	rec.CurrentVersion = maxInt(upResp.VersionNumber, rec.CurrentVersion+1)
	rec.OnMain = true
	rec.OnStandby = true
	rec.OnArchived = true
	rec.DeletedFromMain = false
	updated, err := s.store.UpsertFile(r.Context(), rec)
	if err != nil {
		writeJSONError(w, http.StatusInternalServerError, err.Error())
		return
	}
	_, _ = s.store.AddFileVersion(r.Context(), db.FileVersion{
		FileID:        updated.ID,
		FilePath:      updated.Path,
		VersionNumber: updated.CurrentVersion,
		ArchivePath:   upResp.VersionPath,
		ArchiveURL:    upResp.VersionURL,
		SHA256:        upResp.SHA256,
		Size:          upResp.Size,
		Action:        "restore",
		CreatedBy:     &u.ID,
	})

	details, _ := json.Marshal(map[string]any{"file": updated.Path, "restored_to_version": updated.CurrentVersion, "nodes": nodes})
	_ = s.store.AddSyncLog(r.Context(), db.SyncLog{
		Action:      "restore_file",
		TriggerType: "manual",
		Actor:       u.Username,
		SourceNode:  "archived",
		TargetNodes: "main,standby,archived",
		Status:      "success",
		Summary:     fmt.Sprintf("Restored %q from #4 Archived back to #2 Main & #3 Standby (v%d)", updated.Path, updated.CurrentVersion),
		Details:     details,
		DurationMs:  time.Since(start).Milliseconds(),
	})

	writeJSON(w, http.StatusOK, map[string]any{
		"file":  updated,
		"nodes": nodes,
	})
}

func maxInt(a, b int) int {
	if a > b {
		return a
	}
	return b
}

var extContentTypes = map[string]string{
	".png":  "image/png",
	".jpg":  "image/jpeg",
	".jpeg": "image/jpeg",
	".gif":  "image/gif",
	".webp": "image/webp",
	".svg":  "image/svg+xml",
	".bmp":  "image/bmp",
	".ico":  "image/x-icon",
	".avif": "image/avif",
	".pdf":  "application/pdf",
	".mp4":  "video/mp4",
	".m4v":  "video/mp4",
	".webm": "video/webm",
	".mov":  "video/quicktime",
	".ogv":  "video/ogg",
	".mkv":  "video/x-matroska",
	".mp3":  "audio/mpeg",
	".wav":  "audio/wav",
	".ogg":  "audio/ogg",
	".flac": "audio/flac",
	".m4a":  "audio/mp4",
	".aac":  "audio/aac",
	".opus": "audio/opus",
	".csv":  "text/csv; charset=utf-8",
	".tsv":  "text/tab-separated-values; charset=utf-8",
	".txt":  "text/plain; charset=utf-8",
	".md":   "text/markdown; charset=utf-8",
	".json": "application/json; charset=utf-8",
	".xml":  "application/xml; charset=utf-8",
	".html": "text/html; charset=utf-8",
	".htm":  "text/html; charset=utf-8",
	".css":  "text/css; charset=utf-8",
	".js":   "application/javascript; charset=utf-8",
	".mjs":  "application/javascript; charset=utf-8",
	".ts":   "text/plain; charset=utf-8",
	".go":   "text/plain; charset=utf-8",
	".py":   "text/plain; charset=utf-8",
	".sql":  "text/plain; charset=utf-8",
	".yaml": "text/plain; charset=utf-8",
	".yml":  "text/plain; charset=utf-8",
	".toml": "text/plain; charset=utf-8",
	".ini":  "text/plain; charset=utf-8",
	".log":  "text/plain; charset=utf-8",
	".sh":   "text/plain; charset=utf-8",
	".doc":  "application/msword",
	".docx": "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
	".xls":  "application/vnd.ms-excel",
	".xlsx": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
	".ppt":  "application/vnd.ms-powerpoint",
	".pptx": "application/vnd.openxmlformats-officedocument.presentationml.presentation",
	".zip":  "application/zip",
	".tar":  "application/x-tar",
	".gz":   "application/gzip",
	".7z":   "application/x-7z-compressed",
	".rar":  "application/vnd.rar",
}

func detectContentType(filename, headerCT string, data []byte) string {
	ext := strings.ToLower(path.Ext(filename))
	if ct, ok := extContentTypes[ext]; ok {
		return ct
	}
	if ext != "" {
		if m := mime.TypeByExtension(ext); m != "" {
			return m
		}
	}
	cleanedHeader := strings.TrimSpace(headerCT)
	if cleanedHeader != "" && !strings.HasPrefix(cleanedHeader, "application/octet-stream") {
		return cleanedHeader
	}
	if len(data) > 0 {
		if utf8.Valid(data) && !bytes.ContainsRune(data, 0) {
			return "text/plain; charset=utf-8"
		}
		return http.DetectContentType(data)
	}
	return "application/octet-stream"
}
