package db

import (
	"encoding/json"
	"time"
)

type StorageServer struct {
	ID          string     `json:"id"`
	Name        string     `json:"name"`
	Role        string     `json:"role"`
	InternalURL string     `json:"internal_url"`
	PublicURL   string     `json:"public_url"`
	Status      string     `json:"status"`
	LastSyncAt  *time.Time `json:"last_sync_at,omitempty"`
}

// NodeSeed configures an initial storage server row on startup.
type NodeSeed = StorageServer

type Department struct {
	ID          int       `json:"id"`
	Name        string    `json:"name"`
	Description string    `json:"description"`
	CreatedAt   time.Time `json:"created_at"`
}

type User struct {
	ID             int       `json:"id"`
	Username       string    `json:"username"`
	PasswordHash   string    `json:"-"`
	FullName       string    `json:"full_name"`
	Role           string    `json:"role"`
	DepartmentID   *int      `json:"department_id,omitempty"`
	DepartmentName string    `json:"department_name,omitempty"`
	CreatedAt      time.Time `json:"created_at"`
}

type Folder struct {
	ID             int       `json:"id"`
	Path           string    `json:"path"`
	Name           string    `json:"name"`
	ParentPath     string    `json:"parent_path"`
	DepartmentID   *int      `json:"department_id,omitempty"`
	DepartmentName string    `json:"department_name,omitempty"`
	CreatedBy      *int      `json:"created_by,omitempty"`
	CreatedByName  string    `json:"created_by_name,omitempty"`
	MainURL        string    `json:"main_url"`
	StandbyURL     string    `json:"standby_url"`
	ArchiveURL     string    `json:"archive_url"`
	FileCount      int       `json:"file_count"`
	CanRead        bool      `json:"can_read"`
	CanWrite       bool      `json:"can_write"`
	CanDelete      bool      `json:"can_delete"`
	CreatedAt      time.Time `json:"created_at"`
}

type FolderPermission struct {
	ID             int       `json:"id"`
	FolderID       int       `json:"folder_id"`
	DepartmentID   *int      `json:"department_id,omitempty"`
	DepartmentName string    `json:"department_name,omitempty"`
	UserID         *int      `json:"user_id,omitempty"`
	Username       string    `json:"username,omitempty"`
	CanRead        bool      `json:"can_read"`
	CanWrite       bool      `json:"can_write"`
	CanDelete      bool      `json:"can_delete"`
	CreatedAt      time.Time `json:"created_at"`
}

type FileRecord struct {
	ID              int       `json:"id"`
	FolderID        *int      `json:"folder_id,omitempty"`
	Path            string    `json:"path"`
	Name            string    `json:"name"`
	FolderPath      string    `json:"folder_path"`
	Size            int64     `json:"size"`
	SHA256          string    `json:"sha256"`
	ContentType     string    `json:"content_type"`
	CurrentVersion  int       `json:"current_version"`
	MainURL         string    `json:"main_url"`
	StandbyURL      string    `json:"standby_url"`
	ArchiveURL      string    `json:"archive_url"`
	OnMain          bool      `json:"on_main"`
	OnStandby       bool      `json:"on_standby"`
	OnArchived      bool      `json:"on_archived"`
	DeletedFromMain bool      `json:"deleted_from_main"`
	CreatedBy       *int      `json:"created_by,omitempty"`
	CreatedByName   string    `json:"created_by_name,omitempty"`
	CreatedAt       time.Time `json:"created_at"`
	UpdatedAt       time.Time `json:"updated_at"`
}

type FileVersion struct {
	ID            int       `json:"id"`
	FileID        int       `json:"file_id"`
	FilePath      string    `json:"file_path"`
	VersionNumber int       `json:"version_number"`
	ArchivePath   string    `json:"archive_path"`
	ArchiveURL    string    `json:"archive_url"`
	SHA256        string    `json:"sha256"`
	Size          int64     `json:"size"`
	Action        string    `json:"action"`
	CreatedBy     *int      `json:"created_by,omitempty"`
	CreatedByName string    `json:"created_by_name,omitempty"`
	CreatedAt     time.Time `json:"created_at"`
}

type SyncSchedule struct {
	ID         int        `json:"id"`
	Name       string     `json:"name"`
	CronExpr   string     `json:"cron_expr"`
	Target     string     `json:"target"`
	Mode       string     `json:"mode"`
	Enabled    bool       `json:"enabled"`
	LastRunAt  *time.Time `json:"last_run_at,omitempty"`
	LastStatus string     `json:"last_status"`
	NextRunAt  *time.Time `json:"next_run_at,omitempty"`
	CreatedAt  time.Time  `json:"created_at"`
}

type SyncLog struct {
	ID          int             `json:"id"`
	Action      string          `json:"action"`
	TriggerType string          `json:"trigger_type"`
	Actor       string          `json:"actor"`
	SourceNode  string          `json:"source_node"`
	TargetNodes string          `json:"target_nodes"`
	Status      string          `json:"status"`
	Summary     string          `json:"summary"`
	Details     json.RawMessage `json:"details"`
	DurationMs  int64           `json:"duration_ms"`
	CreatedAt   time.Time       `json:"created_at"`
}
