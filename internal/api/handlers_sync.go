package api

import (
	"context"
	"encoding/json"
	"fmt"
	"net/http"
	"path"
	"strconv"
	"strings"
	"time"

	"github.com/robfig/cron/v3"

	"mission2-filesync/internal/auth"
	"mission2-filesync/internal/db"
	"mission2-filesync/internal/storage"
	"mission2-filesync/internal/syncer"
)

func (s *Server) handleHealth(w http.ResponseWriter, r *http.Request) {
	dbStatus := "online"
	if err := s.store.Ping(r.Context()); err != nil {
		dbStatus = "offline"
	}
	nodeHealth := s.syncer.CheckHealthAll(r.Context())
	servers, _ := s.store.ListStorageServers(r.Context())

	writeJSON(w, http.StatusOK, map[string]any{
		"service":         "central-service",
		"server_number": 5,
		"status":          "online",
		"database":        map[string]any{"server_number": 6, "status": dbStatus},
		"storage_nodes":   nodeHealth,
		"storage_servers": servers,
		"timestamp":       time.Now().UTC(),
	})
}

func (s *Server) handleNodesTrees(w http.ResponseWriter, r *http.Request) {
	cmp, err := s.syncer.CompareAllServers(r.Context())
	if err != nil {
		writeJSONError(w, http.StatusBadGateway, err.Error())
		return
	}
	writeJSON(w, http.StatusOK, cmp)
}

// handleSync implements Test Case #4 ("Sync" button in Web-App): makes all 3 servers' files/folders identical.
func (s *Server) handleSync(w http.ResponseWriter, r *http.Request) {
	u, _ := auth.UserFromContext(r.Context())
	var req struct {
		Target string `json:"target"`
		Mode   string `json:"mode"`
	}
	_ = json.NewDecoder(r.Body).Decode(&req)
	if req.Target == "" {
		req.Target = "all"
	}
	if req.Mode == "" {
		req.Mode = syncer.ModeFullSync
	}

	syncRes, cmp, err := s.executeSync(r.Context(), req.Target, req.Mode, "manual", u.Username, &u.ID)
	if err != nil {
		writeJSONError(w, http.StatusBadGateway, err.Error())
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{
		"sync":       syncRes,
		"comparison": cmp,
	})
}

func (s *Server) executeSync(ctx context.Context, target, mode, triggerType, actor string, actorID *int) (syncer.SyncResult, syncer.CompareResult, error) {
	s.syncOpMu.Lock()
	defer s.syncOpMu.Unlock()

	start := time.Now()
	syncRes, err := s.syncer.SyncFromMain(ctx, target, mode)
	if err != nil {
		_ = s.store.AddSyncLog(ctx, db.SyncLog{
			Action:      "sync_" + mode,
			TriggerType: triggerType,
			Actor:       actor,
			SourceNode:  "main",
			TargetNodes: target,
			Status:      "error",
			Summary:     fmt.Sprintf("Sync (%s -> %s) failed: %v", mode, target, err),
			DurationMs:  time.Since(start).Milliseconds(),
		})
		return syncRes, syncer.CompareResult{}, err
	}

	cmp, cmpErr := s.syncer.CompareAllServers(ctx)
	if cmpErr == nil {
		s.reconcileDatabaseWithTrees(ctx, cmp, syncRes, actorID)
	}

	touched := []string{"main"}
	if target == "standby" || target == "all" {
		touched = append(touched, "standby")
	}
	if target == "archived" || target == "all" {
		touched = append(touched, "archived")
	}
	_ = s.store.TouchServerSync(ctx, touched, "online")

	details, _ := json.Marshal(syncRes)
	_ = s.store.AddSyncLog(ctx, db.SyncLog{
		Action:      "sync_" + mode,
		TriggerType: triggerType,
		Actor:       actor,
		SourceNode:  "main",
		TargetNodes: target,
		Status:      "success",
		Summary: fmt.Sprintf("One-direction sync (%s -> %s): %d folders created, %d files copied, %d files pruned, identical=%t",
			mode, target, syncRes.FoldersCreated, syncRes.FilesCopied, syncRes.FilesPruned, syncRes.AllIdentical),
		Details:    details,
		DurationMs: time.Since(start).Milliseconds(),
	})
	return syncRes, cmp, nil
}

