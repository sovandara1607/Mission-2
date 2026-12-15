"use client";

import React, { useEffect, useMemo, useRef, useState } from "react";
import { fileDownloadUrl, fileExtension, formatBytes, isImageExtension } from "@/lib/api";
import { MOTION, usePresence } from "@/lib/motion";
import { Department, FileRecord, FileVersion, Folder, SyncSchedule, User } from "@/lib/types";

const CRON_DESCRIPTIONS: Record<string, string> = {
  "* * * * *": "Runs every minute",
  "*/5 * * * *": "Runs every 5 minutes",
  "*/15 * * * *": "Runs every 15 minutes",
  "0 * * * *": "Runs once every hour",
  "0 2 * * *": "Runs daily at 02:00",
};

interface ModalFrameProps {
  open: boolean;
  icon: string;
  title: string;
  wide?: boolean;
  onClose: () => void;
  children: React.ReactNode;
}

function ModalFrame({ open, icon, title, wide, onClose, children }: ModalFrameProps) {
  const { mounted, state } = usePresence(open, MOTION.duration.modal);

  useEffect(() => {
    if (!open) return;
    function onKey(e: KeyboardEvent) {
      if (e.key === "Escape") onClose();
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onClose]);

  if (!mounted) return null;

  return (
    <div
      className="m3-scrim"
      data-state={state}
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className={`m3-dialog ${wide ? "wide" : ""}`} role="dialog" aria-modal="true">
        <div className="m3-dialog-head">
          <div className="dialog-title-group">
            <span className="material-symbols-rounded">{icon}</span>
            <h3>{title}</h3>
          </div>
          <button type="button" className="md-icon-btn" aria-label="Close" onClick={onClose}>
            <span className="material-symbols-rounded">close</span>
          </button>
        </div>
        {children}
      </div>
    </div>
  );
}

/* --- Upload Modal --- */
interface UploadModalProps {
  open: boolean;
  isAdmin: boolean;
  folders: Folder[];
  selectedFolder: string;
  initialQueue: File[];
  onClose: () => void;
  onPreviewLocal: (file: File) => void;
  onSubmit: (files: File[], folderPath: string) => void | Promise<void>;
}

export function UploadModal({
  open,
  isAdmin,
  folders,
  selectedFolder,
  initialQueue,
  onClose,
  onPreviewLocal,
  onSubmit,
}: UploadModalProps) {
  const writable = useMemo(
    () => (isAdmin ? folders : folders.filter((f) => f.can_write)),
    [isAdmin, folders]
  );

  const [queue, setQueue] = useState<File[]>([]);
  const [targetFolder, setTargetFolder] = useState("");
  const [error, setError] = useState("");
  const [dragOver, setDragOver] = useState(false);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const wasOpenRef = useRef(false);

  useEffect(() => {
    const justOpened = open && !wasOpenRef.current;
    wasOpenRef.current = open;
    if (!justOpened) return;
    setError("");
    setQueue(initialQueue);
    if (isAdmin) {
      setTargetFolder(selectedFolder);
    } else if (writable.some((f) => f.path === selectedFolder)) {
      setTargetFolder(selectedFolder);
    } else {
      setTargetFolder(writable[0]?.path || "");
    }
  }, [open, initialQueue, isAdmin, selectedFolder, writable]);

  const thumbUrls = useMemo(() => {
    if (!open) return [];
    return queue.map((f) => (isImageExtension(f.name, f.type) ? URL.createObjectURL(f) : ""));
  }, [open, queue]);

  useEffect(() => {
    return () => {
      thumbUrls.forEach((u) => {
        if (u) URL.revokeObjectURL(u);
      });
    };
  }, [thumbUrls]);

  const hasTarget = isAdmin || writable.length > 0;

  return (
    <ModalFrame open={open} icon="upload_file" title="Upload files" onClose={onClose}>
      <form
        className="stack-md"
        onSubmit={async (e) => {
          e.preventDefault();
          setError("");
          if (!queue.length) {
            setError("Select at least one file to upload.");
            return;
          }
          if (!isAdmin && !targetFolder) {
            setError("Select a target folder assigned to your account.");
            return;
          }
          try {
            await onSubmit(queue, targetFolder);
            onClose();
          } catch (err) {
            setError(err instanceof Error ? err.message : "Upload failed");
          }
        }}
      >
        <label className="md-field">
          <span>Folder</span>
          <select
            name="upload-folder"
            className="md-select"
            value={targetFolder}
            onChange={(e) => setTargetFolder(e.target.value)}
          >
            {isAdmin && <option value="">/ (root)</option>}
            {!isAdmin && !writable.length && <option value="">No writable folders</option>}
            {writable.map((f) => (
              <option key={f.id} value={f.path}>
                {f.path}
              </option>
            ))}
          </select>
        </label>

        <div
          className={`upload-picker-box ${dragOver ? "dragover" : ""}`}
          tabIndex={0}
          role="button"
          onClick={() => inputRef.current?.click()}
          onKeyDown={(e) => {
            if (e.key === "Enter" || e.key === " ") {
              e.preventDefault();
              inputRef.current?.click();
            }
          }}
          onDragOver={(e) => {
            e.preventDefault();
            e.stopPropagation();
            setDragOver(true);
          }}
          onDragLeave={(e) => {
            e.stopPropagation();
            setDragOver(false);
          }}
          onDrop={(e) => {
            e.preventDefault();
            e.stopPropagation();
            setDragOver(false);
            const dropped = Array.from(e.dataTransfer?.files || []);
            if (dropped.length) {
              setQueue((prev) => [...prev, ...dropped]);
            }
          }}
        >
          <span className="material-symbols-rounded">cloud_upload</span>
          <strong>Choose or drop files</strong>
        </div>

        <input
          ref={inputRef}
          type="file"
          name="upload-files"
          multiple
          hidden
          onClick={(e) => e.stopPropagation()}
          onChange={(e) => {
            const picked = Array.from(e.target.files || []);
            if (picked.length) {
              setQueue((prev) => [...prev, ...picked]);
            }
            e.target.value = "";
          }}
        />

        {queue.length > 0 && (
          <div className="upload-queue">
            {queue.map((f, idx) => {
              const ext = (fileExtension(f.name) || "FILE").slice(0, 6).toUpperCase();
              const thumb = thumbUrls[idx];
              return (
                <div key={`${f.name}-${idx}`} className="upload-queue-item">
                  <div className="upload-queue-meta">
                    {thumb ? (
                      <img className="upload-thumb" src={thumb} alt={f.name} />
                    ) : (
                      <span className="upload-ext-badge">{ext}</span>
                    )}
                    <span className="upload-queue-name">{f.name}</span>
                    <span className="muted tabular-num">{formatBytes(f.size)}</span>
                  </div>
                  <div className="upload-queue-actions">
                    <button
                      type="button"
                      className="md-icon-btn sm"
                      title="Preview before upload"
                      onClick={() => onPreviewLocal(f)}
                    >
                      <span className="material-symbols-rounded sm-icon">visibility</span>
                    </button>
                    <button
                      type="button"
                      className="md-icon-btn sm"
                      title="Remove"
                      onClick={() => setQueue((prev) => prev.filter((_, i) => i !== idx))}
                    >
                      <span className="material-symbols-rounded sm-icon">close</span>
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}

        {(!hasTarget || error) && (
          <div className="md-banner error motion-shake">
            {error || "No writable folder assigned. Ask an admin for write permission."}
          </div>
        )}

        <div className="m3-dialog-actions">
          <button type="button" className="md-btn md-btn-text" onClick={onClose}>
            Cancel
          </button>
          <button
            type="submit"
            className="md-btn md-btn-filled"
            disabled={!hasTarget}
          >
            Upload
          </button>
        </div>
      </form>
    </ModalFrame>
  );
}

/* --- New Folder Modal --- */
interface FolderModalProps {
  open: boolean;
  folders: Folder[];
  departments: Department[];
  selectedFolder: string;
  onClose: () => void;
  onSubmit: (payload: {
    name?: string;
    path?: string;
    parent_path?: string;
    department_id: number | null;
  }) => Promise<void>;
}

export function FolderModal({
  open,
  folders,
  departments,
  selectedFolder,
  onClose,
  onSubmit,
}: FolderModalProps) {
  const [parentPath, setParentPath] = useState("");
  const [nameOrPath, setNameOrPath] = useState("");
  const [deptId, setDeptId] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!open) return;
    setError("");
    setBusy(false);
    setParentPath(selectedFolder);
    setNameOrPath("");
    setDeptId(departments[0] ? String(departments[0].id) : "");
  }, [open, selectedFolder, departments]);

  const previewPath = useMemo(() => {
    const clean = nameOrPath.trim();
    if (!clean) return parentPath ? `/${parentPath}/...` : "/";
    const full = parentPath && !clean.includes("/") ? `${parentPath}/${clean}` : clean;
    return `/${full}`;
  }, [parentPath, nameOrPath]);

  return (
    <ModalFrame open={open} icon="create_new_folder" title="New folder" onClose={onClose}>
      <form
        className="stack-md"
        onSubmit={async (e) => {
          e.preventDefault();
          setError("");
          const clean = nameOrPath.trim();
          if (!clean) {
            setError("Folder name is required.");
            return;
          }
          setBusy(true);
          try {
            const payload = clean.includes("/")
              ? { path: clean, department_id: deptId ? Number(deptId) : null }
              : {
                  name: clean,
                  parent_path: parentPath,
                  department_id: deptId ? Number(deptId) : null,
                };
            await onSubmit(payload);
            onClose();
          } catch (err) {
            setError(err instanceof Error ? err.message : "Failed to create folder");
          } finally {
            setBusy(false);
          }
        }}
      >
        <label className="md-field">
          <span>Parent</span>
          <select
            name="folder-parent"
            className="md-select"
            value={parentPath}
            onChange={(e) => setParentPath(e.target.value)}
          >
            <option value="">/ (root)</option>
            {folders.map((f) => (
              <option key={f.id} value={f.path}>
                {f.path}
              </option>
            ))}
          </select>
        </label>

        <label className="md-field">
          <span>Name</span>
          <div className="md-input-wrap">
            <span className="material-symbols-rounded field-icon">folder</span>
            <input
              type="text"
              name="folder-name"
              placeholder="Private folder"
              autoFocus
              value={nameOrPath}
              onChange={(e) => setNameOrPath(e.target.value)}
              required
            />
          </div>
        </label>

        <div className="path-preview-box">
          <span className="body-small muted">Path:</span>
          <code>{previewPath}</code>
        </div>

        <label className="md-field">
          <span>Department</span>
          <select name="folder-department" className="md-select" value={deptId} onChange={(e) => setDeptId(e.target.value)}>
            {departments.map((d) => (
              <option key={d.id} value={d.id}>
                {d.name}
              </option>
            ))}
          </select>
        </label>

        {error && <div className="md-banner error motion-shake">{error}</div>}

        <div className="m3-dialog-actions">
          <button type="button" className="md-btn md-btn-text" onClick={onClose}>
            Cancel
          </button>
          <button type="submit" className="md-btn md-btn-filled" disabled={busy}>
            {busy ? "Creating..." : "Create"}
          </button>
        </div>
      </form>
    </ModalFrame>
  );
}

/* --- New / Edit Text File Modal --- */
interface TextFileModalProps {
  open: boolean;
  apiBase: string;
  token: string;
  isAdmin: boolean;
  folders: Folder[];
  selectedFolder: string;
  editFile: FileRecord | null;
  onClose: () => void;
  onSubmit: (payload: { folder: string; name: string; content: string }) => Promise<void>;
}

export function TextFileModal({
  open,
  apiBase,
  token,
  isAdmin,
  folders,
  selectedFolder,
  editFile,
  onClose,
  onSubmit,
}: TextFileModalProps) {
  const writable = useMemo(
    () => (isAdmin ? folders : folders.filter((f) => f.can_write)),
    [isAdmin, folders]
  );

  const [folder, setFolder] = useState("");
  const [name, setName] = useState("");
  const [content, setContent] = useState("");
  const [loadingContent, setLoadingContent] = useState(false);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!open) return;
    setError("");
    setBusy(false);

    if (editFile) {
      setFolder(editFile.folder_path || "");
      setName(editFile.name);
      setContent("Loading...");
      setLoadingContent(true);
      fetch(`${apiBase}/api/files/${editFile.id}/download?node=main&token=${encodeURIComponent(token)}`)
        .then(async (r) => {
          if (!r.ok) throw new Error(`HTTP ${r.status}`);
          return r.text();
        })
        .then((txt) => setContent(txt))
        .catch((err) => {
          setContent("");
          setError(`Could not load content: ${err instanceof Error ? err.message : "error"}`);
        })
        .finally(() => setLoadingContent(false));
      return;
    }

    setLoadingContent(false);
    setName("");
    setContent("");
    if (isAdmin) {
      setFolder(selectedFolder);
    } else if (writable.some((f) => f.path === selectedFolder)) {
      setFolder(selectedFolder);
    } else {
      setFolder(writable[0]?.path || "");
    }
  }, [open, editFile, apiBase, token, isAdmin, selectedFolder, writable]);

  const hasTarget = isAdmin || writable.length > 0;

  return (
    <ModalFrame
      open={open}
      icon="note_add"
      title={editFile ? `Edit - ${editFile.name}` : "New file"}
      onClose={onClose}
    >
      <form
        className="stack-md"
        onSubmit={async (e) => {
          e.preventDefault();
          setError("");
          if (!isAdmin && !folder) {
            setError("Select a folder assigned to your account.");
            return;
          }
          if (!name.trim()) {
            setError("File name is required.");
            return;
          }
          setBusy(true);
          try {
            await onSubmit({ folder, name: name.trim(), content });
            onClose();
          } catch (err) {
            setError(err instanceof Error ? err.message : "Failed to save file");
          } finally {
            setBusy(false);
          }
        }}
      >
        <label className="md-field">
          <span>Folder</span>
          <select name="textfile-folder" className="md-select" value={folder} onChange={(e) => setFolder(e.target.value)}>
            {isAdmin && <option value="">/ (root)</option>}
            {!isAdmin && !writable.length && <option value="">No writable folders</option>}
            {writable.map((f) => (
              <option key={f.id} value={f.path}>
                {f.path}
              </option>
            ))}
          </select>
        </label>

        <label className="md-field">
          <span>File name</span>
          <div className="md-input-wrap">
            <span className="material-symbols-rounded field-icon">description</span>
            <input
              type="text"
              name="textfile-name"
              placeholder="notes.txt"
              autoFocus={!editFile}
              value={name}
              onChange={(e) => setName(e.target.value)}
              required
            />
          </div>
        </label>

        <label className="md-field">
          <span>Content</span>
          <textarea
            name="textfile-content"
            className="md-textarea"
            rows={6}
            placeholder="File text..."
            value={content}
            onChange={(e) => setContent(e.target.value)}
          />
        </label>

        {(!hasTarget || error) && (
          <div className="md-banner error motion-shake">
            {error || "No writable folder assigned. Ask an admin for write permission."}
          </div>
        )}

        <div className="m3-dialog-actions">
          <button type="button" className="md-btn md-btn-text" onClick={onClose}>
            Cancel
          </button>
          <button
            type="submit"
            className="md-btn md-btn-filled"
            disabled={!hasTarget || loadingContent || busy}
          >
            {busy ? "Saving..." : editFile ? "Save New Version" : "Save"}
          </button>
        </div>
      </form>
    </ModalFrame>
  );
}

