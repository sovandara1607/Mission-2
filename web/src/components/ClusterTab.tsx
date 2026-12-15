"use client";

import React, { useState } from "react";
import { formatBytes, ServerSummaryItem } from "@/lib/api";
import { staggerStyle } from "@/lib/motion";
import { CompareResult, NodeTree, SyncLog, SyncSchedule } from "@/lib/types";
import { AppleIcon } from "./AppleIcons";
import { ScrollReveal } from "./Motion";
import { SchedulesTab } from "./SchedulesTab";

interface ClusterTabProps {
  isAdmin: boolean;
  clusterItems: ServerSummaryItem[];
  comparison: CompareResult | null;
  logs: SyncLog[];
  pendingCount: number;
  syncing: boolean;
  onSync: () => void;
  onRefresh: () => void;
  schedules: SyncSchedule[];
  onAddSchedule: () => void;
  onEditSchedule: (sc: SyncSchedule) => void;
  onRunSchedule: (sc: SyncSchedule) => void;
  onToggleSchedule: (sc: SyncSchedule) => void;
  onDeleteSchedule: (sc: SyncSchedule) => void;
}

function NodeTreeList({ tree }: { tree?: NodeTree }) {
  const folders = tree?.folders || [];
  const files = tree?.files || [];
  if (!folders.length && !files.length) {
    return <div className="muted body-small">Empty</div>;
  }
  return (
    <>
      {folders.map((f) => (
        <div key={`dir-${f}`} className="tree-item" title={`${f}/`}>
          <span>[DIR] {f}/</span>
          <span>dir</span>
        </div>
      ))}
      {files.map((f) => (
        <div key={`file-${f.path}`} className="tree-item" title={f.path}>
          <span>{f.path}</span>
          <span>
            {formatBytes(f.size)} · {f.sha256.slice(0, 8)}
          </span>
        </div>
      ))}
    </>
  );
}

