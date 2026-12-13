"use client";

import React from "react";
import { SyncSchedule } from "@/lib/types";

interface SchedulesTabProps {
  isAdmin: boolean;
  schedules: SyncSchedule[];
  onAdd: () => void;
  onRun: (sc: SyncSchedule) => void;
  onEdit: (sc: SyncSchedule) => void;
  onToggle: (sc: SyncSchedule) => void;
  onDelete: (sc: SyncSchedule) => void;
}

export function SchedulesTab({
  isAdmin,
  schedules,
  onAdd,
  onRun,
  onEdit,
  onToggle,
  onDelete,
}: SchedulesTabProps) {
  return (
    <section className="tab-panel">
      <div className="ios-status-bar">
        <span className="body-small muted">
          Background cron jobs running on Server #5
        </span>
        {isAdmin && (
          <button type="button" className="md-btn md-btn-filled md-btn-sm" onClick={onAdd}>
            <span className="material-symbols-rounded">add_alarm</span>
            <span>Add job</span>
          </button>
        )}
      </div>

      <div className="drive-table-wrap">
        <table className="drive-table">
          <thead>
            <tr>
              <th>Name</th>
              <th>Cron</th>
              <th>Target</th>
              <th>Mode</th>
              <th>State</th>
              <th>Last Run</th>
              <th>Actions</th>
            </tr>
          </thead>
          <tbody>
            {schedules.map((sc) => (
              <tr key={sc.id}>
                <td>
                  <strong>{sc.name}</strong>
                </td>
                <td className="tabular-num">{sc.cron_expr}</td>
                <td>{sc.target}</td>
                <td>{sc.mode}</td>
                <td>
                  <span className={`m3-status-chip ${sc.enabled ? "ok" : ""}`}>
                    {sc.enabled ? "Enabled" : "Paused"}
                  </span>
                </td>
                <td>
                  <div>
                    {sc.last_run_at
                      ? `Last: ${new Date(sc.last_run_at).toLocaleString()} (${sc.last_status})`
                      : "Last: Never"}
                  </div>
                  {sc.enabled && sc.next_run_at && (
                    <div className="body-small muted">
                      Next: {new Date(sc.next_run_at).toLocaleString()}
                    </div>
                  )}
                </td>
                <td>
                  {isAdmin ? (
                    <div className="toolbar-actions">
                      <button
                        type="button"
                        className="md-btn md-btn-sm md-btn-tonal"
                        onClick={() => onRun(sc)}
                      >
                        Run Now
                      </button>
                      <button
                        type="button"
                        className="md-btn md-btn-sm md-btn-outlined"
                        onClick={() => onEdit(sc)}
                      >
                        Edit
                      </button>
                      <button
                        type="button"
                        className="md-btn md-btn-sm md-btn-outlined"
                        onClick={() => onToggle(sc)}
                      >
                        {sc.enabled ? "Pause" : "Enable"}
                      </button>
                      <button
                        type="button"
                        className="md-btn md-btn-sm md-btn-danger-tonal"
                        onClick={() => onDelete(sc)}
                      >
                        Delete
                      </button>
                    </div>
                  ) : (
                    <span className="muted">View only</span>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}