/* --- Schedule Modal (Create & Edit) --- */
interface ScheduleModalProps {
  open: boolean;
  existing: SyncSchedule | null;
  onClose: () => void;
  onSubmit: (
    id: number | null,
    payload: { name: string; cron_expr: string; target: string; mode: string }
  ) => Promise<void>;
}

export function ScheduleModal({ open, existing, onClose, onSubmit }: ScheduleModalProps) {
  const [name, setName] = useState("");
  const [cronExpr, setCronExpr] = useState("*/5 * * * *");
  const [target, setTarget] = useState("standby");
  const [mode, setMode] = useState("mirror");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!open) return;
    setError("");
    setBusy(false);
    if (existing) {
      setName(existing.name);
      setCronExpr(existing.cron_expr);
      setTarget(existing.target);
      setMode(existing.mode);
    } else {
      setName("");
      setCronExpr("*/5 * * * *");
      setTarget("standby");
      setMode("mirror");
    }
  }, [open, existing]);

  return (
    <ModalFrame
      open={open}
      icon="add_alarm"
      title={existing ? "Edit schedule" : "New schedule"}
      onClose={onClose}
    >
      <form
        className="stack-md"
        onSubmit={async (e) => {
          e.preventDefault();
          setError("");
          setBusy(true);
          try {
            await onSubmit(existing ? existing.id : null, {
              name: name.trim(),
              cron_expr: cronExpr.trim(),
              target,
              mode,
            });
            onClose();
          } catch (err) {
            setError(err instanceof Error ? err.message : "Failed to save schedule");
          } finally {
            setBusy(false);
          }
        }}
      >
        <label className="md-field">
          <span>Name</span>
          <div className="md-input-wrap">
            <span className="material-symbols-rounded field-icon">label</span>
            <input
              type="text"
              name="schedule-name"
              placeholder="Standby mirror"
              autoFocus
              value={name}
              onChange={(e) => setName(e.target.value)}
              required
            />
          </div>
        </label>

        <div className="md-field">
          <span>Presets</span>
          <div className="preset-chips">
            {[
              { label: "1m", expr: "* * * * *" },
              { label: "5m", expr: "*/5 * * * *" },
              { label: "15m", expr: "*/15 * * * *" },
              { label: "1h", expr: "0 * * * *" },
              { label: "2 AM", expr: "0 2 * * *" },
            ].map((p) => (
              <button
                key={p.expr}
                type="button"
                className={`preset-chip ${cronExpr.trim() === p.expr ? "active" : ""}`}
                onClick={() => setCronExpr(p.expr)}
              >
                {p.label}
              </button>
            ))}
          </div>
        </div>

        <label className="md-field">
          <span>Cron</span>
          <div className="md-input-wrap">
            <span className="material-symbols-rounded field-icon">schedule</span>
            <input
              type="text"
              name="schedule-cron"
              value={cronExpr}
              onChange={(e) => setCronExpr(e.target.value)}
              required
            />
          </div>
          <span className="body-small muted">
            {CRON_DESCRIPTIONS[cronExpr.trim()] || "5-field cron (min hour day month weekday)"}
          </span>
        </label>

        <label className="md-field">
          <span>Target</span>
          <select name="schedule-target" className="md-select" value={target} onChange={(e) => setTarget(e.target.value)}>
            <option value="standby">#3 Standby</option>
            <option value="archived">#4 Archived</option>
            <option value="all">Both #3 &amp; #4</option>
          </select>
        </label>

        <label className="md-field">
          <span>Mode</span>
          <select name="schedule-mode" className="md-select" value={mode} onChange={(e) => setMode(e.target.value)}>
            <option value="mirror">mirror</option>
            <option value="archive_only">archive_only</option>
            <option value="full_sync">full_sync</option>
          </select>
        </label>

        {error && <div className="md-banner error motion-shake">{error}</div>}

        <div className="m3-dialog-actions">
          <button type="button" className="md-btn md-btn-text" onClick={onClose}>
            Cancel
          </button>
          <button type="submit" className="md-btn md-btn-filled" disabled={busy}>
            {busy ? "Saving..." : "Save"}
          </button>
        </div>
      </form>
    </ModalFrame>
  );
}

