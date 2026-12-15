"use client";

import React, { useMemo } from "react";
import { computeStorageBreakdown, fileTypeVisual, formatBytes, formatShortDate } from "@/lib/api";
import { CompareResult, FileRecord, NodeTree, StorageCategory } from "@/lib/types";
import { staggerStyle } from "@/lib/motion";
import { AppleIcon } from "./AppleIcons";
import { ScrollReveal } from "./Motion";

interface StorageTabProps {
  files: FileRecord[];
  comparison: CompareResult | null;
  onRefresh: () => void;
  onOpenDrive: () => void;
  onOpenArchives: () => void;
  onOpenCluster: () => void;
  onPreviewFile: (file: FileRecord) => void;
  onSelectFileAndInspect: (file: FileRecord) => void;
  onDeleteFile: (file: FileRecord) => void;
}

function sumTreeBytes(tree?: NodeTree): number {
  if (!tree?.files?.length) return 0;
  return tree.files.reduce((acc, f) => acc + (Number(f.size) || 0), 0);
}

const CAT_COLORS: Record<StorageCategory, string> = {
  documents: "var(--ios-blue)",
  images: "var(--ios-orange)",
  videos: "var(--ios-red)",
  audio: "var(--ios-purple)",
  other: "var(--ios-label-tertiary)",
};

