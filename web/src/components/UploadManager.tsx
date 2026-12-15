"use client";

import React, { useRef, useState } from "react";
import { formatBytes } from "@/lib/api";
import { MOTION, usePresence } from "@/lib/motion";
import { UploadTask } from "@/lib/types";
import { AppleIcon } from "./AppleIcons";
import { Collapsible } from "./Motion";

interface UploadManagerProps {
  isAdmin: boolean;
  tasks: UploadTask[];
  syncing: boolean;
  onRetry: (id: string) => void;
  onDismiss: () => void;
  onClearDone: () => void;
  onSyncAll: () => void;
}

export function UploadManager({
  isAdmin,
  tasks,
  syncing,
  onRetry,
  onDismiss,
  onClearDone,
  onSyncAll,
}: UploadManagerProps) {
  const [collapsed, setCollapsed] = useState(false);
  const { mounted, state } = usePresence(tasks.length > 0, MOTION.duration.base);
  const lastTasksRef = useRef<UploadTask[]>([]);
  if (tasks.length > 0) {
    lastTasksRef.current = tasks;
  }
  const activeTasks = tasks.length > 0 ? tasks : lastTasksRef.current;

  if (!mounted || activeTasks.length === 0) return null;

  const activeCount = activeTasks.filter((t) => t.status === "queued" || t.status === "uploading").length;
  const doneCount = activeTasks.filter((t) => t.status === "done").length;
  const errorCount = activeTasks.filter((t) => t.status === "error").length;

  let headerLabel = `${doneCount} upload${doneCount === 1 ? "" : "s"} complete`;
  if (activeCount > 0) {
    headerLabel = `Uploading ${activeCount} file${activeCount === 1 ? "" : "s"}`;
  } else if (errorCount > 0) {
    headerLabel = `${errorCount} upload${errorCount === 1 ? "" : "s"} failed`;
  }

  return (
    <div
      className="ios-upload-manager"
      data-state={state}
      role="region"
      aria-label="Upload manager"
    >
      <div className="ios-upload-head">
        <div className="ios-upload-head-left">
          {activeCount > 0 ? (
            <AppleIcon name="upload" size={16} className="ios-upload-head-icon accent" />
          ) : errorCount > 0 ? (
            <AppleIcon name="alert-circle" size={16} className="ios-upload-head-icon danger" />
          ) : (
            <AppleIcon name="check-circle" size={16} className="ios-upload-head-icon success" />
          )}
          <strong>{headerLabel}</strong>
        </div>

        <div className="ios-upload-head-actions">
          <button
            type="button"
            className="md-icon-btn sm"
            title={collapsed ? "Expand" : "Collapse"}
            aria-label={collapsed ? "Expand uploads" : "Collapse uploads"}
            onClick={() => setCollapsed((c) => !c)}
          >
            <AppleIcon name={collapsed ? "chevron-up" : "chevron-down"} size={15} />
          </button>
          {activeCount === 0 && (
            <button
              type="button"
              className="md-icon-btn sm"
              title="Close"
              aria-label="Dismiss upload manager"
              onClick={onDismiss}
            >
              <AppleIcon name="close" size={15} />
            </button>
          )}
        </div>
      </div>

      <Collapsible open={!collapsed}>
        <div className="ios-upload-list">
          {activeTasks.map((t) => (
              <div key={t.id} className="ios-upload-row">
                <div className="ios-upload-row-top">
                  <span className="ios-upload-name" title={t.file.name}>
                    {t.file.name}
                  </span>
                  <span className="ios-upload-meta tabular-num">
                    {t.status === "done"
                      ? formatBytes(t.file.size)
                      : t.status === "error"
                      ? "Failed"
                      : `${t.progress}%`}
                  </span>
                </div>

                <div className="ios-upload-row-sub">
                  <span>{t.folderPath || "My Drive"}</span>
                  {t.status === "error" && t.error && (
                    <span className="ios-upload-error-text">{t.error}</span>
                  )}
                </div>

                <div className="ios-upload-row-bar">
                  <div className="ios-upload-progress-track">
                    <div
                      className={`ios-upload-progress-fill ${
                        t.status === "done" ? "done" : t.status === "error" ? "error" : ""
                      }`}
                      style={{ width: `${t.status === "error" ? 100 : t.progress}%` }}
                    />
                  </div>
                  {t.status === "error" && (
                    <button
                      type="button"
                      className="md-btn md-btn-sm md-btn-tonal"
                      onClick={() => onRetry(t.id)}
                    >
                      Retry
                    </button>
                  )}
                </div>
              </div>
            ))}
          </div>

          {activeCount === 0 && (doneCount > 0 || errorCount > 0) && (
            <div className="ios-upload-footer">
              <span className="body-small muted">
                {doneCount > 0
                  ? isAdmin
                    ? "Stored on #2 Main"
                    : "Uploaded to your folder"
                  : "Retry or dismiss"}
              </span>
              <div className="toolbar-actions">
                {isAdmin && doneCount > 0 && errorCount === 0 && (
                  <button
                    type="button"
                    className="md-btn md-btn-sm md-btn-filled"
                    disabled={syncing}
                    onClick={onSyncAll}
                  >
                    <AppleIcon name="sync" size={14} className={syncing ? "spinning" : ""} />
                    <span>Sync Now</span>
                  </button>
                )}
                {doneCount > 0 && errorCount > 0 && (
                  <button type="button" className="md-btn md-btn-sm md-btn-text" onClick={onClearDone}>
                    Clear done
                  </button>
                )}
              </div>
            </div>
          )}
      </Collapsible>
    </div>
  );
}