/* --- Grant Permission Modal --- */
interface PermModalProps {
  open: boolean;
  departments: Department[];
  users: User[];
  onClose: () => void;
  onSubmit: (payload: {
    department_id: number | null;
    user_id: number | null;
    can_read: boolean;
    can_write: boolean;
    can_delete: boolean;
  }) => Promise<void>;
}

export function PermModal({ open, departments, users, onClose, onSubmit }: PermModalProps) {
  const [principalType, setPrincipalType] = useState<"dept" | "user">("dept");
  const [deptId, setDeptId] = useState("");
  const [userId, setUserId] = useState("");
  const [canRead, setCanRead] = useState(true);
  const [canWrite, setCanWrite] = useState(true);
  const [canDelete, setCanDelete] = useState(true);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!open) return;
    setError("");
    setBusy(false);
    setPrincipalType("dept");
    setDeptId(departments[0] ? String(departments[0].id) : "");
    setUserId(users[0] ? String(users[0].id) : "");
    setCanRead(true);
    setCanWrite(true);
    setCanDelete(true);
  }, [open, departments, users]);

  return (
    <ModalFrame open={open} icon="key" title="Grant access" onClose={onClose}>
      <form
        className="stack-md"
        onSubmit={async (e) => {
          e.preventDefault();
          setError("");
          const body = {
            department_id: principalType === "dept" && deptId ? Number(deptId) : null,
            user_id: principalType === "user" && userId ? Number(userId) : null,
            can_read: canRead,
            can_write: canWrite,
            can_delete: canDelete,
          };
          if (!body.department_id && !body.user_id) {
            setError("Choose a department or user.");
            return;
          }
          setBusy(true);
          try {
            await onSubmit(body);
            onClose();
          } catch (err) {
            setError(err instanceof Error ? err.message : "Failed to save permission");
          } finally {
            setBusy(false);
          }
        }}
      >
        <div className="md-field">
          <span>Grant to</span>
          <div className="perm-type-toggle" role="group" aria-label="Principal type">
            <button
              type="button"
              className={`perm-type-btn ${principalType === "dept" ? "active" : ""}`}
              onClick={() => setPrincipalType("dept")}
            >
              Department
            </button>
            <button
              type="button"
              className={`perm-type-btn ${principalType === "user" ? "active" : ""}`}
              onClick={() => setPrincipalType("user")}
            >
              User
            </button>
          </div>
        </div>

        {principalType === "dept" ? (
          <label className="md-field">
            <span>Department</span>
            <select name="perm-department" className="md-select" value={deptId} onChange={(e) => setDeptId(e.target.value)}>
              {departments.map((d) => (
                <option key={d.id} value={d.id}>
                  {d.name}
                </option>
              ))}
            </select>
          </label>
        ) : (
          <label className="md-field">
            <span>User</span>
            <select name="perm-user" className="md-select" value={userId} onChange={(e) => setUserId(e.target.value)}>
              {users.map((u) => (
                <option key={u.id} value={u.id}>
                  {u.username} ({u.full_name})
                </option>
              ))}
            </select>
          </label>
        )}

        <div className="perm-checks">
          <label className="md-check-pill">
            <input type="checkbox" name="perm-read" checked={canRead} onChange={(e) => setCanRead(e.target.checked)} />{" "}
            <span>Read</span>
          </label>
          <label className="md-check-pill">
            <input
              type="checkbox"
              name="perm-write"
              checked={canWrite}
              onChange={(e) => setCanWrite(e.target.checked)}
            />{" "}
            <span>Write</span>
          </label>
          <label className="md-check-pill">
            <input
              type="checkbox"
              name="perm-delete"
              checked={canDelete}
              onChange={(e) => setCanDelete(e.target.checked)}
            />{" "}
            <span>Delete</span>
          </label>
        </div>

        {error && <div className="md-banner error motion-shake">{error}</div>}

        <div className="m3-dialog-actions">
          <button type="button" className="md-btn md-btn-text" onClick={onClose}>
            Cancel
          </button>
          <button type="submit" className="md-btn md-btn-filled" disabled={busy}>
            {busy ? "Saving..." : "Save"}
          </button>
        </div>
      </form>
    </ModalFrame>
  );
}

