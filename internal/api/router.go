package api

import (
	"context"
	"encoding/json"
	"net/http"
	"sync"

	"github.com/robfig/cron/v3"

	"mission2-filesync/internal/auth"
	"mission2-filesync/internal/db"
	"mission2-filesync/internal/syncer"
)

// Server implements Server #5 (Central Distributed Service).
type Server struct {
	store       *db.Store
	auth        *auth.Manager
	syncer      *syncer.Engine
	mux         *http.ServeMux
	cronMu      sync.Mutex
	cronEngine  *cron.Cron
	cronEntries map[int]cron.EntryID
	syncOpMu    sync.Mutex
}

func NewServer(store *db.Store, authMgr *auth.Manager, engine *syncer.Engine) *Server {
	s := &Server{
		store:       store,
		auth:        authMgr,
		syncer:      engine,
		mux:         http.NewServeMux(),
		cronEntries: make(map[int]cron.EntryID),
	}
	s.routes()
	return s
}

func (s *Server) StartScheduler(ctx context.Context) error {
	return s.ReloadSchedules(ctx)
}

func (s *Server) StopScheduler() {
	s.cronMu.Lock()
	defer s.cronMu.Unlock()
	if s.cronEngine != nil {
		ctx := s.cronEngine.Stop()
		<-ctx.Done()
		s.cronEngine = nil
	}
}

func (s *Server) Handler() http.Handler {
	return withCORS(s.mux)
}

func (s *Server) routes() {
	s.mux.HandleFunc("GET /health", s.handleHealth)
	s.mux.HandleFunc("POST /api/auth/login", s.handleLogin)
	s.mux.HandleFunc("GET /api/auth/me", s.requireAuth(s.handleMe))

	s.mux.HandleFunc("GET /api/departments", s.requireAdmin(s.handleListDepartments))
	s.mux.HandleFunc("POST /api/departments", s.requireAdmin(s.handleCreateDepartment))
	s.mux.HandleFunc("GET /api/users", s.requireAdmin(s.handleListUsers))
	s.mux.HandleFunc("POST /api/users", s.requireAdmin(s.handleCreateUser))

	s.mux.HandleFunc("GET /api/folders", s.requireAuth(s.handleListFolders))
	s.mux.HandleFunc("POST /api/folders", s.requireAdmin(s.handleCreateFolder))
	s.mux.HandleFunc("GET /api/folders/{id}/permissions", s.requireAdmin(s.handleListFolderPerms))
	s.mux.HandleFunc("POST /api/folders/{id}/permissions", s.requireAdmin(s.handleUpsertFolderPerm))
	s.mux.HandleFunc("DELETE /api/folders/{id}/permissions/{permId}", s.requireAdmin(s.handleDeleteFolderPerm))

	s.mux.HandleFunc("GET /api/files", s.requireAuth(s.handleListFiles))
	s.mux.HandleFunc("POST /api/files/upload", s.requireAuth(s.handleUploadFile))
	s.mux.HandleFunc("POST /api/files/create", s.requireAuth(s.handleCreateFile))
	s.mux.HandleFunc("GET /api/files/{id}/download", s.requireAuth(s.handleDownloadFile))
	s.mux.HandleFunc("DELETE /api/files/{id}", s.requireAuth(s.handleDeleteFile))
	s.mux.HandleFunc("GET /api/files/{id}/versions", s.requireAuth(s.handleListFileVersions))
	s.mux.HandleFunc("POST /api/files/{id}/restore", s.requireAuth(s.handleRestoreFile))

	s.mux.HandleFunc("POST /api/sync", s.requireAdmin(s.handleSync))
	s.mux.HandleFunc("GET /api/nodes/trees", s.requireAdmin(s.handleNodesTrees))
	s.mux.HandleFunc("GET /api/schedules", s.requireAdmin(s.handleListSchedules))
	s.mux.HandleFunc("POST /api/schedules", s.requireAdmin(s.handleCreateSchedule))
	s.mux.HandleFunc("PATCH /api/schedules/{id}", s.requireAdmin(s.handleUpdateSchedule))
	s.mux.HandleFunc("DELETE /api/schedules/{id}", s.requireAdmin(s.handleDeleteSchedule))
	s.mux.HandleFunc("POST /api/schedules/{id}/run", s.requireAdmin(s.handleRunSchedule))
	s.mux.HandleFunc("GET /api/logs", s.requireAdmin(s.handleListLogs))
}

func (s *Server) requireAuth(next http.HandlerFunc) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		tok := auth.ExtractToken(r)
		if tok == "" {
			writeJSONError(w, http.StatusUnauthorized, "authentication required")
			return
		}
		claims, err := s.auth.Verify(tok)
		if err != nil {
			writeJSONError(w, http.StatusUnauthorized, "invalid or expired token")
			return
		}
		user, err := s.store.GetUserByID(r.Context(), claims.UserID)
		if err != nil {
			writeJSONError(w, http.StatusUnauthorized, "user no longer exists")
			return
		}
		next(w, r.WithContext(auth.WithUser(r.Context(), user)))
	}
}

func (s *Server) requireAdmin(next http.HandlerFunc) http.HandlerFunc {
	return s.requireAuth(func(w http.ResponseWriter, r *http.Request) {
		u, ok := auth.UserFromContext(r.Context())
		if !ok || u.Role != "admin" {
			writeJSONError(w, http.StatusForbidden, "admin permission required")
			return
		}
		next(w, r)
	})
}

func withCORS(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Access-Control-Allow-Origin", "*")
		w.Header().Set("Access-Control-Allow-Methods", "GET, POST, PUT, PATCH, DELETE, OPTIONS")
		w.Header().Set("Access-Control-Allow-Headers", "Content-Type, Authorization")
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
