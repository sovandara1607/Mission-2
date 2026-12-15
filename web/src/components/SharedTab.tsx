"use client";

import React, { useEffect, useMemo, useState } from "react";
import { formatShortDate } from "@/lib/api";
import { staggerStyle } from "@/lib/motion";
import { Department, Folder, FolderPermission, User } from "@/lib/types";
import { AccessTab } from "./AccessTab";
import { AppleFolderIcon, folderToneForDepartment } from "./AppleFolderIcon";
import { AppleIcon } from "./AppleIcons";

interface SharedTabProps {
  user: User;
  isAdmin: boolean;
  folders: Folder[];
  selectedFolderId: number | "";
  onSelectFolderId: (id: number) => void;
  permissions: FolderPermission[];
  departments: Department[];
  users: User[];
  searchQuery: string;
  onOpenFolder: (folderPath: string) => void;
  onGrantAccess: () => void;
  onRevokePermission: (perm: FolderPermission) => void;
  onAddDept: () => void;
  onAddUser: () => void;
  initialSection?: "folders" | "manage";
}

function accessLevelLabel(f: Folder, isAdmin: boolean): { label: string; tone: "ok" | "accent" | "" } {
  if (isAdmin || (f.can_read && f.can_write && f.can_delete)) {
    return { label: "Full Access", tone: "ok" };
  }
  if (f.can_read && f.can_write) {
    return { label: "Editor", tone: "accent" };
  }
  return { label: "Viewer", tone: "" };
}

export function SharedTab({
  user,
  isAdmin,
  folders,
  selectedFolderId,
  onSelectFolderId,
  permissions,
  departments,
  users,
  searchQuery,
  onOpenFolder,
  onGrantAccess,
  onRevokePermission,
  onAddDept,
  onAddUser,
  initialSection = "folders",
}: SharedTabProps) {
  const [section, setSection] = useState<"folders" | "manage">(initialSection);

  useEffect(() => {
    if (isAdmin && initialSection) {
      setSection(initialSection);
    }
  }, [initialSection, isAdmin]);

  const q = searchQuery.trim().toLowerCase();

  const filteredFolders = useMemo(() => {
    if (!q) return folders;
    return folders.filter(
      (f) =>
        f.name.toLowerCase().includes(q) ||
        f.path.toLowerCase().includes(q) ||
        (f.department_name || "").toLowerCase().includes(q)
    );
  }, [folders, q]);

  return (
    <section className="tab-panel">
      <div className="ios-filter-bar">
        <div className="ios-filter-group">
          <span className="ios-sub-pill">
            <AppleIcon name="people" size={14} />
            <span>
              {user.department_name || "Workspace"} · {isAdmin ? "Admin" : "Member"}
            </span>
          </span>
          <span className="body-small muted">
            {folders.length} accessible shared folder{folders.length === 1 ? "" : "s"}
          </span>
        </div>

        {isAdmin && (
          <div className="m3-segmented" role="group" aria-label="Shared sections">
            <button
              type="button"
              className={`seg-btn ${section === "folders" ? "active" : ""}`}
              aria-pressed={section === "folders"}
              onClick={() => setSection("folders")}
            >
              Shared Folders
            </button>
            <button
              type="button"
              className={`seg-btn ${section === "manage" ? "active" : ""}`}
              aria-pressed={section === "manage"}
              onClick={() => setSection("manage")}
            >
              Permissions &amp; Users
            </button>
          </div>
        )}
      </div>

      <div key={section} className="motion-subview-enter">
        {section === "manage" && isAdmin ? (
          <AccessTab
            folders={folders}
            selectedFolderId={selectedFolderId}
            onSelectFolderId={onSelectFolderId}
            permissions={permissions}
            departments={departments}
            users={users}
            onGrantAccess={onGrantAccess}
            onRevokePermission={onRevokePermission}
            onAddDept={onAddDept}
            onAddUser={onAddUser}
          />
        ) : filteredFolders.length === 0 ? (
          <div className="empty-state-box">
            <AppleIcon name="people" size={40} className="muted" />
            <strong>
              {q ? "No shared folders match your search" : "No shared folders assigned yet"}
            </strong>
            <span className="body-small muted">
              {isAdmin
                ? "Create a folder or assign department permissions to share folders across teams."
                : "Folders assigned to your department or user account appear here."}
            </span>
          </div>
        ) : (
          <div className="ios-shared-grid">
            {filteredFolders.map((f, idx) => {
              const level = accessLevelLabel(f, isAdmin);
              return (
                <div
                  key={f.id}
                  className="ios-shared-card motion-stagger-item"
                  style={staggerStyle(idx)}
                  onClick={() => onOpenFolder(f.path)}
                  role="button"
                  tabIndex={0}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" || e.key === " ") {
                      e.preventDefault();
                      onOpenFolder(f.path);
                    }
                  }}
                >
                <div className="ios-shared-card-top">
                  <AppleFolderIcon colorTone={folderToneForDepartment(f.department_name)} size={54} />
                  <div className="ios-shared-card-meta">
                    <div className="ios-shared-title-row">
                      <strong>{f.name}</strong>
                      <span className={`m3-status-chip ${level.tone}`}>{level.label}</span>
                    </div>
                    <span className="body-small muted">{f.path}</span>
                    <div className="ios-shared-tags">
                      <span className="ios-sub-pill">{f.department_name || "Shared"}</span>
                      <span className="body-small muted tabular-num">
                        {f.file_count} item{f.file_count === 1 ? "" : "s"}
                      </span>
                    </div>
                  </div>
                </div>

                <div className="ios-shared-card-foot">
                  <span className="body-small muted">
                    Read {f.can_read || isAdmin ? "Yes" : "No"} · Write{" "}
                    {f.can_write || isAdmin ? "Yes" : "No"} · Delete{" "}
                    {f.can_delete || isAdmin ? "Yes" : "No"}
                    {f.created_at ? ` · ${formatShortDate(f.created_at)}` : ""}
                  </span>

                  <div className="toolbar-actions" onClick={(e) => e.stopPropagation()}>
                    {isAdmin && (
                      <button
                        type="button"
                        className="md-btn md-btn-sm md-btn-outlined"
                        onClick={() => {
                          onSelectFolderId(f.id);
                          setSection("manage");
                        }}
                      >
                        <AppleIcon name="key" size={14} />
                        <span>Manage</span>
                      </button>
                    )}
                    <button
                      type="button"
                      className="md-btn md-btn-sm md-btn-tonal"
                      onClick={() => onOpenFolder(f.path)}
                    >
                      Open
                    </button>
                  </div>
                </div>
              </div>
            );
          })}
          </div>
        )}
      </div>

      {section !== "manage" && (
        <div className="ios-canvas-footer">
          <strong>
            {filteredFolders.length} shared folder{filteredFolders.length === 1 ? "" : "s"}
          </strong>
          <span>
            {isAdmin
              ? "Department and user folder access is enforced on Server #5 & #6"
              : "Folders assigned to your department or account"}
          </span>
        </div>
      )}
    </section>
  );
}
