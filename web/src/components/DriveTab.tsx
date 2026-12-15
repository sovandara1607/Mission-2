"use client";

import React, { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import {
  computeFloatingMenuStyle,
  fileDownloadUrl,
  fileTypeVisual,
  formatBytes,
  formatShortDate,
  isEditableTextFile,
  isImageExtension,
  preferredNodeForFile,
} from "@/lib/api";
import { DriveSortKey, FileRecord, Folder, SortDir, StorageCategory } from "@/lib/types";
import { staggerStyle } from "@/lib/motion";
import { AppleFolderIcon, folderToneForDepartment } from "./AppleFolderIcon";
import { AppleIcon } from "./AppleIcons";
import { WorkspaceSkeleton } from "./Motion";

interface DriveTabProps {
  loading?: boolean;
  apiBase: string;
  token: string;
  isAdmin: boolean;
  folders: Folder[];
  visibleFolders: Folder[];
  files: FileRecord[];
  selectedFolder: string;
  onSelectFolder: (path: string) => void;
  selectedFileId: number | null;
  onSelectFile: (id: number) => void;
  viewMode: "list" | "grid";
  includeArchived: boolean;
  onToggleIncludeArchived: (val: boolean) => void;
  serverFilter: "all" | "main" | "archived_only";
  onChangeServerFilter: (val: "all" | "main" | "archived_only") => void;
  typeFilter: "all" | StorageCategory;
  onChangeTypeFilter: (val: "all" | StorageCategory) => void;
  sortKey: DriveSortKey;
  sortDir: SortDir;
  onChangeSort: (key: DriveSortKey) => void;
  onToggleSortDir: () => void;
  selectionMode: boolean;
  selectedFileIds: number[];
  onToggleSelectFile: (id: number) => void;
  onSelectAllFiles: () => void;
  onClearSelection: () => void;
  onBulkDelete: (files: FileRecord[]) => void;
  onBulkRestore: (files: FileRecord[]) => void;
  onOpenFolderPermissions?: (folderId: number) => void;
  onOpenInspector: (file: FileRecord) => void;
  onNotify: (msg: string, error?: boolean) => void;
  canWriteInFolder: boolean;
  canWriteFile: (file: FileRecord) => boolean;
  canDeleteFile: (file: FileRecord) => boolean;
  onNewFolder: () => void;
  onNewTextFile: () => void;
  onOpenUpload: () => void;
  onPreviewFile: (file: FileRecord) => void;
  onEditFile: (file: FileRecord) => void;
  onOpenVersions: (file: FileRecord) => void;
  onDeleteFile: (file: FileRecord) => void;
  onRestoreFile: (file: FileRecord) => void;
}

function folderGlyph(name: string): string {
  const n = name.toLowerCase();
  if (n.includes("doc") || n.includes("report")) return "description";
  if (n.includes("photo") || n.includes("image") || n.includes("media")) return "photo_library";
  if (n.includes("private") || n.includes("secret") || n.includes("sec")) return "lock";
  if (n.includes("eng") || n.includes("code") || n.includes("dev")) return "terminal";
  if (n.includes("fin") || n.includes("budget")) return "receipt_long";
  return "folder_open";
}

export function DriveTab({
  loading = false,
  apiBase,
  token,
  isAdmin,
  folders,
  visibleFolders,
  files,
  selectedFolder,
  onSelectFolder,
  selectedFileId,
  onSelectFile,
  viewMode,
  includeArchived,
  onToggleIncludeArchived,
  serverFilter,
  onChangeServerFilter,
  typeFilter,
  onChangeTypeFilter,
  sortKey,
  sortDir,
  onChangeSort,
  onToggleSortDir,
  selectionMode,
  selectedFileIds,
  onToggleSelectFile,
  onSelectAllFiles,
  onClearSelection,
  onBulkDelete,
  onBulkRestore,
  onOpenFolderPermissions,
  onOpenInspector,
  onNotify,
  canWriteInFolder,
  canWriteFile,
  canDeleteFile,
  onNewFolder,
  onNewTextFile,
  onOpenUpload,
  onPreviewFile,
  onEditFile,
  onOpenVersions,
  onDeleteFile,
  onRestoreFile,
}: DriveTabProps) {
  const activeFolder = folders.find((f) => f.path === selectedFolder);
  const [openMenuFileId, setOpenMenuFileId] = useState<number | null>(null);
  const [openMenuFolderId, setOpenMenuFolderId] = useState<number | null>(null);
  const [menuPos, setMenuPos] = useState<{ top: number; left: number; minWidth: number } | null>(null);
  const [failedThumbs, setFailedThumbs] = useState<Record<number, boolean>>({});

  function closeMenus() {
    setOpenMenuFileId(null);
    setOpenMenuFolderId(null);
    setMenuPos(null);
  }

  useEffect(() => {
    if (openMenuFileId === null && openMenuFolderId === null) return;
    function onDocClick(e: MouseEvent) {
      const target = e.target as HTMLElement | null;
      if (
        !target?.closest(".file-card-menu-anchor") &&
        !target?.closest(".row-menu-anchor") &&
        !target?.closest(".folder-card-menu-anchor") &&
        !target?.closest(".m3-menu")
      ) {
        closeMenus();
      }
    }
    function onKey(e: KeyboardEvent) {
      if (e.key === "Escape") {
        closeMenus();
      }
    }
    document.addEventListener("click", onDocClick);
    window.addEventListener("keydown", onKey);
    window.addEventListener("scroll", closeMenus, true);
    window.addEventListener("resize", closeMenus);
    return () => {
      document.removeEventListener("click", onDocClick);
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("scroll", closeMenus, true);
      window.removeEventListener("resize", closeMenus);
    };
  }, [openMenuFileId, openMenuFolderId]);

  const totalItems = visibleFolders.length + files.length;
  const pendingCount = files.filter((f) => f.on_main && (!f.on_standby || !f.on_archived)).length;
  const syncSummary =
    totalItems === 0
      ? "No items in this location"
      : !isAdmin
      ? "Accessible in your workspace"
      : pendingCount > 0
      ? `${pendingCount} item${pendingCount === 1 ? "" : "s"} pending sync to #3 & #4`
      : "Synced across #2, #3, #4";

  const selectedSet = new Set(selectedFileIds);
  const selectedFiles = files.filter((f) => selectedSet.has(f.id));
  const showSelectionBar = selectionMode || selectedFiles.length > 1;
  const mainSelected = selectedFiles.filter((f) => f.on_main && canDeleteFile(f));
  const archivedSelected = selectedFiles.filter((f) => !f.on_main && canWriteFile(f));

  function triggerBulkDownload() {
    if (!selectedFiles.length) return;
    selectedFiles.forEach((f, idx) => {
      const node = preferredNodeForFile(f);
      const version =
        node === "archived" && !f.on_archived && f.current_version > 0 ? f.current_version : undefined;
      const url = fileDownloadUrl(apiBase, f.id, node, token, false, version);
      setTimeout(() => {
        const a = document.createElement("a");
        a.href = url;
        a.download = f.name;
        a.target = "_blank";
        a.rel = "noreferrer";
        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);
      }, idx * 180);
    });
    onNotify(`Downloading ${selectedFiles.length} file${selectedFiles.length === 1 ? "" : "s"}`);
  }

  function handleFileClick(f: FileRecord, e: React.MouseEvent) {
    const isMulti = selectionMode || e.metaKey || e.ctrlKey;
    if (isMulti) {
      onToggleSelectFile(f.id);
    } else {
      onSelectFile(f.id);
    }
  }

  function renderFileMenu(f: FileRecord) {
    if (!menuPos || typeof document === "undefined") return null;
    const dlNode = preferredNodeForFile(f);
    const dlVersion =
      dlNode === "archived" && !f.on_archived && f.current_version > 0
        ? f.current_version
        : undefined;
    return createPortal(
      <div
        className="m3-menu floating-fixed"
        style={menuPos}
        role="menu"
        onClick={(e) => e.stopPropagation()}
      >
        <button
          type="button"
          className="m3-menu-item"
          role="menuitem"
          onClick={() => {
            closeMenus();
            onPreviewFile(f);
          }}
        >
          <AppleIcon name="eye" size={16} />
          <span>Quick Look</span>
        </button>
        <button
          type="button"
          className="m3-menu-item"
          role="menuitem"
          onClick={() => {
            closeMenus();
            onOpenInspector(f);
          }}
        >
          <AppleIcon name="info" size={16} />
          <span>Get Info</span>
        </button>
        <a
          className="m3-menu-item"
          role="menuitem"
          href={fileDownloadUrl(apiBase, f.id, dlNode, token, false, dlVersion)}
          target="_blank"
          rel="noreferrer"
          onClick={closeMenus}
        >
          <AppleIcon name="download" size={16} />
          <span>Download</span>
        </a>
        {f.on_main && canWriteFile(f) && isEditableTextFile(f.name, f.content_type) && (
          <button
            type="button"
            className="m3-menu-item"
            role="menuitem"
            onClick={() => {
              closeMenus();
              onEditFile(f);
            }}
          >
            <AppleIcon name="pencil" size={16} />
            <span>Edit text</span>
          </button>
        )}
        <button
          type="button"
          className="m3-menu-item"
          role="menuitem"
          onClick={() => {
            closeMenus();
            onOpenVersions(f);
          }}
        >
          <AppleIcon name="clock" size={16} />
          <span>Versions</span>
          <span className="menu-item-meta tabular-num">
            {f.current_version > 0 ? `v${f.current_version}` : "Pending"}
          </span>
        </button>
        {(f.on_main ? canDeleteFile(f) : canWriteFile(f)) && <div className="popover-divider" />}
        {f.on_main
          ? canDeleteFile(f) && (
              <button
                type="button"
                className="m3-menu-item danger"
                role="menuitem"
                onClick={() => {
                  closeMenus();
                  onDeleteFile(f);
                }}
              >
                <AppleIcon name="trash" size={16} />
                <span>Delete</span>
              </button>
            )
          : canWriteFile(f) && (
              <button
                type="button"
                className="m3-menu-item"
                role="menuitem"
                onClick={() => {
                  closeMenus();
                  onRestoreFile(f);
                }}
              >
                <AppleIcon name="restore" size={16} />
                <span>Restore</span>
              </button>
            )}
      </div>,
      document.body
    );
  }

  function renderFolderCard(fld: Folder, size = 96, idx?: number) {
    const folderMenuOpen = openMenuFolderId === fld.id;
    return (
      <div
        key={`fld-${fld.id}`}
        className={`ios-folder-wrap ${idx !== undefined ? "motion-stagger-item" : ""} ${
          folderMenuOpen ? "menu-open" : ""
        }`}
        style={idx !== undefined ? staggerStyle(idx) : undefined}
      >
        <button
          type="button"
          className="ios-folder-item"
          onClick={() => onSelectFolder(fld.path)}
          title={fld.path}
        >
          <AppleFolderIcon
            colorTone={folderToneForDepartment(fld.department_name)}
            glyph={folderGlyph(fld.name)}
            size={size}
          />
          <span className="ios-item-title-line">
            <span className="ios-item-name">{fld.name}</span>
            <span
              className="ios-cloud-mini-wrap"
              title={isAdmin ? "Created on #2, #3, #4" : "Shared folder"}
            >
              <AppleIcon name="cloud" size={13} className="ios-cloud-mini" />
            </span>
          </span>
          <span className="ios-item-sub">
            <span>{fld.department_name || "Shared"}</span>
            <span>·</span>
            <span className="tabular-num">
              {fld.file_count} item{fld.file_count === 1 ? "" : "s"}
            </span>
          </span>
        </button>

        <div className="folder-card-menu-anchor">
          <button
            type="button"
            className="ios-thumb-more"
            title="Folder actions"
            aria-label={`More actions for folder ${fld.name}`}
            aria-haspopup="menu"
            aria-expanded={folderMenuOpen}
            onClick={(e) => {
              e.stopPropagation();
              if (openMenuFolderId === fld.id) {
                closeMenus();
              } else {
                setOpenMenuFileId(null);
                setMenuPos(computeFloatingMenuStyle(e.currentTarget, 210, 150));
                setOpenMenuFolderId(fld.id);
              }
            }}
          >
            <AppleIcon name="ellipsis" size={15} />
          </button>

          {folderMenuOpen &&
            menuPos &&
            typeof document !== "undefined" &&
            createPortal(
              <div
                className="m3-menu floating-fixed"
                style={menuPos}
                role="menu"
                onClick={(e) => e.stopPropagation()}
              >
                <button
                  type="button"
                  className="m3-menu-item"
                  role="menuitem"
                  onClick={() => {
                    closeMenus();
                    onSelectFolder(fld.path);
                  }}
                >
                  <AppleIcon name="folder" size={16} />
                  <span>Open</span>
                </button>
                {isAdmin && onOpenFolderPermissions && (
                  <button
                    type="button"
                    className="m3-menu-item"
                    role="menuitem"
                    onClick={() => {
                      closeMenus();
                      onOpenFolderPermissions(fld.id);
                    }}
                  >
                    <AppleIcon name="key" size={16} />
                    <span>Permissions</span>
                  </button>
                )}
                <button
                  type="button"
                  className="m3-menu-item"
                  role="menuitem"
                  onClick={() => {
                    closeMenus();
                    if (navigator.clipboard) {
                      void navigator.clipboard.writeText(fld.path);
                    }
                    onNotify(`Copied path "${fld.path}"`);
                  }}
                >
                  <AppleIcon name="copy" size={16} />
                  <span>Copy path</span>
                </button>
              </div>,
              document.body
            )}
        </div>
      </div>
    );
  }

  return (
    <section className="tab-panel">
      <div className="ios-filter-bar">
        <div className="ios-filter-group">
          <div className="chip-select-wrap">
            <AppleIcon name="folder" size={14} />
            <select
              name="drive-folder-filter"
              aria-label="Folder"
              value={selectedFolder}
              onChange={(e) => onSelectFolder(e.target.value)}
            >
              <option value="">Folder: All ({folders.length})</option>
              {folders.map((f) => (
                <option key={f.id} value={f.path}>
                  {f.path}
                </option>
              ))}
            </select>
          </div>

          <div className="chip-select-wrap">
            <AppleIcon name="sort" size={14} />
            <select
              name="drive-type-filter"
              aria-label="Type filter"
              value={typeFilter}
              onChange={(e) => onChangeTypeFilter(e.target.value as "all" | StorageCategory)}
            >
              <option value="all">Type: All</option>
              <option value="documents">Documents</option>
              <option value="images">Images</option>
              <option value="videos">Videos</option>
              <option value="audio">Audio</option>
              <option value="other">Code &amp; Other</option>
            </select>
          </div>

          <label className="md-filter-chip">
            <input
              type="checkbox"
              name="drive-show-deleted"
              checked={includeArchived}
              onChange={(e) => onToggleIncludeArchived(e.target.checked)}
            />
            <AppleIcon name="trash" size={14} />
            <span>Show deleted</span>
          </label>

          {isAdmin && (
            <div className="chip-select-wrap">
              <AppleIcon name="server" size={14} />
              <select
                name="drive-server-filter"
                aria-label="Server filter"
                value={serverFilter}
                onChange={(e) =>
                  onChangeServerFilter(e.target.value as "all" | "main" | "archived_only")
                }
              >
                <option value="all">Servers: All</option>
                <option value="main">Main #2</option>
                <option value="archived_only">Archived only</option>
              </select>
            </div>
          )}
        </div>

        <div className="ios-filter-group">
          {activeFolder && (
            <div className="perm-pill-strip">
              {activeFolder.department_name && (
                <span className="ios-sub-pill">{activeFolder.department_name}</span>
              )}
              <span className="ios-sub-pill">
                Read {activeFolder.can_read ? "Yes" : "No"} · Write{" "}
                {activeFolder.can_write ? "Yes" : "No"} · Delete{" "}
                {activeFolder.can_delete ? "Yes" : "No"}
              </span>
            </div>
          )}

          <div className="ios-sort-pill">
            <div className="chip-select-wrap">
              <select
                name="drive-sort-key"
                aria-label="Sort files by"
                value={sortKey}
                onChange={(e) => onChangeSort(e.target.value as DriveSortKey)}
              >
                <option value="name">Sort: Name</option>
                <option value="updated_at">Sort: Modified</option>
                <option value="size">Sort: Size</option>
                <option value="type">Sort: Kind</option>
              </select>
            </div>
            <button
              type="button"
              className="md-icon-btn sm"
              title={sortDir === "asc" ? "Ascending" : "Descending"}
              aria-label={sortDir === "asc" ? "Sort ascending" : "Sort descending"}
              onClick={onToggleSortDir}
            >
              <AppleIcon name={sortDir === "asc" ? "arrow-up" : "arrow-down"} size={14} />
            </button>
          </div>
        </div>
      </div>

      {showSelectionBar && (
        <div className="ios-selection-bar" role="region" aria-label="Selection actions">
          <div className="ios-filter-group">
            <strong className="tabular-num">
              {selectedFiles.length} item{selectedFiles.length === 1 ? "" : "s"} selected
            </strong>
            {files.length > 0 && (
              <button type="button" className="md-btn md-btn-sm md-btn-text" onClick={onSelectAllFiles}>
                Select all ({files.length})
              </button>
            )}
          </div>

          <div className="toolbar-actions">
            {selectedFiles.length > 0 && (
              <button
                type="button"
                className="md-btn md-btn-sm md-btn-outlined"
                onClick={triggerBulkDownload}
              >
                <AppleIcon name="download" size={14} />
                <span>Download</span>
              </button>
            )}
            {mainSelected.length > 0 && (
              <button
                type="button"
                className="md-btn md-btn-sm md-btn-danger-tonal"
                onClick={() => onBulkDelete(mainSelected)}
              >
                <AppleIcon name="trash" size={14} />
                <span>Delete ({mainSelected.length})</span>
              </button>
            )}
            {archivedSelected.length > 0 && (
              <button
                type="button"
                className="md-btn md-btn-sm md-btn-tonal"
                onClick={() => onBulkRestore(archivedSelected)}
              >
                <AppleIcon name="restore" size={14} />
                <span>Restore ({archivedSelected.length})</span>
              </button>
            )}
            <button type="button" className="md-btn md-btn-sm md-btn-filled" onClick={onClearSelection}>
              Done
            </button>
          </div>
        </div>
      )}

      {loading && totalItems === 0 ? (
        <WorkspaceSkeleton viewMode={viewMode} />
      ) : totalItems === 0 ? (
        <div className="empty-state-box">
          <AppleIcon name="folder" size={40} className="muted" />
          <strong>This folder is empty</strong>
          {(isAdmin || canWriteInFolder) && (
            <div className="toolbar-actions">
              {isAdmin && (
                <button type="button" className="md-btn md-btn-outlined md-btn-sm" onClick={onNewFolder}>
                  New folder
                </button>
              )}
              {canWriteInFolder && (
                <button type="button" className="md-btn md-btn-outlined md-btn-sm" onClick={onNewTextFile}>
                  New file
                </button>
              )}
              {canWriteInFolder && (
                <button type="button" className="md-btn md-btn-filled md-btn-sm" onClick={onOpenUpload}>
                  Upload
                </button>
              )}
            </div>
          )}
        </div>
      ) : viewMode === "grid" ? (
        <div className="ios-grid">
          {visibleFolders.map((f, idx) => renderFolderCard(f, 96, idx))}

          {files.map((f, idx) => {
            const visual = fileTypeVisual(f.name, f.content_type);
            const isSel = f.id === selectedFileId || selectedSet.has(f.id);
            const menuOpen = openMenuFileId === f.id;
            const isImg = isImageExtension(f.name, f.content_type);
            const isVideo = visual.tone === "video";
            const thumbUrl = fileDownloadUrl(apiBase, f.id, preferredNodeForFile(f), token, true);

            return (
              <div
                key={`file-${f.id}`}
                className={`ios-file-item motion-stagger-item ${isSel ? "selected" : ""} ${
                  menuOpen ? "menu-open" : ""
                }`}
                style={staggerStyle(visibleFolders.length + idx)}
                onClick={(e) => handleFileClick(f, e)}
                onDoubleClick={() => onPreviewFile(f)}
              >
                <div className="ios-file-visual-slot">
                  {isImg && !failedThumbs[f.id] ? (
                    <div className="ios-media-frame">
                      <img
                        className="grid-thumb"
                        src={thumbUrl}
                        alt={f.name}
                        loading="lazy"
                        onError={() => setFailedThumbs((prev) => ({ ...prev, [f.id]: true }))}
                      />
                    </div>
                  ) : isVideo && !failedThumbs[f.id] ? (
                    <div className="ios-media-frame">
                      <video
                        className="grid-thumb"
                        src={`${thumbUrl}#t=0.5`}
                        preload="metadata"
                        muted
                        playsInline
                        onError={() => setFailedThumbs((prev) => ({ ...prev, [f.id]: true }))}
                      />
                    </div>
                  ) : (
                    <div className={`ios-doc-page tone-${visual.tone}`}>
                      <span className="material-symbols-rounded">{visual.icon}</span>
                      <span className="ios-ext-label">{visual.extLabel}</span>
                    </div>
                  )}

                  {(selectionMode || selectedSet.has(f.id)) && (
                    <span className={`ios-select-check ${selectedSet.has(f.id) ? "checked" : ""}`}>
                      {selectedSet.has(f.id) && <AppleIcon name="check" size={12} strokeWidth={2.2} />}
                    </span>
                  )}

                  {!selectionMode && !selectedSet.has(f.id) && f.deleted_from_main && (
                    <span className="ios-deleted-badge">Archived</span>
                  )}

                  <div className="file-card-menu-anchor">
                    <button
                      type="button"
                      className="ios-thumb-more"
                      title="Actions"
                      aria-label={`More actions for ${f.name}`}
                      aria-haspopup="menu"
                      aria-expanded={menuOpen}
                      onClick={(e) => {
                        e.stopPropagation();
                        if (openMenuFileId === f.id) {
                          closeMenus();
                        } else {
                          setOpenMenuFolderId(null);
                          setMenuPos(computeFloatingMenuStyle(e.currentTarget, 232, 290));
                          setOpenMenuFileId(f.id);
                        }
                      }}
                    >
                      <AppleIcon name="ellipsis" size={15} />
                    </button>
                    {menuOpen && renderFileMenu(f)}
                  </div>
                </div>

                <span className="ios-item-name" title={f.name}>
                  {f.name}
                </span>

                <span className="ios-item-sub">
                  {isAdmin && (
                    <span
                      className="ios-node-dots"
                      title={`#2 Main: ${f.on_main ? "Yes" : "No"}, #3 Standby: ${
                        f.on_standby ? "Yes" : "No"
                      }, #4 Archived: ${f.on_archived ? "Yes" : "No"}`}
                    >
                      <span className={`ios-node-dot ${f.on_main ? "on-main" : ""}`} />
                      <span className={`ios-node-dot ${f.on_standby ? "on-standby" : ""}`} />
                      <span className={`ios-node-dot ${f.on_archived ? "on-archived" : ""}`} />
                    </span>
                  )}
                  <span className="tabular-num">
                    {f.current_version > 0 ? `v${f.current_version}` : isAdmin ? "Pending" : visual.kindLabel}{" "}
                    · {formatBytes(f.size)}
                  </span>
                </span>
              </div>
            );
          })}
        </div>
      ) : (
        <div className="drive-table-wrap allow-menu">
          {visibleFolders.length > 0 && (
            <div className="ios-grid" style={{ marginBottom: 14 }}>
              {visibleFolders.map((f) => renderFolderCard(f, 68))}
            </div>
          )}

          {files.length > 0 && (
            <table className="drive-table">
              <thead>
                <tr>
                  {selectionMode && (
                    <th className="col-select-check">
                      <input
                        type="checkbox"
                        aria-label="Select all files"
                        checked={files.length > 0 && selectedFiles.length === files.length}
                        onChange={(e) => {
                          if (e.target.checked) onSelectAllFiles();
                          else onClearSelection();
                        }}
                      />
                    </th>
                  )}
                  <th>Name</th>
                  {isAdmin && <th>Servers</th>}
                  <th>Version</th>
                  <th>Modified</th>
                  <th>Size</th>
                  <th className="col-drive-actions" />
                </tr>
              </thead>
              <tbody>
                {files.map((f) => {
                  const visual = fileTypeVisual(f.name, f.content_type);
                  const isSel = f.id === selectedFileId || selectedSet.has(f.id);
                  const menuOpen = openMenuFileId === f.id;
                  return (
                    <tr
                      key={f.id}
                      className={isSel ? "selected" : ""}
                      onClick={(e) => handleFileClick(f, e)}
                      onDoubleClick={() => onPreviewFile(f)}
                    >
                      {selectionMode && (
                        <td className="col-select-check" onClick={(e) => e.stopPropagation()}>
                          <input
                            type="checkbox"
                            aria-label={`Select ${f.name}`}
                            checked={selectedSet.has(f.id)}
                            onChange={() => onToggleSelectFile(f.id)}
                          />
                        </td>
                      )}
                      <td>
                        <div className="row-file-cell">
                          <span
                            className={`material-symbols-rounded file-type-icon tone-${visual.tone} ${
                              f.deleted_from_main ? "archived-only" : ""
                            }`}
                          >
                            {visual.icon}
                          </span>
                          <div className="row-file-meta">
                            <span className="row-file-name" title={f.name}>
                              {f.name}
                            </span>
                            <span className="row-file-sub">
                              {f.folder_path || "My Drive"}
                              {f.deleted_from_main ? " · Archived only" : ""}
                            </span>
                          </div>
                        </div>
                      </td>
                      {isAdmin && (
                        <td>
                          <div className="presence-row">
                            {f.on_main ? (
                              <a
                                className="node-badge present-main"
                                href={fileDownloadUrl(apiBase, f.id, "main", token)}
                                target="_blank"
                                rel="noreferrer"
                                onClick={(e) => e.stopPropagation()}
                              >
                                #2 Main
                              </a>
                            ) : (
                              <span className="node-badge absent">#2 Main</span>
                            )}
                            {f.on_standby ? (
                              <a
                                className="node-badge present-standby"
                                href={fileDownloadUrl(apiBase, f.id, "standby", token)}
                                target="_blank"
                                rel="noreferrer"
                                onClick={(e) => e.stopPropagation()}
                              >
                                #3 Standby
                              </a>
                            ) : (
                              <span className="node-badge absent">#3 Standby</span>
                            )}
                            {f.on_archived ? (
                              <a
                                className="node-badge present-archived"
                                href={fileDownloadUrl(apiBase, f.id, "archived", token)}
                                target="_blank"
                                rel="noreferrer"
                                onClick={(e) => e.stopPropagation()}
                              >
                                #4 Archived
                              </a>
                            ) : (
                              <span className="node-badge absent">#4 Archived</span>
                            )}
                          </div>
                        </td>
                      )}
                      <td>
                        <span className={`m3-status-chip tabular-num ${f.current_version === 0 ? "warn" : ""}`}>
                          {f.current_version > 0 ? `v${f.current_version}` : "Pending"}
                        </span>
                      </td>
                      <td className="drive-muted-cell tabular-num">
                        {formatShortDate(f.updated_at || f.created_at)}
                      </td>
                      <td className="drive-muted-cell tabular-num">{formatBytes(f.size)}</td>
                      <td className="col-drive-actions">
                        <div className="drive-row-actions">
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
                              title="Versions"
                              onClick={(e) => {
                                e.stopPropagation();
                                onOpenVersions(f);
                              }}
                            >
                              <AppleIcon name="clock" size={16} />
                            </button>
                            {f.on_main
                              ? canDeleteFile(f) && (
                                  <button
                                    type="button"
                                    className="md-icon-btn sm"
                                    title="Delete"
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      onDeleteFile(f);
                                    }}
                                  >
                                    <AppleIcon name="trash" size={16} />
                                  </button>
                                )
                              : canWriteFile(f) && (
                                  <button
                                    type="button"
                                    className="md-icon-btn sm"
                                    title="Restore"
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      onRestoreFile(f);
                                    }}
                                  >
                                    <AppleIcon name="restore" size={16} />
                                  </button>
                                )}
                          </div>

                          <div className="row-menu-anchor">
                            <button
                              type="button"
                              className="md-icon-btn sm"
                              title="More actions"
                              aria-label={`More actions for ${f.name}`}
                              aria-haspopup="menu"
                              aria-expanded={menuOpen}
                              onClick={(e) => {
                                e.stopPropagation();
                                if (openMenuFileId === f.id) {
                                  closeMenus();
                                } else {
                                  setOpenMenuFolderId(null);
                                  setMenuPos(computeFloatingMenuStyle(e.currentTarget, 232, 290));
                                  setOpenMenuFileId(f.id);
                                }
                              }}
                            >
                              <AppleIcon name="ellipsis" size={16} />
                            </button>
                            {menuOpen && renderFileMenu(f)}
                          </div>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          )}
        </div>
      )}

      <div className="ios-canvas-footer">
        <strong>
          {totalItems} item{totalItems === 1 ? "" : "s"}
        </strong>
        <span>{syncSummary}</span>
      </div>
    </section>
  );
}
