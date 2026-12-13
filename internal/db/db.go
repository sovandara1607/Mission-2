package db

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
	"golang.org/x/crypto/bcrypt"
)

// Store wraps PostgreSQL access for Server #6.
type Store struct {
	Pool *pgxpool.Pool
}

// Connect opens a pgxpool connection to PostgreSQL with retry support.
func Connect(ctx context.Context, databaseURL string) (*Store, error) {
	cfg, err := pgxpool.ParseConfig(databaseURL)
	if err != nil {
		return nil, fmt.Errorf("parse database url: %w", err)
	}
	cfg.MaxConns = 15

	var pool *pgxpool.Pool
	for attempt := 1; attempt <= 15; attempt++ {
		pool, err = pgxpool.NewWithConfig(ctx, cfg)
		if err == nil {
			if pingErr := pool.Ping(ctx); pingErr == nil {
				return &Store{Pool: pool}, nil
			} else {
				err = pingErr
				pool.Close()
			}
		}
		select {
		case <-ctx.Done():
			return nil, ctx.Err()
		case <-time.After(time.Second):
		}
	}
	return nil, fmt.Errorf("connect postgres after retries: %w", err)
}

func (s *Store) Close() {
	if s.Pool != nil {
		s.Pool.Close()
	}
}

func (s *Store) Ping(ctx context.Context) error {
	return s.Pool.Ping(ctx)
}

// Migrate creates all required tables and indexes idempotently.
func (s *Store) Migrate(ctx context.Context) error {
	const schema = `
CREATE TABLE IF NOT EXISTS storage_servers (
	id TEXT PRIMARY KEY,
	name TEXT NOT NULL,
	role TEXT NOT NULL,
	internal_url TEXT NOT NULL,
	public_url TEXT NOT NULL,
	status TEXT NOT NULL DEFAULT 'online',
	last_sync_at TIMESTAMPTZ
);

CREATE TABLE IF NOT EXISTS departments (
	id SERIAL PRIMARY KEY,
	name TEXT UNIQUE NOT NULL,
	description TEXT NOT NULL DEFAULT '',
	created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS users (
	id SERIAL PRIMARY KEY,
	username TEXT UNIQUE NOT NULL,
	password_hash TEXT NOT NULL,
	full_name TEXT NOT NULL,
	role TEXT NOT NULL CHECK (role IN ('admin', 'user')),
	department_id INT REFERENCES departments(id) ON DELETE SET NULL,
	created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS folders (
	id SERIAL PRIMARY KEY,
	path TEXT UNIQUE NOT NULL,
	name TEXT NOT NULL,
	parent_path TEXT NOT NULL DEFAULT '',
	department_id INT REFERENCES departments(id) ON DELETE SET NULL,
	created_by INT REFERENCES users(id) ON DELETE SET NULL,
	main_url TEXT NOT NULL DEFAULT '',
	standby_url TEXT NOT NULL DEFAULT '',
	archive_url TEXT NOT NULL DEFAULT '',
	created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS folder_permissions (
	id SERIAL PRIMARY KEY,
	folder_id INT NOT NULL REFERENCES folders(id) ON DELETE CASCADE,
	department_id INT REFERENCES departments(id) ON DELETE CASCADE,
	user_id INT REFERENCES users(id) ON DELETE CASCADE,
	can_read BOOLEAN NOT NULL DEFAULT TRUE,
	can_write BOOLEAN NOT NULL DEFAULT TRUE,
	can_delete BOOLEAN NOT NULL DEFAULT FALSE,
	created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
	CHECK ((department_id IS NOT NULL AND user_id IS NULL) OR (department_id IS NULL AND user_id IS NOT NULL))
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_folder_perm_dept
	ON folder_permissions(folder_id, department_id)
	WHERE department_id IS NOT NULL;

CREATE UNIQUE INDEX IF NOT EXISTS idx_folder_perm_user
	ON folder_permissions(folder_id, user_id)
	WHERE user_id IS NOT NULL;

CREATE TABLE IF NOT EXISTS files (
	id SERIAL PRIMARY KEY,
	folder_id INT REFERENCES folders(id) ON DELETE SET NULL,
	path TEXT UNIQUE NOT NULL,
	name TEXT NOT NULL,
	folder_path TEXT NOT NULL DEFAULT '',
	size BIGINT NOT NULL DEFAULT 0,
	sha256 TEXT NOT NULL DEFAULT '',
	content_type TEXT NOT NULL DEFAULT 'application/octet-stream',
	current_version INT NOT NULL DEFAULT 1,
	main_url TEXT NOT NULL DEFAULT '',
	standby_url TEXT NOT NULL DEFAULT '',
	archive_url TEXT NOT NULL DEFAULT '',
	on_main BOOLEAN NOT NULL DEFAULT TRUE,
	on_standby BOOLEAN NOT NULL DEFAULT TRUE,
	on_archived BOOLEAN NOT NULL DEFAULT TRUE,
	deleted_from_main BOOLEAN NOT NULL DEFAULT FALSE,
	created_by INT REFERENCES users(id) ON DELETE SET NULL,
	created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
	updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS file_versions (
	id SERIAL PRIMARY KEY,
	file_id INT NOT NULL REFERENCES files(id) ON DELETE CASCADE,
	file_path TEXT NOT NULL,
	version_number INT NOT NULL,
	archive_path TEXT NOT NULL,
	archive_url TEXT NOT NULL,
	sha256 TEXT NOT NULL,
	size BIGINT NOT NULL,
	action TEXT NOT NULL,
	created_by INT REFERENCES users(id) ON DELETE SET NULL,
	created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS sync_schedules (
	id SERIAL PRIMARY KEY,
	name TEXT NOT NULL,
	cron_expr TEXT NOT NULL,
	target TEXT NOT NULL CHECK (target IN ('standby', 'archived', 'all')),
	mode TEXT NOT NULL CHECK (mode IN ('mirror', 'archive_only', 'full_sync')),
	enabled BOOLEAN NOT NULL DEFAULT TRUE,
	last_run_at TIMESTAMPTZ,
	last_status TEXT NOT NULL DEFAULT '',
	created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS sync_logs (
	id SERIAL PRIMARY KEY,
	action TEXT NOT NULL,
	trigger_type TEXT NOT NULL,
	actor TEXT NOT NULL,
	source_node TEXT NOT NULL DEFAULT 'main',
	target_nodes TEXT NOT NULL,
	status TEXT NOT NULL,
	summary TEXT NOT NULL,
	details JSONB NOT NULL DEFAULT '{}'::jsonb,
	duration_ms BIGINT NOT NULL DEFAULT 0,
	created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
`
	_, err := s.Pool.Exec(ctx, schema)
	return err
}