export function StorageTab({
  files,
  comparison,
  onRefresh,
  onOpenDrive,
  onOpenArchives,
  onOpenCluster,
  onPreviewFile,
  onSelectFileAndInspect,
  onDeleteFile,
}: StorageTabProps) {
  const breakdown = useMemo(() => computeStorageBreakdown(files), [files]);

  const versionsBytes = useMemo(() => {
    const vers = comparison?.archived?.versions || [];
    return vers.reduce((acc, v) => acc + (Number(v.size) || 0), 0);
  }, [comparison]);

  const versionsCount = comparison?.archived?.versions?.length || 0;

  const largestFiles = useMemo(() => {
    return [...files]
      .filter((f) => !f.deleted_from_main)
      .sort((a, b) => (b.size || 0) - (a.size || 0))
      .slice(0, 8);
  }, [files]);

  const nodeCards = useMemo(
    () => [
      {
        id: "main",
        title: "Server #2 Main",
        roleLabel: "Primary Storage",
        tree: comparison?.main,
        bytes: sumTreeBytes(comparison?.main),
        extra: "",
        onAction: onOpenDrive,
        actionLabel: "Open My Drive",
      },
      {
        id: "standby",
        title: "Server #3 Standby",
        roleLabel: "Backup #1 Mirror",
        tree: comparison?.standby,
        bytes: sumTreeBytes(comparison?.standby),
        extra: "",
        onAction: onOpenCluster,
        actionLabel: "Open Cluster",
      },
      {
        id: "archived",
        title: "Server #4 Archived",
        roleLabel: "Backup #2 Vault",
        tree: comparison?.archived,
        bytes: sumTreeBytes(comparison?.archived) + versionsBytes,
        extra: versionsCount ? `+ ${versionsCount} version snapshots` : "",
        onAction: onOpenArchives,
        actionLabel: "Open Archives & Trash",
      },
    ],
    [comparison, versionsBytes, versionsCount, onOpenDrive, onOpenCluster, onOpenArchives]
  );

  return (
    <section className="tab-panel">
      <div className="ios-status-bar">
        <div className="section-meta">
          <span className="ios-sub-pill">
            <AppleIcon name="hard-drive" size={14} />
            <span>Actual Distributed Storage Usage</span>
          </span>
          <span className="body-small muted">Calculated live from accessible files and Server #4 snapshots</span>
        </div>

        <div className="toolbar-actions">
          <button type="button" className="md-btn md-btn-outlined md-btn-sm" onClick={onRefresh}>
            <AppleIcon name="refresh" size={15} />
            <span>Refresh</span>
          </button>
          <button type="button" className="md-btn md-btn-tonal md-btn-sm" onClick={onOpenDrive}>
            Back to My Drive
          </button>
        </div>
      </div>

      <div className="ios-storage-hero m3-subcard">
        <div className="ios-storage-hero-top">
          <div>
            <div className="body-small muted">Active Used Storage</div>
            <div className="ios-storage-total tabular-num">{formatBytes(breakdown.totalBytes)}</div>
          </div>

          <div className="ios-storage-stats">
            <div className="ios-storage-stat-item">
              <strong className="tabular-num">{breakdown.activeCount}</strong>
              <span className="body-small muted">Active files</span>
            </div>
            <div className="ios-storage-stat-item">
              <strong className="tabular-num">{breakdown.deletedCount}</strong>
              <span className="body-small muted">Archived only</span>
            </div>
            <div className="ios-storage-stat-item">
              <strong className="tabular-num">{formatBytes(versionsBytes)}</strong>
              <span className="body-small muted">{versionsCount} snapshots</span>
            </div>
          </div>
        </div>

        <div className="ios-storage-bar lg" aria-label="Storage breakdown by category">
          {breakdown.totalBytes > 0 ? (
            breakdown.categories
              .filter((c) => c.bytes > 0)
              .map((c) => (
                <div
                  key={c.key}
                  className={`ios-storage-seg ios-storage-seg-${c.key}`}
                  style={{ width: `${Math.max(2, c.pct)}%` }}
                  title={`${c.label}: ${formatBytes(c.bytes)} (${c.pct}%)`}
                />
              ))
          ) : (
            <div className="ios-storage-seg-empty" />
          )}
        </div>

        <div className="ios-storage-cat-grid">
          {breakdown.categories.map((c) => (
            <div key={c.key} className="ios-storage-cat-item">
              <div className="ios-storage-cat-head">
                <span className="ios-dot" style={{ background: CAT_COLORS[c.key] }} />
                <span>{c.label}</span>
              </div>
              <div className="ios-storage-cat-val tabular-num">{formatBytes(c.bytes)}</div>
              <div className="body-small muted tabular-num">
                {c.count} file{c.count === 1 ? "" : "s"} · {c.pct}%
              </div>
            </div>
          ))}
        </div>
      </div>

      <div className="ios-storage-server-grid">
        {nodeCards.map((node, idx) => (
          <div
            key={node.id}
            className="m3-subcard ios-storage-server-card motion-stagger-item"
            style={staggerStyle(idx)}
          >
            <div className="subcard-head">
              <div>
                <h3 className="title-medium">{node.title}</h3>
                <span className="body-small muted">{node.roleLabel}</span>
              </div>
              <strong className="tabular-num">{formatBytes(node.bytes)}</strong>
            </div>
            <div className="body-small muted tabular-num">
              {(node.tree?.folders || []).length} folders · {(node.tree?.files || []).length} live files{" "}
              {node.extra}
            </div>
            <div>
              <button type="button" className="md-btn md-btn-sm md-btn-tonal" onClick={node.onAction}>
                {node.actionLabel}
              </button>
            </div>
          </div>
        ))}
      </div>

      <ScrollReveal className="drive-section">
        <div className="drive-section-head">
          <div className="drive-section-title">Largest Active Files</div>
        </div>
        {largestFiles.length === 0 ? (
          <div className="empty-state-box">
            <AppleIcon name="hard-drive" size={38} className="muted" />
            <strong>No active files in storage</strong>
          </div>
        ) : (
          <div className="drive-table-wrap">
            <table className="drive-table">
              <thead>
                <tr>
                  <th>Name</th>
                  <th>Location</th>
                  <th>Modified</th>
                  <th>Size</th>
                  <th className="col-drive-actions" />
                </tr>
              </thead>
              <tbody>
                {largestFiles.map((f) => {
                  const visual = fileTypeVisual(f.name, f.content_type);
                  return (
                    <tr
                      key={f.id}
                      onClick={() => onSelectFileAndInspect(f)}
                      onDoubleClick={() => onPreviewFile(f)}
                    >
                      <td>
                        <div className="row-file-cell">
                          <span className={`material-symbols-rounded file-type-icon tone-${visual.tone}`}>
                            {visual.icon}
                          </span>
                          <span className="row-file-name" title={f.name}>
                            {f.name}
                          </span>
                        </div>
                      </td>
                      <td className="drive-muted-cell">{f.folder_path || "My Drive"}</td>
                      <td className="drive-muted-cell tabular-num">{formatShortDate(f.updated_at)}</td>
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
                          <button
                            type="button"
                            className="md-icon-btn sm"
                            title="Get Info"
                            onClick={(e) => {
                              e.stopPropagation();
                              onSelectFileAndInspect(f);
                            }}
                          >
                            <AppleIcon name="info" size={16} />
                          </button>
                          <button
                            type="button"
                            className="md-icon-btn sm"
                            title="Delete from Main & Standby"
                            onClick={(e) => {
                              e.stopPropagation();
                              onDeleteFile(f);
                            }}
                          >
                            <AppleIcon name="trash" size={16} />
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </ScrollReveal>
    </section>
  );
}
