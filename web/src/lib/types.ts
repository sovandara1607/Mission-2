export interface User {
  id: number;
  username: string;
  full_name: string;
  role: "admin" | "user";
  department_id?: number | null;
  department_name?: string;
  created_at: string;
}

export interface Department {
  id: number;
  name: string;
  description: string;
  created_at: string;
}

export interface Folder {
  id: number;
  path: string;
  name: string;
  parent_path: string;
  department_id?: number | null;
  department_name?: string;
  created_by?: number | null;
  main_url: string;
  standby_url: string;
  archive_url: string;
  file_count: number;
  can_read: boolean;
  can_write: boolean;
  can_delete: boolean;
  created_at: string;
}

export interface FolderPermission {
  id: number;
  folder_id: number;
  department_id?: number | null;
  department_name?: string;
  user_id?: number | null;
  username?: string;
  can_read: boolean;
  can_write: boolean;
  can_delete: boolean;
  created_at: string;
}

export interface FileRecord {
  id: number;
  folder_id?: number | null;
  path: string;
  name: string;
  folder_path: string;
  size: number;
  sha256: string;
  content_type: string;
  current_version: number;
  main_url: string;
  standby_url: string;
  archive_url: string;
  on_main: boolean;
  on_standby: boolean;
  on_archived: boolean;
  deleted_from_main: boolean;
  created_by?: number | null;
  created_by_name?: string;
  created_at: string;
  updated_at: string;
}

export interface FileVersion {
  id: number;
  file_id: number;
  file_path: string;
  version_number: number;
  archive_path: string;
  archive_url: string;
  sha256: string;
  size: number;
  action: string;
  created_by?: number | null;
  created_by_name?: string;
  created_at: string;
}

export interface SyncSchedule {
  id: number;
  name: string;
  cron_expr: string;
  target: "standby" | "archived" | "all";
  mode: "mirror" | "archive_only" | "full_sync";
  enabled: boolean;
  last_run_at?: string | null;
  last_status: string;
  next_run_at?: string | null;
  created_at: string;
}

export interface SyncLog {
  id: number;
  action: string;
  trigger_type: string;
  actor: string;
  source_node: string;
  target_nodes: string;
  status: string;
  summary: string;
  duration_ms: number;
  created_at: string;
}

export interface StorageNodeHealth {
  node_id?: string;
  id?: string;
  name?: string;
  role: string;
  status: string;
  public_url?: string;
  folder_count?: number;
  file_count?: number;
  version_count?: number;
}

export interface ClusterHealth {
  service: string;
  server_number: number;
  status: string;
  database?: { server_number: number; status: string };
  database_status?: string;
  storage_nodes?: Record<string, StorageNodeHealth> | StorageNodeHealth[];
}

export interface TreeFileEntry {
  path: string;
  name: string;
  folder: string;
  size: number;
  sha256: string;
  mod_time: string;
  url: string;
}

export interface TreeVersionEntry {
  original_path: string;
  version_name: string;
  version_path: string;
  version_number: number;
  size: number;
  sha256: string;
  mod_time: string;
  url: string;
}

export interface NodeTree {
  node_id: string;
  name: string;
  role: string;
  public_url: string;
  folders: string[];
  files: TreeFileEntry[];
  versions?: TreeVersionEntry[];
}

export interface DriftItem {
  node_id: string;
  kind: string;
  path: string;
  detail?: string;
  description?: string;
}

export interface CompareResult {
  all_identical: boolean;
  drifts: DriftItem[];
  main: NodeTree;
  standby: NodeTree;
  archived: NodeTree;
}

export interface SyncReport {
  sync?: {
    target: string;
    mode: string;
    folders_created: number;
    files_copied: number;
    files_pruned: number;
    all_identical: boolean;
  };
  comparison?: CompareResult;
}

export type TabKey = "recents" | "shared" | "files" | "archive" | "storage" | "cluster" | "cron";
export type NodeRole = "main" | "standby" | "archived";
export type DriveSortKey = "name" | "updated_at" | "size" | "type";
export type SortDir = "asc" | "desc";
export type StorageCategory = "documents" | "images" | "videos" | "audio" | "other";

export interface UploadTask {
  id: string;
  file: File;
  folderPath: string;
  progress: number;
  status: "queued" | "uploading" | "done" | "error";
  error?: string;
}