// Seed inserts default storage servers, departments, users, and cron schedules idempotently.
func (s *Store) Seed(ctx context.Context, servers []StorageServer) error {
	for _, srv := range servers {
		_, err := s.Pool.Exec(ctx, `
			INSERT INTO storage_servers (id, name, role, internal_url, public_url, status)
			VALUES ($1, $2, $3, $4, $5, 'online')
			ON CONFLICT (id) DO UPDATE SET
				name = EXCLUDED.name,
				role = EXCLUDED.role,
				internal_url = EXCLUDED.internal_url,
				public_url = EXCLUDED.public_url
		`, srv.ID, srv.Name, srv.Role, srv.InternalURL, srv.PublicURL)
		if err != nil {
			return fmt.Errorf("upsert storage server %s: %w", srv.ID, err)
		}
	}

	depts := []struct{ name, desc string }{
		{"Engineering", "Core engineering and distributed systems team"},
		{"Finance", "Accounting, budgets, and financial records"},
		{"HR", "Human resources and personnel files"},
		{"Operations", "Infrastructure and daily operations"},
	}
	deptIDs := make(map[string]int)
	for _, d := range depts {
		var id int
		err := s.Pool.QueryRow(ctx, `
			INSERT INTO departments (name, description)
			VALUES ($1, $2)
			ON CONFLICT (name) DO UPDATE SET description = EXCLUDED.description
			RETURNING id
		`, d.name, d.desc).Scan(&id)
		if err != nil {
			return fmt.Errorf("seed department %s: %w", d.name, err)
		}
		deptIDs[d.name] = id
	}

	defaultUsers := []struct {
		username string
		password string
		fullName string
		role     string
		dept     string
	}{
		{"admin", "admin123", "System Administrator", "admin", "Engineering"},
		{"alice", "alice123", "Alice Chan", "user", "Engineering"},
		{"bob", "bob123", "Bob Sok", "user", "Finance"},
	}
	for _, u := range defaultUsers {
		var exists bool
		if err := s.Pool.QueryRow(ctx, `SELECT EXISTS(SELECT 1 FROM users WHERE username = $1)`, u.username).Scan(&exists); err != nil {
			return err
		}
		if exists {
			continue
		}
		hash, err := bcrypt.GenerateFromPassword([]byte(u.password), bcrypt.DefaultCost)
		if err != nil {
			return err
		}
		dID := deptIDs[u.dept]
		_, err = s.Pool.Exec(ctx, `
			INSERT INTO users (username, password_hash, full_name, role, department_id)
			VALUES ($1, $2, $3, $4, $5)
		`, u.username, string(hash), u.fullName, u.role, dID)
		if err != nil {
			return fmt.Errorf("seed user %s: %w", u.username, err)
		}
	}

	var schedCount int
	if err := s.Pool.QueryRow(ctx, `SELECT COUNT(*) FROM sync_schedules`).Scan(&schedCount); err != nil {
		return err
	}
	if schedCount == 0 {
		_, err := s.Pool.Exec(ctx, `
			INSERT INTO sync_schedules (name, cron_expr, target, mode, enabled) VALUES
			('Backup #1 — Standby Mirror', '*/5 * * * *', 'standby', 'mirror', TRUE),
			('Backup #2 — Archived Replication', '*/10 * * * *', 'archived', 'archive_only', TRUE)
		`)
		if err != nil {
			return fmt.Errorf("seed schedules: %w", err)
		}
	}
	return nil
}