/* --- Create User Modal --- */
interface UserModalProps {
  open: boolean;
  departments: Department[];
  onClose: () => void;
  onSubmit: (payload: {
    username: string;
    full_name: string;
    password: string;
    role: string;
    department_id: number | null;
  }) => Promise<void>;
}

export function UserModal({ open, departments, onClose, onSubmit }: UserModalProps) {
  const [username, setUsername] = useState("");
  const [fullName, setFullName] = useState("");
  const [password, setPassword] = useState("");
  const [role, setRole] = useState("user");
  const [deptId, setDeptId] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!open) return;
    setError("");
    setBusy(false);
    setUsername("");
    setFullName("");
    setPassword("");
    setRole("user");
    setDeptId(departments[0] ? String(departments[0].id) : "");
  }, [open, departments]);

  return (
    <ModalFrame open={open} icon="person_add" title="New user" onClose={onClose}>
      <form
        className="stack-md"
        onSubmit={async (e) => {
          e.preventDefault();
          setError("");
          setBusy(true);
          try {
            await onSubmit({
              username: username.trim(),
              full_name: fullName.trim(),
              password,
              role,
              department_id: deptId ? Number(deptId) : null,
            });
            onClose();
          } catch (err) {
            setError(err instanceof Error ? err.message : "Failed to create user");
          } finally {
            setBusy(false);
          }
        }}
      >
        <label className="md-field">
          <span>Username</span>
          <div className="md-input-wrap">
            <input
              type="text"
              name="user-username"
              placeholder="charlie"
              autoFocus
              value={username}
              onChange={(e) => setUsername(e.target.value)}
              required
            />
          </div>
        </label>
        <label className="md-field">
          <span>Full name</span>
          <div className="md-input-wrap">
            <input
              type="text"
              name="user-fullname"
              placeholder="Charlie"
              value={fullName}
              onChange={(e) => setFullName(e.target.value)}
              required
            />
          </div>
        </label>
        <label className="md-field">
          <span>Password</span>
          <div className="md-input-wrap">
            <input
              type="password"
              name="user-password"
              placeholder="Password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              required
            />
          </div>
        </label>
        <label className="md-field">
          <span>Role</span>
          <select name="user-role" className="md-select" value={role} onChange={(e) => setRole(e.target.value)}>
            <option value="user">User</option>
            <option value="admin">Admin</option>
          </select>
        </label>
        <label className="md-field">
          <span>Department</span>
          <select name="user-department" className="md-select" value={deptId} onChange={(e) => setDeptId(e.target.value)}>
            <option value="">No Department</option>
            {departments.map((d) => (
              <option key={d.id} value={d.id}>
                {d.name}
              </option>
            ))}
          </select>
        </label>

        {error && <div className="md-banner error motion-shake">{error}</div>}

        <div className="m3-dialog-actions">
          <button type="button" className="md-btn md-btn-text" onClick={onClose}>
            Cancel
          </button>
          <button type="submit" className="md-btn md-btn-filled" disabled={busy}>
            {busy ? "Creating..." : "Create"}
          </button>
        </div>
      </form>
    </ModalFrame>
  );
}

