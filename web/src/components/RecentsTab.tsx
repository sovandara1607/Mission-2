"use client";

import React, { useMemo } from "react";
import {
  dayBucketForDate,
  describeSyncStatus,
  fileDownloadUrl,
  fileTypeVisual,
  formatBytes,
  formatShortDate,
  preferredNodeForFile,
} from "@/lib/api";
import { FileRecord } from "@/lib/types";
import { AppleIcon } from "./AppleIcons";
import { ScrollReveal } from "./Motion";

interface RecentsTabProps {
  isAdmin: boolean;
  canUpload: boolean;
  apiBase: string;
  token: string;
  files: FileRecord[];
  searchQuery: string;
  selectedFileId: number | null;
  onSelectFile: (id: number) => void;
  onPreviewFile: (file: FileRecord) => void;
  onOpenFolder: (folderPath: string) => void;
  onOpenUpload: () => void;
  onOpenInspector: (file: FileRecord) => void;
}

const BUCKET_ORDER: Array<"Today" | "Yesterday" | "Previous 7 Days" | "Earlier"> = [
  "Today",
  "Yesterday",
  "Previous 7 Days",
  "Earlier",
];

export function RecentsTab({
  isAdmin,
  canUpload,
  apiBase,
  token,
  files,
  searchQuery,
  selectedFileId,
  onSelectFile,
  onPreviewFile,
  onOpenFolder,
  onOpenUpload,
  onOpenInspector,
}: RecentsTabProps) {
  const q = searchQuery.trim().toLowerCase();

  const recentFiles = useMemo(() => {
    const active = files.filter((f) => !f.deleted_from_main);
    const filtered = q
      ? active.filter(
          (f) =>
            f.name.toLowerCase().includes(q) ||
            f.path.toLowerCase().includes(q) ||
            (f.folder_path || "").toLowerCase().includes(q) ||
            (f.created_by_name || "").toLowerCase().includes(q)
        )
      : active;
    return [...filtered].sort((a, b) => {
      const tb = Date.parse(b.updated_at || b.created_at || "");
      const ta = Date.parse(a.updated_at || a.created_at || "");
      return (Number.isNaN(tb) ? 0 : tb) - (Number.isNaN(ta) ? 0 : ta);
    });
  }, [files, q]);

  const grouped = useMemo(() => {
    const map: Record<string, FileRecord[]> = {};
    for (const b of BUCKET_ORDER) map[b] = [];
    for (const f of recentFiles) {
      const bucket = dayBucketForDate(f.updated_at || f.created_at);
      map[bucket].push(f);
    }
    return BUCKET_ORDER.filter((b) => map[b].length > 0).map((b) => ({
      bucket: b,
      items: map[b],
    }));
  }, [recentFiles]);

  if (recentFiles.length === 0) {
    return (
      <section className="tab-panel">
        <div className="empty-state-box">
          <AppleIcon name="clock" size={40} className="muted" />
          <strong>{q ? "No recent files match your search" : "No recent activity yet"}</strong>
          <span className="body-small muted">
            {q
              ? "Try another filename or folder path."
              : "Upload or create files in My Drive to see recent changes here."}
          </span>
          {!q && canUpload && (
            <div className="toolbar-actions">
              <button type="button" className="md-btn md-btn-filled md-btn-sm" onClick={onOpenUpload}>
                <AppleIcon name="upload" size={15} />
                <span>Upload files</span>
              </button>
            </div>
          )}
        </div>
      </section>
    );
  }

  return (
    <section className="tab-panel">
      <div className="ios-recents-list">
        {grouped.map((g, idx) => (
          <ScrollReveal key={g.bucket} delayMs={idx * 45} className="ios-recents-group">
            <h2 className="ios-recents-title">{g.bucket}</h2>
            <div className="drive-table-wrap">
              <table className="drive-table">
                <thead>
                  <tr>
                    <th>Name</th>
                    <th>Location</th>
                    <th>Owner</th>
                    <th>Modified</th>
                    {isAdmin && <th>Sync</th>}
                    <th>Size</th>
                    <th className="col-drive-actions" />
                  </tr>
                </thead>
                <tbody>
                  {g.items.map((f) => {
                    const visual = fileTypeVisual(f.name, f.content_type);
                    const syncInfo = describeSyncStatus(f);
                    const isSel = f.id === selectedFileId;
                    const dlUrl = fileDownloadUrl(apiBase, f.id, preferredNodeForFile(f), token);
                    return (
                      <tr
                        key={f.id}
                        className={isSel ? "selected" : ""}
                        onClick={() => onSelectFile(f.id)}
                        onDoubleClick={() => onPreviewFile(f)}
                      >
                        <td>
                          <div className="row-file-cell">
                            <span className={`material-symbols-rounded file-type-icon tone-${visual.tone}`}>
                              {visual.icon}
                            </span>
                            <div className="row-file-meta">
                              <span className="row-file-name" title={f.name}>
                                {f.name}
                              </span>
                              <span className="row-file-sub">{visual.kindLabel}</span>
                            </div>
                          </div>
                        </td>
                        <td>
                          <button
                            type="button"
                            className="ios-location-link"
                            title={`Open ${f.folder_path || "My Drive"}`}
                            onClick={(e) => {
                              e.stopPropagation();
                              onOpenFolder(f.folder_path || "");
                            }}
                          >
                            <AppleIcon name="folder" size={14} />
                            <span>{f.folder_path || "My Drive"}</span>
                          </button>
                        </td>
                        <td className="drive-muted-cell">{f.created_by_name || "System"}</td>
                        <td className="drive-muted-cell tabular-num">
                          {formatShortDate(f.updated_at || f.created_at)}
                        </td>
                        {isAdmin && (
                          <td>
                            <span
                              className={`m3-status-chip ${
                                syncInfo.kind === "synced"
                                  ? "ok"
                                  : syncInfo.kind === "pending" || syncInfo.kind === "partial"
                                  ? "warn"
                                  : ""
                              }`}
                            >
                              {syncInfo.label}
                            </span>
                          </td>
                        )}
                        <td className="drive-muted-cell tabular-num">{formatBytes(f.size)}</td>
                        <td className="col-drive-actions">
                          <div className="drive-hover-actions">
                            <button
                              type="button"
                              className="md-icon-btn sm"
                              title="Quick Look"
                              onClick={(e) => {
                                e.stopPropagation();
                                onPreviewFile(f);
                              }}
                            >
                              <AppleIcon name="eye" size={16} />
                            </button>
                            <a
                              className="md-icon-btn sm"
                              href={dlUrl}
                              target="_blank"
                              rel="noreferrer"
                              title="Download"
                              onClick={(e) => e.stopPropagation()}
                            >
                              <AppleIcon name="download" size={16} />
                            </a>
                            <button
                              type="button"
                              className="md-icon-btn sm"
                              title="Get Info"
                              onClick={(e) => {
                                e.stopPropagation();
                                onOpenInspector(f);
                              }}
                            >
                              <AppleIcon name="info" size={16} />
                            </button>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </ScrollReveal>
        ))}
      </div>

      <div className="ios-canvas-footer">
        <strong>
          {recentFiles.length} recent file{recentFiles.length === 1 ? "" : "s"}
        </strong>
        <span>Sorted by latest activity</span>
      </div>
    </section>
  );
}