// --- Storage Servers ---

func (s *Store) ListStorageServers(ctx context.Context) ([]StorageServer, error) {
	rows, err := s.Pool.Query(ctx, `
		SELECT id, name, role, internal_url, public_url, status, last_sync_at
		FROM storage_servers
		ORDER BY CASE role WHEN 'main' THEN 1 WHEN 'standby' THEN 2 ELSE 3 END
	`)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	var out []StorageServer
	for rows.Next() {
		var srv StorageServer
		if err := rows.Scan(&srv.ID, &srv.Name, &srv.Role, &srv.InternalURL, &srv.PublicURL, &srv.Status, &srv.LastSyncAt); err != nil {
			return nil, err
		}
		out = append(out, srv)
	}
	return out, rows.Err()
}

func (s *Store) TouchServerSync(ctx context.Context, serverIDs []string, status string) error {
	for _, id := range serverIDs {
		_, err := s.Pool.Exec(ctx, `
			UPDATE storage_servers SET status = $2, last_sync_at = NOW() WHERE id = $1
		`, id, status)
		if err != nil {
			return err
		}
	}
	return nil
}

// --- Departments & Users ---

func (s *Store) ListDepartments(ctx context.Context) ([]Department, error) {
	rows, err := s.Pool.Query(ctx, `SELECT id, name, description, created_at FROM departments ORDER BY name`)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := []Department{}
	for rows.Next() {
		var d Department
		if err := rows.Scan(&d.ID, &d.Name, &d.Description, &d.CreatedAt); err != nil {
			return nil, err
		}
		out = append(out, d)
	}
	return out, rows.Err()
}

func (s *Store) CreateDepartment(ctx context.Context, name, desc string) (Department, error) {
	var d Department
	err := s.Pool.QueryRow(ctx, `
		INSERT INTO departments (name, description) VALUES ($1, $2)
		RETURNING id, name, description, created_at
	`, name, desc).Scan(&d.ID, &d.Name, &d.Description, &d.CreatedAt)
	return d, err
}

func (s *Store) GetUserByUsername(ctx context.Context, username string) (User, error) {
	var u User
	err := s.Pool.QueryRow(ctx, `
		SELECT u.id, u.username, u.password_hash, u.full_name, u.role, u.department_id, COALESCE(d.name, ''), u.created_at
		FROM users u
		LEFT JOIN departments d ON d.id = u.department_id
		WHERE u.username = $1
	`, username).Scan(&u.ID, &u.Username, &u.PasswordHash, &u.FullName, &u.Role, &u.DepartmentID, &u.DepartmentName, &u.CreatedAt)
	return u, err
}

func (s *Store) GetUserByID(ctx context.Context, id int) (User, error) {
	var u User
	err := s.Pool.QueryRow(ctx, `
		SELECT u.id, u.username, u.password_hash, u.full_name, u.role, u.department_id, COALESCE(d.name, ''), u.created_at
		FROM users u
		LEFT JOIN departments d ON d.id = u.department_id
		WHERE u.id = $1
	`, id).Scan(&u.ID, &u.Username, &u.PasswordHash, &u.FullName, &u.Role, &u.DepartmentID, &u.DepartmentName, &u.CreatedAt)
	return u, err
}

func (s *Store) ListUsers(ctx context.Context) ([]User, error) {
	rows, err := s.Pool.Query(ctx, `
		SELECT u.id, u.username, u.full_name, u.role, u.department_id, COALESCE(d.name, ''), u.created_at
		FROM users u
		LEFT JOIN departments d ON d.id = u.department_id
		ORDER BY u.role ASC, u.username ASC
	`)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := []User{}
	for rows.Next() {
		var u User
		if err := rows.Scan(&u.ID, &u.Username, &u.FullName, &u.Role, &u.DepartmentID, &u.DepartmentName, &u.CreatedAt); err != nil {
			return nil, err
		}
		out = append(out, u)
	}
	return out, rows.Err()
}

func (s *Store) CreateUser(ctx context.Context, username, passwordHash, fullName, role string, deptID *int) (User, error) {
	var id int
	err := s.Pool.QueryRow(ctx, `
		INSERT INTO users (username, password_hash, full_name, role, department_id)
		VALUES ($1, $2, $3, $4, $5)
		RETURNING id
	`, username, passwordHash, fullName, role, deptID).Scan(&id)
	if err != nil {
		return User{}, err
	}
	return s.GetUserByID(ctx, id)
}