export function ClusterTab({
  isAdmin,
  clusterItems,
  comparison,
  logs,
  pendingCount,
  syncing,
  onSync,
  onRefresh,
  schedules,
  onAddSchedule,
  onEditSchedule,
  onRunSchedule,
  onToggleSchedule,
  onDeleteSchedule,
}: ClusterTabProps) {
  const [subView, setSubView] = useState<"live" | "schedules">("live");

  const drifts = comparison?.drifts || [];
  const identical = Boolean(comparison?.all_identical);
  const versions = comparison?.archived?.versions || [];

  return (
    <section className="tab-panel">
      <div className="ios-status-bar">
        <div className="section-meta">
          <span
            className={`m3-status-chip ${
              pendingCount > 0 ? "warn" : comparison ? (identical ? "ok" : "warn") : ""
            }`}
          >
            {pendingCount > 0
              ? `${pendingCount} file${pendingCount === 1 ? "" : "s"} pending sync`
              : comparison
              ? identical
                ? "All 3 storage servers identical"
                : `${drifts.length} drift detected`
              : "Checking cluster..."}
          </span>

          <div className="m3-segmented" role="group" aria-label="Cluster sections">
            <button
              type="button"
              className={`seg-btn ${subView === "live" ? "active" : ""}`}
              aria-pressed={subView === "live"}
              onClick={() => setSubView("live")}
            >
              Live Cluster
            </button>
            <button
              type="button"
              className={`seg-btn ${subView === "schedules" ? "active" : ""}`}
              aria-pressed={subView === "schedules"}
              onClick={() => setSubView("schedules")}
            >
              Schedules ({schedules.length})
            </button>
          </div>
        </div>

        <div className="toolbar-actions">
          <button type="button" className="md-btn md-btn-outlined md-btn-sm" onClick={onRefresh}>
            <AppleIcon name="refresh" size={15} />
            <span>Refresh</span>
          </button>
          <button
            type="button"
            className="md-btn md-btn-filled md-btn-sm"
            disabled={syncing}
            onClick={onSync}
          >
            <AppleIcon name="sync" size={15} className={syncing ? "spinning" : ""} />
            <span>Sync All 3 Servers</span>
          </button>
        </div>
      </div>

      <div key={subView} className="motion-subview-enter">
        {subView === "live" && (
          <>
            <div className="cluster-cards-grid">
              {clusterItems.map((it, idx) => (
                <div
                  key={it.label}
                  className="cluster-node-card motion-stagger-item"
                  style={staggerStyle(idx)}
                >
                  <div className="cluster-node-card-top">
                    <span>{it.label}</span>
                    <span className={`ios-dot ${it.ok ? "green" : "red"}`} />
                  </div>
                  <div className="cluster-node-card-meta">
                    {it.ok ? "Online" : "Offline"} · {it.meta}
                  </div>
                </div>
              ))}
            </div>

            {drifts.length > 0 && (
              <div className="md-banner warning">
                <strong>Drift detected between storage nodes:</strong>
                <ul>
                  {drifts.map((d, idx) => (
                    <li key={`${d.node_id}-${d.path}-${idx}`}>
                      <span>
                        [{d.node_id || "node"}] {d.path}
                      </span>{" "}
                      - {d.detail || d.description || d.kind || ""}
                    </li>
                  ))}
                </ul>
              </div>
            )}

            <ScrollReveal className="drive-section">
              <div className="drive-section-title">3-Server Live Compare</div>
              <div className="three-col-grid">
                <div className="m3-subcard node-card">
                  <div className="node-card-head">
                    <span className="m3-node-badge main">
                      <span className="material-symbols-rounded">storage</span>
                      #2 Main
                    </span>
                    <span className="muted tabular-num">
                      {(comparison?.main?.folders || []).length}d ·{" "}
                      {(comparison?.main?.files || []).length}f
                    </span>
                  </div>
                  <div className="tree-list">
                    <NodeTreeList tree={comparison?.main} />
                  </div>
                </div>

                <div className="m3-subcard node-card">
                  <div className="node-card-head">
                    <span className="m3-node-badge standby">
                      <span className="material-symbols-rounded">backup</span>
                      #3 Standby
                    </span>
                    <span className="muted tabular-num">
                      {(comparison?.standby?.folders || []).length}d ·{" "}
                      {(comparison?.standby?.files || []).length}f
                    </span>
                  </div>
                  <div className="tree-list">
                    <NodeTreeList tree={comparison?.standby} />
                  </div>
                </div>

                <div className="m3-subcard node-card">
                  <div className="node-card-head">
                    <span className="m3-node-badge archived">
                      <span className="material-symbols-rounded">archive</span>
                      #4 Archived
                    </span>
                    <span className="muted tabular-num">
                      {(comparison?.archived?.folders || []).length}d ·{" "}
                      {(comparison?.archived?.files || []).length}f
                    </span>
                  </div>
                  <div className="tree-list">
                    <NodeTreeList tree={comparison?.archived} />
                  </div>
                  <div className="versions-subhead">
                    <span className="material-symbols-rounded sm-icon">history</span>
                    <span>.versions</span>
                  </div>
                  <div className="tree-list">
                    {versions.length === 0 ? (
                      <div className="muted body-small">No snapshots.</div>
                    ) : (
                      versions.map((v) => (
                        <div key={v.version_path} className="tree-item" title={v.version_path}>
                          <span>{v.original_path || v.version_path}</span>
                          <span>
                            v{v.version_number} · {formatBytes(v.size)}
                          </span>
                        </div>
                      ))
                    )}
                  </div>
                </div>
              </div>
            </ScrollReveal>

            <ScrollReveal className="drive-section" delayMs={60}>
              <div className="drive-section-title">Recent Sync Activity</div>
              <div className="drive-table-wrap">
                <table className="drive-table">
                  <thead>
                    <tr>
                      <th>Time</th>
                      <th>Action</th>
                      <th>Actor</th>
                      <th>Targets</th>
                      <th>Status</th>
                      <th>Summary</th>
                    </tr>
                  </thead>
                  <tbody>
                    {logs.length === 0 ? (
                      <tr>
                        <td colSpan={6} className="muted">
                          No activity yet.
                        </td>
                      </tr>
                    ) : (
                      logs.map((l) => (
                        <tr key={l.id}>
                          <td className="tabular-num">{new Date(l.created_at).toLocaleTimeString()}</td>
                          <td>{l.action}</td>
                          <td>{l.actor}</td>
                          <td>{l.target_nodes}</td>
                          <td>
                            <span className={`m3-status-chip ${l.status === "success" ? "ok" : "err"}`}>
                              {l.status}
                            </span>
                          </td>
                          <td>{l.summary}</td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            </ScrollReveal>
          </>
        )}

        {subView === "schedules" && (
          <SchedulesTab
            isAdmin={isAdmin}
            schedules={schedules}
            onAdd={onAddSchedule}
            onEdit={onEditSchedule}
            onRun={onRunSchedule}
            onToggle={onToggleSchedule}
            onDelete={onDeleteSchedule}
          />
        )}
      </div>
    </section>
  );
}