/* --- Create Department Modal --- */
interface DeptModalProps {
  open: boolean;
  onClose: () => void;
  onSubmit: (payload: { name: string; description: string }) => Promise<void>;
}

export function DeptModal({ open, onClose, onSubmit }: DeptModalProps) {
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!open) return;
    setError("");
    setBusy(false);
    setName("");
    setDescription("");
  }, [open]);

  return (
    <ModalFrame open={open} icon="domain_add" title="New department" onClose={onClose}>
      <form
        className="stack-md"
        onSubmit={async (e) => {
          e.preventDefault();
          setError("");
          setBusy(true);
          try {
            await onSubmit({ name: name.trim(), description: description.trim() });
            onClose();
          } catch (err) {
            setError(err instanceof Error ? err.message : "Failed to create department");
          } finally {
            setBusy(false);
          }
        }}
      >
        <label className="md-field">
          <span>Name</span>
          <div className="md-input-wrap">
            <input
              type="text"
              name="dept-name"
              placeholder="Security"
              autoFocus
              value={name}
              onChange={(e) => setName(e.target.value)}
              required
            />
          </div>
        </label>
        <label className="md-field">
          <span>Description</span>
          <div className="md-input-wrap">
            <input
              type="text"
              name="dept-description"
              placeholder="Optional"
              value={description}
              onChange={(e) => setDescription(e.target.value)}
            />
          </div>
        </label>

        {error && <div className="md-banner error motion-shake">{error}</div>}

        <div className="m3-dialog-actions">
          <button type="button" className="md-btn md-btn-text" onClick={onClose}>
            Cancel
          </button>
          <button type="submit" className="md-btn md-btn-filled" disabled={busy}>
            {busy ? "Creating..." : "Create"}
          </button>
        </div>
      </form>
    </ModalFrame>
  );
}