// --- Folders & Permissions ---

func (s *Store) UpsertFolder(ctx context.Context, path, name, parentPath string, deptID, createdBy *int, mainURL, standbyURL, archiveURL string) (Folder, error) {
	var f Folder
	err := s.Pool.QueryRow(ctx, `
		INSERT INTO folders (path, name, parent_path, department_id, created_by, main_url, standby_url, archive_url)
		VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
		ON CONFLICT (path) DO UPDATE SET
			main_url = EXCLUDED.main_url,
			standby_url = EXCLUDED.standby_url,
			archive_url = EXCLUDED.archive_url
		RETURNING id, path, name, parent_path, department_id, created_by, main_url, standby_url, archive_url, created_at
	`, path, name, parentPath, deptID, createdBy, mainURL, standbyURL, archiveURL).Scan(
		&f.ID, &f.Path, &f.Name, &f.ParentPath, &f.DepartmentID, &f.CreatedBy, &f.MainURL, &f.StandbyURL, &f.ArchiveURL, &f.CreatedAt,
	)
	if err != nil {
		return f, err
	}
	if deptID != nil {
		_, _ = s.Pool.Exec(ctx, `
			INSERT INTO folder_permissions (folder_id, department_id, can_read, can_write, can_delete)
			VALUES ($1, $2, TRUE, TRUE, TRUE)
			ON CONFLICT (folder_id, department_id) WHERE department_id IS NOT NULL DO NOTHING
		`, f.ID, *deptID)
	}
	f.CanRead, f.CanWrite, f.CanDelete = true, true, true
	return f, nil
}

func (s *Store) GetFolderByID(ctx context.Context, id int) (Folder, error) {
	var f Folder
	err := s.Pool.QueryRow(ctx, `
		SELECT f.id, f.path, f.name, f.parent_path, f.department_id, COALESCE(d.name,''), f.created_by, COALESCE(u.username,''),
		       f.main_url, f.standby_url, f.archive_url, f.created_at
		FROM folders f
		LEFT JOIN departments d ON d.id = f.department_id
		LEFT JOIN users u ON u.id = f.created_by
		WHERE f.id = $1
	`, id).Scan(&f.ID, &f.Path, &f.Name, &f.ParentPath, &f.DepartmentID, &f.DepartmentName, &f.CreatedBy, &f.CreatedByName,
		&f.MainURL, &f.StandbyURL, &f.ArchiveURL, &f.CreatedAt)
	return f, err
}

func (s *Store) GetFolderByPath(ctx context.Context, p string) (Folder, error) {
	var f Folder
	err := s.Pool.QueryRow(ctx, `
		SELECT f.id, f.path, f.name, f.parent_path, f.department_id, COALESCE(d.name,''), f.created_by, COALESCE(u.username,''),
		       f.main_url, f.standby_url, f.archive_url, f.created_at
		FROM folders f
		LEFT JOIN departments d ON d.id = f.department_id
		LEFT JOIN users u ON u.id = f.created_by
		WHERE f.path = $1
	`, p).Scan(&f.ID, &f.Path, &f.Name, &f.ParentPath, &f.DepartmentID, &f.DepartmentName, &f.CreatedBy, &f.CreatedByName,
		&f.MainURL, &f.StandbyURL, &f.ArchiveURL, &f.CreatedAt)
	return f, err
}

