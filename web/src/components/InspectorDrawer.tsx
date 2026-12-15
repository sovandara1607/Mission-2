"use client";

import React, { useEffect, useRef, useState } from "react";
import {
  describeSyncStatus,
  fileDownloadUrl,
  fileTypeVisual,
  formatBytes,
  formatShortDate,
  isEditableTextFile,
  preferredNodeForFile,
} from "@/lib/api";
import { MOTION, usePresence } from "@/lib/motion";
import { FileRecord, FileVersion } from "@/lib/types";
import { AppleIcon } from "./AppleIcons";

interface InspectorDrawerProps {
  open: boolean;
  isAdmin: boolean;
  canWrite: boolean;
  canDelete: boolean;
  apiBase: string;
  token: string;
  file: FileRecord | null;
  versions: FileVersion[];
  onClose: () => void;
  onPreview: (file: FileRecord) => void;
  onEdit: (file: FileRecord) => void;
  onDelete: (file: FileRecord) => void;
  onRestore: (file: FileRecord, versionNumber?: number) => void;
}

export function InspectorDrawer({
  open,
  isAdmin,
  canWrite,
  canDelete,
  apiBase,
  token,
  file,
  versions,
  onClose,
  onPreview,
  onEdit,
  onDelete,
  onRestore,
}: InspectorDrawerProps) {
  const { mounted, state } = usePresence(open, MOTION.duration.modal);
  const [copiedSha, setCopiedSha] = useState(false);
  const copyTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    setCopiedSha(false);
    if (copyTimerRef.current) {
      clearTimeout(copyTimerRef.current);
      copyTimerRef.current = null;
    }
  }, [file?.id]);

  useEffect(() => {
    return () => {
      if (copyTimerRef.current) clearTimeout(copyTimerRef.current);
    };
  }, []);

  if (!mounted) return null;

  function handleCopySha() {
    if (!file?.sha256 || !navigator.clipboard) return;
    void navigator.clipboard.writeText(file.sha256);
    setCopiedSha(true);
    if (copyTimerRef.current) clearTimeout(copyTimerRef.current);
    copyTimerRef.current = setTimeout(() => setCopiedSha(false), 1600);
  }

  const visual = file ? fileTypeVisual(file.name, file.content_type) : null;
  const syncStatus = file ? describeSyncStatus(file) : null;
  const dlNode = file ? preferredNodeForFile(file) : "main";
  const dlVersion =
    file && dlNode === "archived" && !file.on_archived && file.current_version > 0
      ? file.current_version
      : undefined;

  return (
    <aside className="drive-inspector" data-state={state} aria-label="Details">
      <div className="inspector-head">
        <div className="inspector-title">
          <AppleIcon name="info" size={17} />
          <span>{file ? file.name : "Details"}</span>
        </div>
        <button type="button" className="md-icon-btn sm" aria-label="Close" onClick={onClose}>
          <AppleIcon name="close" size={16} />
        </button>
      </div>

      <div className="inspector-body">
        {!file ? (
          <div className="inspector-empty">
            <AppleIcon name="info" size={32} className="muted" />
            <p>Select a file to inspect metadata, permissions, and archive versions.</p>
          </div>
        ) : (
          <>
            <div className="inspector-preview-box">
              <span className={`material-symbols-rounded file-type-icon tone-${visual?.tone || "default"}`}>
                {visual?.icon || "description"}
              </span>
              <strong>{file.name}</strong>
              <span className="muted">{file.path}</span>
            </div>

            <div className="inspector-kv">
              <div className="kv-row">
                <span className="kv-label">Kind</span>
                <span>{visual?.kindLabel || "File"}</span>
              </div>
              <div className="kv-row">
                <span className="kv-label">Location</span>
                <span>{file.folder_path || "My Drive"}</span>
              </div>
              <div className="kv-row">
                <span className="kv-label">Size</span>
                <span className="tabular-num">{formatBytes(file.size)}</span>
              </div>
              <div className="kv-row">
                <span className="kv-label">Created</span>
                <span className="tabular-num">{formatShortDate(file.created_at) || "-"}</span>
              </div>
              <div className="kv-row">
                <span className="kv-label">Modified</span>
                <span className="tabular-num">
                  {formatShortDate(file.updated_at || file.created_at) || "-"}
                </span>
              </div>
              <div className="kv-row">
                <span className="kv-label">Owner</span>
                <span>{file.created_by_name || "System"}</span>
              </div>
              <div className="kv-row">
                <span className="kv-label">Version</span>
                <span className="tabular-num">
                  {file.current_version > 0 ? `v${file.current_version}` : "Pending"}
                </span>
              </div>
              <div className="kv-row">
                <span className="kv-label">SHA-256</span>
                <span className="kv-value-wrap">
                  <span className="tabular-num">{(file.sha256 || "").slice(0, 14)}...</span>
                  {file.sha256 && (
                    <button
                      type="button"
                      className={`kv-copy-btn ${copiedSha ? "copied" : ""}`}
                      title={copiedSha ? "Copied!" : "Copy full SHA-256"}
                      aria-label={copiedSha ? "Copied SHA-256" : "Copy full SHA-256"}
                      onClick={handleCopySha}
                    >
                      <AppleIcon name={copiedSha ? "check" : "copy"} size={13} strokeWidth={1.8} />
                    </button>
                  )}
                </span>
              </div>
              <div className="kv-row">
                <span className="kv-label">{isAdmin ? "Sync Status" : "Status"}</span>
                {isAdmin ? (
                  <span
                    className={`m3-status-chip ${
                      syncStatus?.kind === "synced"
                        ? "ok"
                        : syncStatus?.kind === "pending" || syncStatus?.kind === "partial"
                        ? "warn"
                        : ""
                    }`}
                  >
                    {syncStatus?.label}
                  </span>
                ) : (
                  <span className="m3-status-chip ok">
                    {file.deleted_from_main ? "Archived" : "Synced"}
                  </span>
                )}
              </div>
            </div>

            {isAdmin && (
              <div className="presence-row">
                <span className={`node-badge ${file.on_main ? "present-main" : "absent"}`}>
                  #2 Main
                </span>
                <span className={`node-badge ${file.on_standby ? "present-standby" : "absent"}`}>
                  #3 Standby
                </span>
                <span
                  className={`node-badge ${
                    file.on_archived || file.current_version > 0 ? "present-archived" : "absent"
                  }`}
                >
                  #4 Archived
                </span>
              </div>
            )}

            <div className="toolbar-actions">
              <button
                type="button"
                className="md-btn md-btn-sm md-btn-tonal"
                onClick={() => onPreview(file)}
              >
                <AppleIcon name="eye" size={15} />
                <span>Preview</span>
              </button>
              <a
                className="md-btn md-btn-sm md-btn-outlined"
                href={fileDownloadUrl(apiBase, file.id, dlNode, token, false, dlVersion)}
                target="_blank"
                rel="noreferrer"
              >
                <AppleIcon name="download" size={15} />
                <span>Download</span>
              </a>
              {canWrite && file.on_main && isEditableTextFile(file.name, file.content_type) && (
                <button
                  type="button"
                  className="md-btn md-btn-sm md-btn-outlined"
                  onClick={() => onEdit(file)}
                >
                  <AppleIcon name="pencil" size={15} />
                  <span>Edit</span>
                </button>
              )}
              {file.on_main
                ? canDelete && (
                    <button
                      type="button"
                      className="md-btn md-btn-sm md-btn-danger-tonal"
                      onClick={() => onDelete(file)}
                    >
                      <AppleIcon name="trash" size={15} />
                      <span>Delete</span>
                    </button>
                  )
                : canWrite && (
                    <button
                      type="button"
                      className="md-btn md-btn-sm md-btn-filled"
                      onClick={() => onRestore(file)}
                    >
                      <AppleIcon name="restore" size={15} />
                      <span>Restore</span>
                    </button>
                  )}
            </div>

            <div className="inspector-versions">
              <div className="label-medium muted">Archive Versions</div>
              {versions.length === 0 ? (
                <div className="body-small muted">No version history.</div>
              ) : (
                versions.map((v) => (
                  <div key={v.id} className="inspector-ver-card">
                    <div>
                      <strong className="tabular-num">v{v.version_number}</strong>
                      <div className="body-small muted">
                        {v.action} · {formatBytes(v.size)}
                      </div>
                    </div>
                    {canWrite && (
                      <button
                        type="button"
                        className="md-btn md-btn-sm md-btn-tonal"
                        onClick={() => onRestore(file, v.version_number)}
                      >
                        Restore
                      </button>
                    )}
                  </div>
                ))
              )}
            </div>
          </>
        )}
      </div>
    </aside>
  );
}
