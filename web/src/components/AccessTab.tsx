"use client";

import React from "react";
import { Department, Folder, FolderPermission, User } from "@/lib/types";

interface AccessTabProps {
  folders: Folder[];
  selectedFolderId: number | "";
  onSelectFolderId: (id: number) => void;
  permissions: FolderPermission[];
  departments: Department[];
  users: User[];
  onGrantAccess: () => void;
  onRevokePermission: (perm: FolderPermission) => void;
  onAddDept: () => void;
  onAddUser: () => void;
}

export function AccessTab({
  folders,
  selectedFolderId,
  onSelectFolderId,
  permissions,
  departments,
  users,
  onGrantAccess,
  onRevokePermission,
  onAddDept,
  onAddUser,
}: AccessTabProps) {
  return (
    <section className="tab-panel">
      <div className="two-col-grid">
        <div className="m3-subcard">
          <div className="subcard-head">
            <h3 className="title-medium">Folder Permissions</h3>
            <button
              type="button"
              className="md-btn md-btn-filled md-btn-sm"
              disabled={!folders.length}
              onClick={onGrantAccess}
            >
              <span className="material-symbols-rounded">key</span>
              <span>Grant</span>
            </button>
          </div>
          <div className="perm-toolbar">
            <label className="md-field-inline">
              <span>Folder</span>
              <select
                name="perm-folder"
                value={selectedFolderId}
                onChange={(e) => onSelectFolderId(Number(e.target.value))}
              >
                {folders.map((f) => (
                  <option key={f.id} value={f.id}>
                    {f.path}
                  </option>
                ))}
              </select>
            </label>
          </div>
          <div className="drive-table-wrap">
            <table className="drive-table">
              <thead>
                <tr>
                  <th>Principal</th>
                  <th>R</th>
                  <th>W</th>
                  <th>D</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {!folders.length ? (
                  <tr>
                    <td colSpan={5} className="muted">
                      Create a folder first.
                    </td>
                  </tr>
                ) : permissions.length === 0 ? (
                  <tr>
                    <td colSpan={5} className="muted">
                      No permissions yet.
                    </td>
                  </tr>
                ) : (
                  permissions.map((p) => {
                    const principal = p.department_name
                      ? `Dept: ${p.department_name}`
                      : `User: ${p.username}`;
                    return (
                      <tr key={p.id}>
                        <td>{principal}</td>
                        <td>{p.can_read ? "Yes" : "No"}</td>
                        <td>{p.can_write ? "Yes" : "No"}</td>
                        <td>{p.can_delete ? "Yes" : "No"}</td>
                        <td>
                          <button
                            type="button"
                            className="md-btn md-btn-sm md-btn-danger-tonal"
                            onClick={() => onRevokePermission(p)}
                          >
                            Revoke
                          </button>
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </div>

        <div className="m3-subcard">
          <div className="subcard-head">
            <h3 className="title-medium">Users &amp; Departments</h3>
            <div className="toolbar-actions">
              <button
                type="button"
                className="md-btn md-btn-outlined md-btn-sm"
                onClick={onAddDept}
              >
                <span className="material-symbols-rounded">domain_add</span>
                <span>Dept</span>
              </button>
              <button
                type="button"
                className="md-btn md-btn-filled md-btn-sm"
                onClick={onAddUser}
              >
                <span className="material-symbols-rounded">person_add</span>
                <span>User</span>
              </button>
            </div>
          </div>

          <div className="dept-chip-section">
            <div className="dept-chip-list">
              {departments.length ? (
                departments.map((d) => (
                  <span
                    key={d.id}
                    className="dept-pill-chip"
                    title={d.description || d.name}
                  >
                    <span className="material-symbols-rounded sm-icon">corporate_fare</span>
                    {d.name}
                  </span>
                ))
              ) : (
                <span className="body-small muted">No departments.</span>
              )}
            </div>
          </div>

          <div className="drive-table-wrap">
            <table className="drive-table">
              <thead>
                <tr>
                  <th>User</th>
                  <th>Name</th>
                  <th>Role</th>
                  <th>Dept</th>
                </tr>
              </thead>
              <tbody>
                {users.map((u) => (
                  <tr key={u.id}>
                    <td>{u.username}</td>
                    <td>{u.full_name}</td>
                    <td>
                      <span className="m3-role-chip">{u.role}</span>
                    </td>
                    <td>{u.department_name || "-"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    </section>
  );
}