func (s *Store) ListFoldersForUser(ctx context.Context, user User) ([]Folder, error) {
	if user.Role == "admin" {
		rows, err := s.Pool.Query(ctx, `
			SELECT f.id, f.path, f.name, f.parent_path, f.department_id, COALESCE(d.name,''), f.created_by, COALESCE(u.username,''),
			       f.main_url, f.standby_url, f.archive_url,
			       (SELECT COUNT(*) FROM files fi WHERE fi.folder_path = f.path AND (fi.on_main OR fi.on_standby OR fi.on_archived)) AS file_count,
			       f.created_at
			FROM folders f
			LEFT JOIN departments d ON d.id = f.department_id
			LEFT JOIN users u ON u.id = f.created_by
			ORDER BY f.path ASC
		`)
		if err != nil {
			return nil, err
		}
		defer rows.Close()
		out := []Folder{}
		for rows.Next() {
			var f Folder
			if err := rows.Scan(&f.ID, &f.Path, &f.Name, &f.ParentPath, &f.DepartmentID, &f.DepartmentName, &f.CreatedBy, &f.CreatedByName,
				&f.MainURL, &f.StandbyURL, &f.ArchiveURL, &f.FileCount, &f.CreatedAt); err != nil {
				return nil, err
			}
			f.CanRead, f.CanWrite, f.CanDelete = true, true, true
			out = append(out, f)
		}
		return out, rows.Err()
	}

	rows, err := s.Pool.Query(ctx, `
		SELECT f.id, f.path, f.name, f.parent_path, f.department_id, COALESCE(d.name,''), f.created_by, COALESCE(u.username,''),
		       f.main_url, f.standby_url, f.archive_url,
		       (SELECT COUNT(*) FROM files fi WHERE fi.folder_path = f.path AND (fi.on_main OR fi.on_standby OR fi.on_archived)) AS file_count,
		       BOOL_OR(fp.can_read) AS can_read,
		       BOOL_OR(fp.can_write) AS can_write,
		       BOOL_OR(fp.can_delete) AS can_delete,
		       f.created_at
		FROM folders f
		JOIN folder_permissions fp ON fp.folder_id = f.id
		LEFT JOIN departments d ON d.id = f.department_id
		LEFT JOIN users u ON u.id = f.created_by
		WHERE (fp.user_id = $1 OR ($2::INT IS NOT NULL AND fp.department_id = $2::INT))
		  AND fp.can_read = TRUE
		GROUP BY f.id, d.name, u.username
		ORDER BY f.path ASC
	`, user.ID, user.DepartmentID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := []Folder{}
	for rows.Next() {
		var f Folder
		if err := rows.Scan(&f.ID, &f.Path, &f.Name, &f.ParentPath, &f.DepartmentID, &f.DepartmentName, &f.CreatedBy, &f.CreatedByName,
			&f.MainURL, &f.StandbyURL, &f.ArchiveURL, &f.FileCount, &f.CanRead, &f.CanWrite, &f.CanDelete, &f.CreatedAt); err != nil {
			return nil, err
		}
		out = append(out, f)
	}
	return out, rows.Err()
}

func (s *Store) CheckFolderAccess(ctx context.Context, user User, folderID int) (canRead, canWrite, canDelete bool, err error) {
	if user.Role == "admin" {
		return true, true, true, nil
	}
	err = s.Pool.QueryRow(ctx, `
		SELECT COALESCE(BOOL_OR(can_read), FALSE),
		       COALESCE(BOOL_OR(can_write), FALSE),
		       COALESCE(BOOL_OR(can_delete), FALSE)
		FROM folder_permissions
		WHERE folder_id = $1
		  AND (user_id = $2 OR ($3::INT IS NOT NULL AND department_id = $3::INT))
	`, folderID, user.ID, user.DepartmentID).Scan(&canRead, &canWrite, &canDelete)
	return
}

func (s *Store) ListFolderPermissions(ctx context.Context, folderID int) ([]FolderPermission, error) {
	rows, err := s.Pool.Query(ctx, `
		SELECT fp.id, fp.folder_id, fp.department_id, COALESCE(d.name,''), fp.user_id, COALESCE(u.username,''),
		       fp.can_read, fp.can_write, fp.can_delete, fp.created_at
		FROM folder_permissions fp
		LEFT JOIN departments d ON d.id = fp.department_id
		LEFT JOIN users u ON u.id = fp.user_id
		WHERE fp.folder_id = $1
		ORDER BY fp.id ASC
	`, folderID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := []FolderPermission{}
	for rows.Next() {
		var p FolderPermission
		if err := rows.Scan(&p.ID, &p.FolderID, &p.DepartmentID, &p.DepartmentName, &p.UserID, &p.Username,
			&p.CanRead, &p.CanWrite, &p.CanDelete, &p.CreatedAt); err != nil {
			return nil, err
		}
		out = append(out, p)
	}
	return out, rows.Err()
}

func (s *Store) UpsertFolderPermission(ctx context.Context, folderID int, deptID, userID *int, canRead, canWrite, canDelete bool) (FolderPermission, error) {
	if (deptID == nil && userID == nil) || (deptID != nil && userID != nil) {
		return FolderPermission{}, errors.New("specify exactly one of department_id or user_id")
	}
	var id int
	var err error
	if deptID != nil {
		err = s.Pool.QueryRow(ctx, `
			INSERT INTO folder_permissions (folder_id, department_id, can_read, can_write, can_delete)
			VALUES ($1, $2, $3, $4, $5)
			ON CONFLICT (folder_id, department_id) WHERE department_id IS NOT NULL
			DO UPDATE SET can_read = EXCLUDED.can_read, can_write = EXCLUDED.can_write, can_delete = EXCLUDED.can_delete
			RETURNING id
		`, folderID, *deptID, canRead, canWrite, canDelete).Scan(&id)
	} else {
		err = s.Pool.QueryRow(ctx, `
			INSERT INTO folder_permissions (folder_id, user_id, can_read, can_write, can_delete)
			VALUES ($1, $2, $3, $4, $5)
			ON CONFLICT (folder_id, user_id) WHERE user_id IS NOT NULL
			DO UPDATE SET can_read = EXCLUDED.can_read, can_write = EXCLUDED.can_write, can_delete = EXCLUDED.can_delete
			RETURNING id
		`, folderID, *userID, canRead, canWrite, canDelete).Scan(&id)
	}
	if err != nil {
		return FolderPermission{}, err
	}
	var p FolderPermission
	err = s.Pool.QueryRow(ctx, `
		SELECT fp.id, fp.folder_id, fp.department_id, COALESCE(d.name,''), fp.user_id, COALESCE(u.username,''),
		       fp.can_read, fp.can_write, fp.can_delete, fp.created_at
		FROM folder_permissions fp
		LEFT JOIN departments d ON d.id = fp.department_id
		LEFT JOIN users u ON u.id = fp.user_id
		WHERE fp.id = $1
	`, id).Scan(&p.ID, &p.FolderID, &p.DepartmentID, &p.DepartmentName, &p.UserID, &p.Username,
		&p.CanRead, &p.CanWrite, &p.CanDelete, &p.CreatedAt)
	return p, err
}

func (s *Store) DeleteFolderPermission(ctx context.Context, folderID, permID int) error {
	_, err := s.Pool.Exec(ctx, `DELETE FROM folder_permissions WHERE id = $1 AND folder_id = $2`, permID, folderID)
	return err
}

func (s *Store) DeleteFolderByPath(ctx context.Context, p string) error {
	_, err := s.Pool.Exec(ctx, `DELETE FROM folders WHERE path = $1`, p)
	return err
}

// --- Files & Versions ---

func (s *Store) UpsertFile(ctx context.Context, rec FileRecord) (FileRecord, error) {
	var out FileRecord
	err := s.Pool.QueryRow(ctx, `
		INSERT INTO files (
			folder_id, path, name, folder_path, size, sha256, content_type, current_version,
			main_url, standby_url, archive_url, on_main, on_standby, on_archived, deleted_from_main, created_by
		) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16)
		ON CONFLICT (path) DO UPDATE SET
			folder_id = COALESCE(EXCLUDED.folder_id, files.folder_id),
			size = EXCLUDED.size,
			sha256 = EXCLUDED.sha256,
			content_type = EXCLUDED.content_type,
			current_version = GREATEST(EXCLUDED.current_version, files.current_version),
			main_url = EXCLUDED.main_url,
			standby_url = EXCLUDED.standby_url,
			archive_url = EXCLUDED.archive_url,
			on_main = EXCLUDED.on_main,
			on_standby = EXCLUDED.on_standby,
			on_archived = EXCLUDED.on_archived,
			deleted_from_main = EXCLUDED.deleted_from_main,
			updated_at = NOW()
		RETURNING id, folder_id, path, name, folder_path, size, sha256, content_type, current_version,
		          main_url, standby_url, archive_url, on_main, on_standby, on_archived, deleted_from_main,
		          created_by, created_at, updated_at
	`, rec.FolderID, rec.Path, rec.Name, rec.FolderPath, rec.Size, rec.SHA256, rec.ContentType, rec.CurrentVersion,
		rec.MainURL, rec.StandbyURL, rec.ArchiveURL, rec.OnMain, rec.OnStandby, rec.OnArchived, rec.DeletedFromMain, rec.CreatedBy,
	).Scan(
		&out.ID, &out.FolderID, &out.Path, &out.Name, &out.FolderPath, &out.Size, &out.SHA256, &out.ContentType, &out.CurrentVersion,
		&out.MainURL, &out.StandbyURL, &out.ArchiveURL, &out.OnMain, &out.OnStandby, &out.OnArchived, &out.DeletedFromMain,
		&out.CreatedBy, &out.CreatedAt, &out.UpdatedAt,
	)
	return out, err
}

func (s *Store) AddFileVersion(ctx context.Context, v FileVersion) (FileVersion, error) {
	err := s.Pool.QueryRow(ctx, `
		INSERT INTO file_versions (file_id, file_path, version_number, archive_path, archive_url, sha256, size, action, created_by)
		VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
		RETURNING id, created_at
	`, v.FileID, v.FilePath, v.VersionNumber, v.ArchivePath, v.ArchiveURL, v.SHA256, v.Size, v.Action, v.CreatedBy).
		Scan(&v.ID, &v.CreatedAt)
	return v, err
}

func (s *Store) GetFileByID(ctx context.Context, id int) (FileRecord, error) {
	var f FileRecord
	err := s.Pool.QueryRow(ctx, `
		SELECT fi.id, fi.folder_id, fi.path, fi.name, fi.folder_path, fi.size, fi.sha256, fi.content_type, fi.current_version,
		       fi.main_url, fi.standby_url, fi.archive_url, fi.on_main, fi.on_standby, fi.on_archived, fi.deleted_from_main,
		       fi.created_by, COALESCE(u.username,''), fi.created_at, fi.updated_at
		FROM files fi
		LEFT JOIN users u ON u.id = fi.created_by
		WHERE fi.id = $1
	`, id).Scan(
		&f.ID, &f.FolderID, &f.Path, &f.Name, &f.FolderPath, &f.Size, &f.SHA256, &f.ContentType, &f.CurrentVersion,
		&f.MainURL, &f.StandbyURL, &f.ArchiveURL, &f.OnMain, &f.OnStandby, &f.OnArchived, &f.DeletedFromMain,
		&f.CreatedBy, &f.CreatedByName, &f.CreatedAt, &f.UpdatedAt,
	)
	return f, err
}

func (s *Store) GetFileByPath(ctx context.Context, p string) (FileRecord, error) {
	var f FileRecord
	err := s.Pool.QueryRow(ctx, `
		SELECT fi.id, fi.folder_id, fi.path, fi.name, fi.folder_path, fi.size, fi.sha256, fi.content_type, fi.current_version,
		       fi.main_url, fi.standby_url, fi.archive_url, fi.on_main, fi.on_standby, fi.on_archived, fi.deleted_from_main,
		       fi.created_by, COALESCE(u.username,''), fi.created_at, fi.updated_at
		FROM files fi
		LEFT JOIN users u ON u.id = fi.created_by
		WHERE fi.path = $1
	`, p).Scan(
		&f.ID, &f.FolderID, &f.Path, &f.Name, &f.FolderPath, &f.Size, &f.SHA256, &f.ContentType, &f.CurrentVersion,
		&f.MainURL, &f.StandbyURL, &f.ArchiveURL, &f.OnMain, &f.OnStandby, &f.OnArchived, &f.DeletedFromMain,
		&f.CreatedBy, &f.CreatedByName, &f.CreatedAt, &f.UpdatedAt,
	)
	return f, err
}

func (s *Store) ListFiles(ctx context.Context, folderPath string, includeArchived bool) ([]FileRecord, error) {
	query := `
		SELECT fi.id, fi.folder_id, fi.path, fi.name, fi.folder_path, fi.size, fi.sha256, fi.content_type, fi.current_version,
		       fi.main_url, fi.standby_url, fi.archive_url, fi.on_main, fi.on_standby, fi.on_archived, fi.deleted_from_main,
		       fi.created_by, COALESCE(u.username,''), fi.created_at, fi.updated_at
		FROM files fi
		LEFT JOIN users u ON u.id = fi.created_by
		WHERE ($1 = '' OR fi.folder_path = $1)
		  AND ($2 = TRUE OR fi.on_main = TRUE)
		ORDER BY fi.path ASC
	`
	rows, err := s.Pool.Query(ctx, query, folderPath, includeArchived)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := []FileRecord{}
	for rows.Next() {
		var f FileRecord
		if err := rows.Scan(
			&f.ID, &f.FolderID, &f.Path, &f.Name, &f.FolderPath, &f.Size, &f.SHA256, &f.ContentType, &f.CurrentVersion,
			&f.MainURL, &f.StandbyURL, &f.ArchiveURL, &f.OnMain, &f.OnStandby, &f.OnArchived, &f.DeletedFromMain,
			&f.CreatedBy, &f.CreatedByName, &f.CreatedAt, &f.UpdatedAt,
		); err != nil {
			return nil, err
		}
		out = append(out, f)
	}
	return out, rows.Err()
}

func (s *Store) UpdateFilePresence(ctx context.Context, path string, onMain, onStandby, onArchived, deletedFromMain bool) error {
	_, err := s.Pool.Exec(ctx, `
		UPDATE files
		SET on_main = $2, on_standby = $3, on_archived = $4, deleted_from_main = $5, updated_at = NOW()
		WHERE path = $1
	`, path, onMain, onStandby, onArchived, deletedFromMain)
	return err
}

func (s *Store) ListFileVersions(ctx context.Context, fileID int) ([]FileVersion, error) {
	rows, err := s.Pool.Query(ctx, `
		SELECT fv.id, fv.file_id, fv.file_path, fv.version_number, fv.archive_path, fv.archive_url,
		       fv.sha256, fv.size, fv.action, fv.created_by, COALESCE(u.username,''), fv.created_at
		FROM file_versions fv
		LEFT JOIN users u ON u.id = fv.created_by
		WHERE fv.file_id = $1
		ORDER BY fv.version_number DESC
	`, fileID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := []FileVersion{}
	for rows.Next() {
		var v FileVersion
		if err := rows.Scan(&v.ID, &v.FileID, &v.FilePath, &v.VersionNumber, &v.ArchivePath, &v.ArchiveURL,
			&v.SHA256, &v.Size, &v.Action, &v.CreatedBy, &v.CreatedByName, &v.CreatedAt); err != nil {
			return nil, err
		}
		out = append(out, v)
	}
	return out, rows.Err()
}

// --- Schedules ---

func (s *Store) ListSchedules(ctx context.Context) ([]SyncSchedule, error) {
	rows, err := s.Pool.Query(ctx, `
		SELECT id, name, cron_expr, target, mode, enabled, last_run_at, last_status, created_at
		FROM sync_schedules ORDER BY id ASC
	`)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := []SyncSchedule{}
	for rows.Next() {
		var sc SyncSchedule
		if err := rows.Scan(&sc.ID, &sc.Name, &sc.CronExpr, &sc.Target, &sc.Mode, &sc.Enabled, &sc.LastRunAt, &sc.LastStatus, &sc.CreatedAt); err != nil {
			return nil, err
		}
		out = append(out, sc)
	}
	return out, rows.Err()
}

func (s *Store) GetSchedule(ctx context.Context, id int) (SyncSchedule, error) {
	var sc SyncSchedule
	err := s.Pool.QueryRow(ctx, `
		SELECT id, name, cron_expr, target, mode, enabled, last_run_at, last_status, created_at
		FROM sync_schedules WHERE id = $1
	`, id).Scan(&sc.ID, &sc.Name, &sc.CronExpr, &sc.Target, &sc.Mode, &sc.Enabled, &sc.LastRunAt, &sc.LastStatus, &sc.CreatedAt)
	return sc, err
}

func (s *Store) CreateSchedule(ctx context.Context, name, cronExpr, target, mode string, enabled bool) (SyncSchedule, error) {
	var sc SyncSchedule
	err := s.Pool.QueryRow(ctx, `
		INSERT INTO sync_schedules (name, cron_expr, target, mode, enabled)
		VALUES ($1, $2, $3, $4, $5)
		RETURNING id, name, cron_expr, target, mode, enabled, last_run_at, last_status, created_at
	`, name, cronExpr, target, mode, enabled).Scan(
		&sc.ID, &sc.Name, &sc.CronExpr, &sc.Target, &sc.Mode, &sc.Enabled, &sc.LastRunAt, &sc.LastStatus, &sc.CreatedAt,
	)
	return sc, err
}

func (s *Store) UpdateSchedule(ctx context.Context, id int, name, cronExpr, target, mode string, enabled bool) (SyncSchedule, error) {
	var sc SyncSchedule
	err := s.Pool.QueryRow(ctx, `
		UPDATE sync_schedules
		SET name = $2, cron_expr = $3, target = $4, mode = $5, enabled = $6
		WHERE id = $1
		RETURNING id, name, cron_expr, target, mode, enabled, last_run_at, last_status, created_at
	`, id, name, cronExpr, target, mode, enabled).Scan(
		&sc.ID, &sc.Name, &sc.CronExpr, &sc.Target, &sc.Mode, &sc.Enabled, &sc.LastRunAt, &sc.LastStatus, &sc.CreatedAt,
	)
	return sc, err
}

func (s *Store) DeleteSchedule(ctx context.Context, id int) error {
	_, err := s.Pool.Exec(ctx, `DELETE FROM sync_schedules WHERE id = $1`, id)
	return err
}

func (s *Store) RecordScheduleRun(ctx context.Context, id int, status string) error {
	_, err := s.Pool.Exec(ctx, `UPDATE sync_schedules SET last_run_at = NOW(), last_status = $2 WHERE id = $1`, id, status)
	return err
}

// --- Sync Logs ---

func (s *Store) AddSyncLog(ctx context.Context, entry SyncLog) error {
	details := entry.Details
	if len(details) == 0 {
		details = json.RawMessage(`{}`)
	}
	_, err := s.Pool.Exec(ctx, `
		INSERT INTO sync_logs (action, trigger_type, actor, source_node, target_nodes, status, summary, details, duration_ms)
		VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
	`, entry.Action, entry.TriggerType, entry.Actor, entry.SourceNode, entry.TargetNodes, entry.Status, entry.Summary, details, entry.DurationMs)
	return err
}

func (s *Store) ListSyncLogs(ctx context.Context, limit int) ([]SyncLog, error) {
	if limit <= 0 || limit > 200 {
		limit = 50
	}
	rows, err := s.Pool.Query(ctx, `
		SELECT id, action, trigger_type, actor, source_node, target_nodes, status, summary, details, duration_ms, created_at
		FROM sync_logs
		ORDER BY created_at DESC, id DESC
		LIMIT $1
	`, limit)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := []SyncLog{}
	for rows.Next() {
		var l SyncLog
		if err := rows.Scan(&l.ID, &l.Action, &l.TriggerType, &l.Actor, &l.SourceNode, &l.TargetNodes, &l.Status, &l.Summary, &l.Details, &l.DurationMs, &l.CreatedAt); err != nil {
			return nil, err
		}
		out = append(out, l)
	}
	return out, rows.Err()
}

// IsNotFound reports whether an error is pgx.ErrNoRows.
func IsNotFound(err error) bool {
	return errors.Is(err, pgx.ErrNoRows)
}