/* --- Versions Modal --- */
interface VersionsModalProps {
  open: boolean;
  apiBase: string;
  token: string;
  file: FileRecord | null;
  versions: FileVersion[];
  canRestore: boolean;
  onClose: () => void;
  onRestore: (file: FileRecord, versionNumber: number) => Promise<void>;
}

export function VersionsModal({
  open,
  apiBase,
  token,
  file,
  versions,
  canRestore,
  onClose,
  onRestore,
}: VersionsModalProps) {
  return (
    <ModalFrame
      open={open && Boolean(file)}
      wide
      icon="history"
      title={file ? `Versions - ${file.path}` : "Versions"}
      onClose={onClose}
    >
      <div className="drive-table-wrap">
        <table className="drive-table">
          <thead>
            <tr>
              <th>Ver</th>
              <th>Action</th>
              <th>Size</th>
              <th>SHA-256</th>
              <th>Time</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {versions.length === 0 ? (
              <tr>
                <td colSpan={6} className="muted">
                  No version records.
                </td>
              </tr>
            ) : (
              versions.map((v) => (
                <tr key={v.id}>
                  <td className="tabular-num">v{v.version_number}</td>
                  <td>{v.action}</td>
                  <td className="tabular-num">{formatBytes(v.size)}</td>
                  <td className="tabular-num">{v.sha256.slice(0, 14)}...</td>
                  <td>{new Date(v.created_at).toLocaleString()}</td>
                  <td>
                    <div className="toolbar-actions">
                      {file && (
                        <a
                          className="md-btn md-btn-sm md-btn-outlined"
                          href={fileDownloadUrl(apiBase, file.id, "archived", token, false, v.version_number)}
                          target="_blank"
                          rel="noreferrer"
                        >
                          Download
                        </a>
                      )}
                      {file && canRestore && (
                        <button
                          type="button"
                          className="md-btn md-btn-sm md-btn-filled"
                          onClick={async () => {
                            await onRestore(file, v.version_number);
                            onClose();
                          }}
                        >
                          Restore
                        </button>
                      )}
                    </div>
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
    </ModalFrame>
  );
}

/* --- Confirm Modal --- */
export interface ConfirmState {
  title: string;
  message: string;
  confirmLabel: string;
  danger?: boolean;
  onConfirm: () => Promise<void>;
}

interface ConfirmModalProps {
  confirm: ConfirmState | null;
  onClose: () => void;
  onError: (msg: string) => void;
}

export function ConfirmModal({ confirm, onClose, onError }: ConfirmModalProps) {
  const [busy, setBusy] = useState(false);
  const lastConfirmRef = useRef<ConfirmState | null>(null);
  if (confirm) {
    lastConfirmRef.current = confirm;
  }
  const activeConfirm = confirm ?? lastConfirmRef.current;

  return (
    <ModalFrame
      open={Boolean(confirm)}
      icon={activeConfirm?.danger ? "delete_forever" : "warning"}
      title={activeConfirm?.title || "Confirm"}
      onClose={onClose}
    >
      <p className="confirm-msg">{activeConfirm?.message}</p>
      <div className="m3-dialog-actions">
        <button type="button" className="md-btn md-btn-text" onClick={onClose}>
          Cancel
        </button>
        <button
          type="button"
          className={`md-btn ${activeConfirm?.danger ? "md-btn-danger-tonal" : "md-btn-filled"}`}
          disabled={busy}
          onClick={async () => {
            if (!confirm) return;
            setBusy(true);
            try {
              await confirm.onConfirm();
              onClose();
            } catch (err) {
              onError(err instanceof Error ? err.message : "Action failed");
            } finally {
              setBusy(false);
            }
          }}
        >
          {busy ? "Working..." : activeConfirm?.confirmLabel || "Confirm"}
        </button>
      </div>
    </ModalFrame>
  );
}