// reconcileDatabaseWithTrees syncs Server #6 PostgreSQL records to reflect actual live disk state on #2, #3, #4.
func (s *Server) reconcileDatabaseWithTrees(ctx context.Context, cmp syncer.CompareResult, syncRes syncer.SyncResult, actorID *int) {
	mainFolders := make(map[string]bool, len(cmp.Main.Folders))
	for _, fp := range cmp.Main.Folders {
		mainFolders[fp] = true
		if _, err := s.store.GetFolderByPath(ctx, fp); db.IsNotFound(err) {
			parent := path.Dir(fp)
			if parent == "." {
				parent = ""
			}
			mURL, sURL, aURL := s.syncer.FolderURLs(fp)
			_, _ = s.store.UpsertFolder(ctx, fp, path.Base(fp), parent, nil, actorID, mURL, sURL, aURL)
		}
	}

	existing, _ := s.store.ListFiles(ctx, "", true)
	existingByPath := make(map[string]db.FileRecord, len(existing))
	for _, rec := range existing {
		existingByPath[rec.Path] = rec
	}

	maxVer := make(map[string]int)
	for _, v := range cmp.Archived.Versions {
		if v.OriginalPath != "" && v.VersionNumber > maxVer[v.OriginalPath] {
			maxVer[v.OriginalPath] = v.VersionNumber
		}
	}
	for _, ev := range syncRes.ArchivedUploads {
		if ev.FilePath != "" && ev.VersionNumber > maxVer[ev.FilePath] {
			maxVer[ev.FilePath] = ev.VersionNumber
		}
	}

	mainFiles := make(map[string]storage.FileEntry, len(cmp.Main.Files))
	for _, f := range cmp.Main.Files {
		mainFiles[f.Path] = f
	}
	standbyFiles := make(map[string]bool, len(cmp.Standby.Files))
	for _, f := range cmp.Standby.Files {
		standbyFiles[f.Path] = true
	}
	archivedFiles := make(map[string]bool, len(cmp.Archived.Files))
	for _, f := range cmp.Archived.Files {
		archivedFiles[f.Path] = true
	}

	// Ensure every active file on Main (#2) is registered in DB
	for _, mf := range cmp.Main.Files {
		var folderID *int
		if mf.Folder != "" {
			if fld, err := s.store.GetFolderByPath(ctx, mf.Folder); err == nil {
				folderID = &fld.ID
			}
		}
		ct := detectContentType(mf.Name, "", nil)
		if prev, ok := existingByPath[mf.Path]; ok && prev.ContentType != "" {
			ct = prev.ContentType
		}
		mURL, sURL, aURL := s.syncer.FileURLs(mf.Path)
		_, _ = s.store.UpsertFile(ctx, db.FileRecord{
			FolderID:        folderID,
			Path:            mf.Path,
			Name:            mf.Name,
			FolderPath:      mf.Folder,
			Size:            mf.Size,
			SHA256:          mf.SHA256,
			ContentType:     ct,
			CurrentVersion:  maxVer[mf.Path],
			MainURL:         mURL,
			StandbyURL:      sURL,
			ArchiveURL:      aURL,
			OnMain:          true,
			OnStandby:       standbyFiles[mf.Path],
			OnArchived:      archivedFiles[mf.Path],
			DeletedFromMain: false,
			CreatedBy:       actorID,
		})
	}

	// Record immutable version snapshots created on #4 Archived during this sync
	for _, ev := range syncRes.ArchivedUploads {
		rec, err := s.store.GetFileByPath(ctx, ev.FilePath)
		if err != nil {
			continue
		}
		_, _ = s.store.AddFileVersion(ctx, db.FileVersion{
			FileID:        rec.ID,
			FilePath:      rec.Path,
			VersionNumber: ev.VersionNumber,
			ArchivePath:   ev.ArchivePath,
			ArchiveURL:    ev.ArchiveURL,
			SHA256:        ev.SHA256,
			Size:          ev.Size,
			Action:        "sync",
			CreatedBy:     actorID,
		})
	}

	// Update presence flags for existing DB rows (e.g., deleted files pruned during full_sync)
	for _, rec := range existing {
		_, onM := mainFiles[rec.Path]
		onS := standbyFiles[rec.Path]
		onA := archivedFiles[rec.Path]
		_ = s.store.UpdateFilePresence(ctx, rec.Path, onM, onS, onA, !onM)
	}
}

