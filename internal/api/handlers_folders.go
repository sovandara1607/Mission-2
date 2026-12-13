package api

import (
	"encoding/json"
	"fmt"
	"net/http"
	"path"
	"strconv"
	"time"

	"mission2-filesync/internal/auth"
	"mission2-filesync/internal/db"
	"mission2-filesync/internal/storage"
)

func (s *Server) handleListFolders(w http.ResponseWriter, r *http.Request) {
	u, _ := auth.UserFromContext(r.Context())
	folders, err := s.store.ListFoldersForUser(r.Context(), u)
	if err != nil {
		writeJSONError(w, http.StatusInternalServerError, err.Error())
		return
	}
	writeJSON(w, http.StatusOK, folders)
}

// handleCreateFolder implements Test Case #1: Admin creates a folder on Main (#2), Standby (#3), and Archived (#4).
func (s *Server) handleCreateFolder(w http.ResponseWriter, r *http.Request) {
	start := time.Now()
	u, _ := auth.UserFromContext(r.Context())

	var req struct {
		Name         string `json:"name"`
		Path         string `json:"path"`
		ParentPath   string `json:"parent_path"`
		DepartmentID *int   `json:"department_id"`
	}
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
		writeJSONError(w, http.StatusBadRequest, "invalid json payload")
		return
	}
	raw := req.Path
	if raw == "" {
		if req.ParentPath != "" {
			raw = path.Join(req.ParentPath, req.Name)
		} else {
			raw = req.Name
		}
	}
	rel, err := storage.SanitizeRelPath(raw)
	if err != nil {
		writeJSONError(w, http.StatusBadRequest, err.Error())
		return
	}

	results, err := s.syncer.CreateFolderAll(r.Context(), rel)
	if err != nil {
		_ = s.store.AddSyncLog(r.Context(), db.SyncLog{
			Action:      "create_folder",
			TriggerType: "manual",
			Actor:       u.Username,
			SourceNode:  "main",
			TargetNodes: "main,standby,archived",
			Status:      "error",
			Summary:     fmt.Sprintf("Failed creating folder %q: %v", rel, err),
			DurationMs:  time.Since(start).Milliseconds(),
		})
		writeJSONError(w, http.StatusBadGateway, err.Error())
		return
	}

	parent := path.Dir(rel)
	if parent == "." {
		parent = ""
	}
	deptID := req.DepartmentID
	if deptID == nil {
		deptID = u.DepartmentID
	}
	mainURL, standbyURL, archiveURL := s.syncer.FolderURLs(rel)
	folder, err := s.store.UpsertFolder(r.Context(), rel, path.Base(rel), parent, deptID, &u.ID, mainURL, standbyURL, archiveURL)
	if err != nil {
		writeJSONError(w, http.StatusInternalServerError, err.Error())
		return
	}

	_ = s.store.TouchServerSync(r.Context(), []string{"main", "standby", "archived"}, "online")
	details, _ := json.Marshal(map[string]any{"folder": rel, "nodes": results})
	_ = s.store.AddSyncLog(r.Context(), db.SyncLog{
		Action:      "create_folder",
		TriggerType: "manual",
		Actor:       u.Username,
		SourceNode:  "main",
		TargetNodes: "main,standby,archived",
		Status:      "success",
		Summary:     fmt.Sprintf("Created folder %q on Servers #2 (Main), #3 (Standby), #4 (Archived)", rel),
		Details:     details,
		DurationMs:  time.Since(start).Milliseconds(),
	})

	writeJSON(w, http.StatusCreated, map[string]any{
		"folder": folder,
		"nodes":  results,
	})
}

func (s *Server) handleListFolderPerms(w http.ResponseWriter, r *http.Request) {
	id, err := strconv.Atoi(r.PathValue("id"))
	if err != nil {
		writeJSONError(w, http.StatusBadRequest, "invalid folder id")
		return
	}
	perms, err := s.store.ListFolderPermissions(r.Context(), id)
	if err != nil {
		writeJSONError(w, http.StatusInternalServerError, err.Error())
		return
	}
	writeJSON(w, http.StatusOK, perms)
}

func (s *Server) handleUpsertFolderPerm(w http.ResponseWriter, r *http.Request) {
	id, err := strconv.Atoi(r.PathValue("id"))
	if err != nil {
		writeJSONError(w, http.StatusBadRequest, "invalid folder id")
		return
	}
	var req struct {
		DepartmentID *int `json:"department_id"`
		UserID       *int `json:"user_id"`
		CanRead      bool `json:"can_read"`
		CanWrite     bool `json:"can_write"`
		CanDelete    bool `json:"can_delete"`
	}
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
		writeJSONError(w, http.StatusBadRequest, "invalid json payload")
		return
	}
	perm, err := s.store.UpsertFolderPermission(r.Context(), id, req.DepartmentID, req.UserID, req.CanRead, req.CanWrite, req.CanDelete)
	if err != nil {
		writeJSONError(w, http.StatusBadRequest, err.Error())
		return
	}
	writeJSON(w, http.StatusOK, perm)
}

func (s *Server) handleDeleteFolderPerm(w http.ResponseWriter, r *http.Request) {
	folderID, err := strconv.Atoi(r.PathValue("id"))
	if err != nil {
		writeJSONError(w, http.StatusBadRequest, "invalid folder id")
		return
	}
	permID, err := strconv.Atoi(r.PathValue("permId"))
	if err != nil {
		writeJSONError(w, http.StatusBadRequest, "invalid permission id")
		return
	}
	if err := s.store.DeleteFolderPermission(r.Context(), folderID, permID); err != nil {
		writeJSONError(w, http.StatusInternalServerError, err.Error())
		return
	}
	writeJSON(w, http.StatusOK, map[string]string{"status": "deleted"})
}