// --- Cron Scheduler Management (crontab-ui style) ---

func (s *Server) ReloadSchedules(ctx context.Context) error {
	schedules, err := s.store.ListSchedules(ctx)
	if err != nil {
		return err
	}

	s.cronMu.Lock()
	defer s.cronMu.Unlock()

	if s.cronEngine != nil {
		stopCtx := s.cronEngine.Stop()
		<-stopCtx.Done()
	}

	c := cron.New()
	entries := make(map[int]cron.EntryID)
	for _, sc := range schedules {
		if !sc.Enabled {
			continue
		}
		job := sc
		entryID, addErr := c.AddFunc(job.CronExpr, func() {
			bgCtx, cancel := context.WithTimeout(context.Background(), 2*time.Minute)
			defer cancel()
			_, _, runErr := s.executeSync(bgCtx, job.Target, job.Mode, "cron", "cron:"+job.Name, nil)
			status := "success"
			if runErr != nil {
				status = "error: " + runErr.Error()
			}
			_ = s.store.RecordScheduleRun(bgCtx, job.ID, status)
		})
		if addErr == nil {
			entries[job.ID] = entryID
		}
	}
	c.Start()
	s.cronEngine = c
	s.cronEntries = entries
	return nil
}

func (s *Server) handleListSchedules(w http.ResponseWriter, r *http.Request) {
	schedules, err := s.store.ListSchedules(r.Context())
	if err != nil {
		writeJSONError(w, http.StatusInternalServerError, err.Error())
		return
	}
	s.cronMu.Lock()
	for i := range schedules {
		if s.cronEngine != nil {
			if eid, ok := s.cronEntries[schedules[i].ID]; ok {
				next := s.cronEngine.Entry(eid).Next
				if !next.IsZero() {
					schedules[i].NextRunAt = &next
				}
			}
		}
	}
	s.cronMu.Unlock()
	writeJSON(w, http.StatusOK, schedules)
}

func (s *Server) handleCreateSchedule(w http.ResponseWriter, r *http.Request) {
	var req struct {
		Name     string `json:"name"`
		CronExpr string `json:"cron_expr"`
		Target   string `json:"target"`
		Mode     string `json:"mode"`
		Enabled  *bool  `json:"enabled"`
	}
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
		writeJSONError(w, http.StatusBadRequest, "invalid json payload")
		return
	}
	req.Name = strings.TrimSpace(req.Name)
	req.CronExpr = strings.TrimSpace(req.CronExpr)
	if req.Name == "" || req.CronExpr == "" {
		writeJSONError(w, http.StatusBadRequest, "name and cron_expr are required")
		return
	}
	if _, err := cron.ParseStandard(req.CronExpr); err != nil {
		writeJSONError(w, http.StatusBadRequest, "invalid 5-field cron expression: "+err.Error())
		return
	}
	enabled := true
	if req.Enabled != nil {
		enabled = *req.Enabled
	}
	sc, err := s.store.CreateSchedule(r.Context(), req.Name, req.CronExpr, req.Target, req.Mode, enabled)
	if err != nil {
		writeJSONError(w, http.StatusBadRequest, err.Error())
		return
	}
	_ = s.ReloadSchedules(r.Context())
	writeJSON(w, http.StatusCreated, sc)
}

func (s *Server) handleUpdateSchedule(w http.ResponseWriter, r *http.Request) {
	id, err := strconv.Atoi(r.PathValue("id"))
	if err != nil {
		writeJSONError(w, http.StatusBadRequest, "invalid schedule id")
		return
	}
	existing, err := s.store.GetSchedule(r.Context(), id)
	if err != nil {
		writeJSONError(w, http.StatusNotFound, "schedule not found")
		return
	}
	var req struct {
		Name     *string `json:"name"`
		CronExpr *string `json:"cron_expr"`
		Target   *string `json:"target"`
		Mode     *string `json:"mode"`
		Enabled  *bool   `json:"enabled"`
	}
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
		writeJSONError(w, http.StatusBadRequest, "invalid json payload")
		return
	}
	if req.Name != nil {
		existing.Name = strings.TrimSpace(*req.Name)
	}
	if req.CronExpr != nil {
		expr := strings.TrimSpace(*req.CronExpr)
		if _, err := cron.ParseStandard(expr); err != nil {
			writeJSONError(w, http.StatusBadRequest, "invalid cron expression: "+err.Error())
			return
		}
		existing.CronExpr = expr
	}
	if req.Target != nil {
		existing.Target = *req.Target
	}
	if req.Mode != nil {
		existing.Mode = *req.Mode
	}
	if req.Enabled != nil {
		existing.Enabled = *req.Enabled
	}
	updated, err := s.store.UpdateSchedule(r.Context(), id, existing.Name, existing.CronExpr, existing.Target, existing.Mode, existing.Enabled)
	if err != nil {
		writeJSONError(w, http.StatusBadRequest, err.Error())
		return
	}
	_ = s.ReloadSchedules(r.Context())
	writeJSON(w, http.StatusOK, updated)
}

func (s *Server) handleDeleteSchedule(w http.ResponseWriter, r *http.Request) {
	id, err := strconv.Atoi(r.PathValue("id"))
	if err != nil {
		writeJSONError(w, http.StatusBadRequest, "invalid schedule id")
		return
	}
	if err := s.store.DeleteSchedule(r.Context(), id); err != nil {
		writeJSONError(w, http.StatusInternalServerError, err.Error())
		return
	}
	_ = s.ReloadSchedules(r.Context())
	writeJSON(w, http.StatusOK, map[string]string{"status": "deleted"})
}

func (s *Server) handleRunSchedule(w http.ResponseWriter, r *http.Request) {
	u, _ := auth.UserFromContext(r.Context())
	id, err := strconv.Atoi(r.PathValue("id"))
	if err != nil {
		writeJSONError(w, http.StatusBadRequest, "invalid schedule id")
		return
	}
	sc, err := s.store.GetSchedule(r.Context(), id)
	if err != nil {
		writeJSONError(w, http.StatusNotFound, "schedule not found")
		return
	}
	syncRes, cmp, runErr := s.executeSync(r.Context(), sc.Target, sc.Mode, "cron_manual", u.Username, &u.ID)
	status := "success"
	if runErr != nil {
		status = "error: " + runErr.Error()
		_ = s.store.RecordScheduleRun(r.Context(), sc.ID, status)
		writeJSONError(w, http.StatusBadGateway, runErr.Error())
		return
	}
	_ = s.store.RecordScheduleRun(r.Context(), sc.ID, status)
	writeJSON(w, http.StatusOK, map[string]any{
		"schedule":   sc,
		"sync":       syncRes,
		"comparison": cmp,
	})
}

func (s *Server) handleListLogs(w http.ResponseWriter, r *http.Request) {
	limit, _ := strconv.Atoi(r.URL.Query().Get("limit"))
	logs, err := s.store.ListSyncLogs(r.Context(), limit)
	if err != nil {
		writeJSONError(w, http.StatusInternalServerError, err.Error())
		return
	}
	writeJSON(w, http.StatusOK, logs)
}
