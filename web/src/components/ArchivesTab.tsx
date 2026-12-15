"use client";

import React, { useEffect, useMemo, useState } from "react";
import { createPortal } from "react-dom";
import {
  computeFloatingMenuStyle,
  fileDownloadUrl,
  FileTypeTone,
  fileTypeVisual,
  formatBytes,
  formatShortDate,
  isImageExtension,
} from "@/lib/api";
import { staggerStyle } from "@/lib/motion";
import { FileRecord, TreeVersionEntry } from "@/lib/types";
import { AppleIcon } from "./AppleIcons";

type TypeFilter = "all" | "pdf" | "image" | "media" | "doc" | "other";

interface ArchivesTabProps {
  isAdmin: boolean;
  apiBase: string;
  token: string;
  files: FileRecord[];
  versions: TreeVersionEntry[];
  searchQuery: string;
  viewMode: "list" | "grid";
  canRestoreFile: (file: FileRecord) => boolean;
  onRefresh: () => void;
  onPreview: (file: FileRecord) => void;
  onOpenVersions: (file: FileRecord) => void;
  onRestore: (file: FileRecord, versionNumber?: number) => void;
}

function matchesTypeFilter(tone: FileTypeTone, filter: TypeFilter): boolean {
  if (filter === "all") return true;
  if (filter === "pdf") return tone === "pdf";
  if (filter === "image") return tone === "image";
  if (filter === "media") return tone === "video" || tone === "audio";
  if (filter === "doc") return tone === "doc" || tone === "sheet" || tone === "slide" || tone === "code";
  return tone === "archive" || tone === "binary" || tone === "default";
}

export function ArchivesTab({
  isAdmin,
  apiBase,
  token,
  files,
  versions,
  searchQuery,
  viewMode,
  canRestoreFile,
  onRefresh,
  onPreview,
  onOpenVersions,
  onRestore,
}: ArchivesTabProps) {
  const [scope, setScope] = useState<"files" | "trash" | "versions">("files");
  const [statusFilter, setStatusFilter] = useState<"all" | "deleted" | "synced">("all");
  const [typeFilter, setTypeFilter] = useState<TypeFilter>("all");
  const [selectedKey, setSelectedKey] = useState<string | null>(null);
  const [openMenuKey, setOpenMenuKey] = useState<string | null>(null);
  const [menuPos, setMenuPos] = useState<{ top: number; left: number; minWidth: number } | null>(null);
  const [failedThumbs, setFailedThumbs] = useState<Record<number, boolean>>({});

  function closeMenu() {
    setOpenMenuKey(null);
    setMenuPos(null);
  }

  function toggleMenu(key: string, triggerEl: HTMLElement, estHeight = 200) {
    if (openMenuKey === key) {
      closeMenu();
      return;
    }
    setMenuPos(computeFloatingMenuStyle(triggerEl, 232, estHeight));
    setOpenMenuKey(key);
  }

  useEffect(() => {
    if (!openMenuKey) return;
    function onDocClick(e: MouseEvent) {
      const target = e.target as HTMLElement | null;
      if (
        !target?.closest(".row-menu-anchor") &&
        !target?.closest(".file-card-menu-anchor") &&
        !target?.closest(".m3-menu")
      ) {
        closeMenu();
      }
    }
    function onKey(e: KeyboardEvent) {
      if (e.key === "Escape") closeMenu();
    }
    document.addEventListener("click", onDocClick);
    window.addEventListener("keydown", onKey);
    window.addEventListener("scroll", closeMenu, true);
    window.addEventListener("resize", closeMenu);
    return () => {
      document.removeEventListener("click", onDocClick);
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("scroll", closeMenu, true);
      window.removeEventListener("resize", closeMenu);
    };
  }, [openMenuKey]);

  const q = searchQuery.trim().toLowerCase();

  const archivedFiles = useMemo(
    () => files.filter((f) => f.on_archived || (f.deleted_from_main && f.current_version > 0)),
    [files]
  );

  const fileByPath = useMemo(() => {
    const map = new Map<string, FileRecord>();
    for (const f of files) {
      map.set(f.path, f);
    }
    return map;
  }, [files]);

  const deletedCount = useMemo(
    () => archivedFiles.filter((f) => f.deleted_from_main).length,
    [archivedFiles]
  );

  const filteredFiles = useMemo(() => {
    return archivedFiles.filter((f) => {
      if (scope === "trash") {
        if (!f.deleted_from_main) return false;
      } else {
        if (statusFilter === "deleted" && !f.deleted_from_main) return false;
        if (statusFilter === "synced" && f.deleted_from_main) return false;
      }
      const visual = fileTypeVisual(f.name, f.content_type);
      if (!matchesTypeFilter(visual.tone, typeFilter)) return false;
      if (!q) return true;
      return (
        f.name.toLowerCase().includes(q) ||
        f.path.toLowerCase().includes(q) ||
        (f.folder_path || "").toLowerCase().includes(q)
      );
    });
  }, [archivedFiles, scope, statusFilter, typeFilter, q]);

  const filteredVersions = useMemo(() => {
    const list = versions.filter((v) => {
      const rawPath = v.original_path || v.version_path;
      const lastSlash = rawPath.lastIndexOf("/");
      const fileName = lastSlash >= 0 ? rawPath.slice(lastSlash + 1) : rawPath;
      const match = v.original_path ? fileByPath.get(v.original_path) : undefined;
      const visual = fileTypeVisual(fileName, match?.content_type || "");
      if (!matchesTypeFilter(visual.tone, typeFilter)) return false;
      if (!q) return true;
      return (
        (v.original_path || "").toLowerCase().includes(q) ||
        (v.version_name || "").toLowerCase().includes(q) ||
        (v.version_path || "").toLowerCase().includes(q)
      );
    });
    return [...list].sort((a, b) => {
      const ta = Date.parse(a.mod_time || "");
      const tb = Date.parse(b.mod_time || "");
      if (!Number.isNaN(ta) && !Number.isNaN(tb) && ta !== tb) return tb - ta;
      return (b.version_number || 0) - (a.version_number || 0);
    });
  }, [versions, fileByPath, typeFilter, q]);

  const countShown = scope === "versions" ? filteredVersions.length : filteredFiles.length;

  return (
    <section className="tab-panel">
      <div className="ios-filter-bar">
        <div className="ios-filter-group">
          <div className="chip-select-wrap">
            <AppleIcon name="sort" size={14} />
            <select
              name="archive-type-filter"
              aria-label="Type filter"
              value={typeFilter}
              onChange={(e) => setTypeFilter(e.target.value as TypeFilter)}
            >
              <option value="all">Type: All</option>
              <option value="pdf">PDF</option>
              <option value="image">Images</option>
              <option value="media">Audio &amp; Video</option>
              <option value="doc">Docs &amp; Code</option>
              <option value="other">Other</option>
            </select>
          </div>

          {scope === "files" && (
            <div className="chip-select-wrap">
              <AppleIcon name="archive" size={14} />
              <select
                name="archive-status-filter"
                aria-label="Status filter"
                value={statusFilter}
                onChange={(e) => setStatusFilter(e.target.value as "all" | "deleted" | "synced")}
              >
                <option value="all">Status: All</option>
                <option value="deleted">Deleted from Main</option>
                <option value="synced">Synced</option>
              </select>
            </div>
          )}
        </div>

        <div className="ios-filter-group">
          <div className="m3-segmented" role="group" aria-label="Archive scope">
            <button
              type="button"
              className={`seg-btn ${scope === "files" ? "active" : ""}`}
              aria-pressed={scope === "files"}
              onClick={() => {
                setScope("files");
                closeMenu();
              }}
            >
              All Archived
            </button>
            <button
              type="button"
              className={`seg-btn ${scope === "trash" ? "active" : ""}`}
              aria-pressed={scope === "trash"}
              onClick={() => {
                setScope("trash");
                closeMenu();
              }}
            >
              Trash ({deletedCount})
            </button>
            {isAdmin && (
              <button
                type="button"
                className={`seg-btn ${scope === "versions" ? "active" : ""}`}
                aria-pressed={scope === "versions"}
                onClick={() => {
                  setScope("versions");
                  closeMenu();
                }}
              >
                Versions ({versions.length})
              </button>
            )}
          </div>

          <button
            type="button"
            className="md-icon-btn sm"
            title="Refresh"
            aria-label="Refresh archives"
            onClick={onRefresh}
          >
            <AppleIcon name="refresh" size={15} />
          </button>
        </div>
      </div>

      <div className="drive-info-banner">
        <span>
          {isAdmin
            ? scope === "trash"
              ? "Deleted files from #2 Main and #3 Standby are safely retained on #4 Archived for one-click restore."
              : "Server #4 keeps immutable version snapshots even after deletion from Main & Standby."
            : "Deleted files from your assigned folders can be restored here."}
        </span>
        {scope === "files" && deletedCount > 0 && (
          <button
            type="button"
            className="drive-banner-link"
            onClick={() => {
              setScope("trash");
            }}
          >
            View {deletedCount} in Trash
          </button>
        )}
      </div>

      <div key={scope} className="motion-subview-enter">
        {scope !== "versions" ? (
        filteredFiles.length === 0 ? (
          <div className="empty-state-box">
            <AppleIcon name="trash" size={38} className="muted" />
            <strong>
              {scope === "trash" ? "Trash is empty" : "No archived files match this view"}
            </strong>
            {(statusFilter !== "all" || typeFilter !== "all") && (
              <div className="toolbar-actions">
                <button
                  type="button"
                  className="md-btn md-btn-tonal md-btn-sm"
                  onClick={() => {
                    setStatusFilter("all");
                    setTypeFilter("all");
                  }}
                >
                  Clear filters
                </button>
              </div>
            )}
          </div>
        ) : viewMode === "grid" ? (
          <div className="ios-grid">
            {filteredFiles.map((f, idx) => {
              const key = `file-${f.id}`;
              const visual = fileTypeVisual(f.name, f.content_type);
              const isSel = selectedKey === key;
              const menuOpen = openMenuKey === key;
              const isImg = isImageExtension(f.name, f.content_type);
              const isVideo = visual.tone === "video";
              const archiveFallback = f.on_archived ? undefined : f.current_version;
              const thumbUrl = fileDownloadUrl(
                apiBase,
                f.id,
                "archived",
                token,
                true,
                archiveFallback
              );
              const archiveUrl = fileDownloadUrl(
                apiBase,
                f.id,
                "archived",
                token,
                false,
                archiveFallback
              );

              return (
                <div
                  key={f.id}
                  className={`ios-file-item motion-stagger-item ${isSel ? "selected" : ""} ${
                    menuOpen ? "menu-open" : ""
                  }`}
                  style={staggerStyle(idx)}
                  onClick={() => setSelectedKey(key)}
                  onDoubleClick={() => onPreview(f)}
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

                    {f.deleted_from_main && <span className="ios-deleted-badge">Deleted</span>}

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
                          toggleMenu(key, e.currentTarget, 190);
                        }}
                      >
                        <AppleIcon name="ellipsis" size={15} />
                      </button>

                      {menuOpen &&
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
                                closeMenu();
                                onPreview(f);
                              }}
                            >
                              <span className="material-symbols-rounded">visibility</span>
                              <span>Quick Look</span>
                            </button>
                            {canRestoreFile(f) && (
                              <button
                                type="button"
                                className="m3-menu-item"
                                role="menuitem"
                                onClick={() => {
                                  closeMenu();
                                  onRestore(f);
                                }}
                              >
                                <span className="material-symbols-rounded">restore</span>
                                <span>{isAdmin ? "Restore to Main & Standby" : "Restore"}</span>
                              </button>
                            )}
                            <button
                              type="button"
                              className="m3-menu-item"
                              role="menuitem"
                              onClick={() => {
                                closeMenu();
                                onOpenVersions(f);
                              }}
                            >
                              <span className="material-symbols-rounded">history</span>
                              <span>Version history</span>
                              <span className="menu-item-meta tabular-num">v{f.current_version}</span>
                            </button>
                            <a
                              className="m3-menu-item"
                              role="menuitem"
                              href={archiveUrl}
                              target="_blank"
                              rel="noreferrer"
                              onClick={closeMenu}
                            >
                              <span className="material-symbols-rounded">download</span>
                              <span>{isAdmin ? "Download from #4" : "Download"}</span>
                            </a>
                          </div>,
                          document.body
                        )}
                    </div>
                  </div>

                  <span className="ios-item-name" title={f.name}>
                    {f.name}
                  </span>
                  <span className="ios-item-sub tabular-num">
                    {f.folder_path || "My Drive"} · v{f.current_version} · {formatBytes(f.size)}
                  </span>
                </div>
              );
            })}
          </div>
        ) : (
          <div className="drive-table-wrap allow-menu">
            <table className="drive-table">
              <thead>
                <tr>
                  <th>Name</th>
                  <th>Original location</th>
                  <th>Date archived</th>
                  <th>Size</th>
                  <th className="col-drive-actions" />
                </tr>
              </thead>
              <tbody>
                {filteredFiles.map((f) => {
                  const key = `file-${f.id}`;
                  const visual = fileTypeVisual(f.name, f.content_type);
                  const isSel = selectedKey === key;
                  const menuOpen = openMenuKey === key;
                  const archiveUrl = fileDownloadUrl(
                    apiBase,
                    f.id,
                    "archived",
                    token,
                    false,
                    f.on_archived ? undefined : f.current_version
                  );

                  return (
                    <tr
                      key={f.id}
                      className={isSel ? "selected" : ""}
                      onClick={() => setSelectedKey(key)}
                      onDoubleClick={() => onPreview(f)}
                    >
                      <td>
                        <div className="row-file-cell">
                          <span
                            className={`material-symbols-rounded file-type-icon tone-${visual.tone} ${
                              f.deleted_from_main ? "archived-only" : ""
                            }`}
                          >
                            {visual.icon}
                          </span>
                          <span className="row-file-name" title={f.name}>
                            {f.name}
                          </span>
                          {f.deleted_from_main && <span className="drive-deleted-tag">Deleted</span>}
                        </div>
                      </td>
                      <td>
                        <span className="drive-loc-cell" title={f.folder_path || "My Drive"}>
                          <span className="material-symbols-rounded">folder</span>
                          <span>{f.folder_path || "My Drive"}</span>
                        </span>
                      </td>
                      <td className="drive-muted-cell tabular-num">{formatShortDate(f.updated_at)}</td>
                      <td className="drive-muted-cell tabular-num">{formatBytes(f.size)}</td>
                      <td className="col-drive-actions">
                        <div className="drive-row-actions">
                          <div className="drive-hover-actions">
                            {canRestoreFile(f) && (
                              <button
                                type="button"
                                className="md-icon-btn sm"
                                title={isAdmin ? "Restore to Main & Standby" : "Restore"}
                                onClick={(e) => {
                                  e.stopPropagation();
                                  onRestore(f);
                                }}
                              >
                                <span className="material-symbols-rounded">restore</span>
                              </button>
                            )}
                            <button
                              type="button"
                              className="md-icon-btn sm"
                              title="Version history"
                              onClick={(e) => {
                                e.stopPropagation();
                                onOpenVersions(f);
                              }}
                            >
                              <span className="material-symbols-rounded">history</span>
                            </button>
                            <a
                              className="md-icon-btn sm"
                              href={archiveUrl}
                              target="_blank"
                              rel="noreferrer"
                              title={isAdmin ? "Download from #4 Archived" : "Download"}
                              onClick={(e) => e.stopPropagation()}
                            >
                              <span className="material-symbols-rounded">download</span>
                            </a>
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
                                toggleMenu(key, e.currentTarget, 190);
                              }}
                            >
                              <span className="material-symbols-rounded">more_horiz</span>
                            </button>

                            {menuOpen &&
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
                                      closeMenu();
                                      onPreview(f);
                                    }}
                                  >
                                    <span className="material-symbols-rounded">visibility</span>
                                    <span>Quick Look</span>
                                  </button>
                                  {canRestoreFile(f) && (
                                    <button
                                      type="button"
                                      className="m3-menu-item"
                                      role="menuitem"
                                      onClick={() => {
                                        closeMenu();
                                        onRestore(f);
                                      }}
                                    >
                                      <span className="material-symbols-rounded">restore</span>
                                      <span>{isAdmin ? "Restore to Main & Standby" : "Restore"}</span>
                                    </button>
                                  )}
                                  <button
                                    type="button"
                                    className="m3-menu-item"
                                    role="menuitem"
                                    onClick={() => {
                                      closeMenu();
                                      onOpenVersions(f);
                                    }}
                                  >
                                    <span className="material-symbols-rounded">history</span>
                                    <span>Version history</span>
                                    <span className="menu-item-meta tabular-num">v{f.current_version}</span>
                                  </button>
                                  <a
                                    className="m3-menu-item"
                                    role="menuitem"
                                    href={archiveUrl}
                                    target="_blank"
                                    rel="noreferrer"
                                    onClick={closeMenu}
                                  >
                                    <span className="material-symbols-rounded">download</span>
                                    <span>{isAdmin ? "Download from #4" : "Download"}</span>
                                  </a>
                                </div>,
                                document.body
                              )}
                          </div>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )
      ) : filteredVersions.length === 0 ? (
        <div className="empty-state-box">
          <span className="material-symbols-rounded">history</span>
          <strong>No version snapshots yet</strong>
        </div>
      ) : (
        <div className="drive-table-wrap allow-menu">
          <table className="drive-table">
            <thead>
              <tr>
                <th>Name</th>
                <th>Version</th>
                <th>Original location</th>
                <th>Date saved</th>
                <th>Size</th>
                <th className="col-drive-actions" />
              </tr>
            </thead>
            <tbody>
              {filteredVersions.map((v) => {
                const key = `ver-${v.version_path}`;
                const rawPath = v.original_path || v.version_path;
                const match = v.original_path ? fileByPath.get(v.original_path) : undefined;
                const lastSlash = rawPath.lastIndexOf("/");
                const fileName = lastSlash >= 0 ? rawPath.slice(lastSlash + 1) : rawPath;
                const folderName = lastSlash >= 0 ? rawPath.slice(0, lastSlash) : "My Drive";
                const visual = fileTypeVisual(fileName, match?.content_type || "");
                const isSel = selectedKey === key;
                const menuOpen = openMenuKey === key;

                return (
                  <tr
                    key={v.version_path}
                    className={isSel ? "selected" : ""}
                    onClick={() => setSelectedKey(key)}
                    onDoubleClick={() => {
                      if (match) onPreview(match);
                    }}
                  >
                    <td>
                      <div className="row-file-cell">
                        <span className={`material-symbols-rounded file-type-icon tone-${visual.tone}`}>
                          {visual.icon}
                        </span>
                        <span className="row-file-name" title={rawPath}>
                          {fileName}
                        </span>
                      </div>
                    </td>
                    <td>
                      <span className="m3-status-chip tabular-num">v{v.version_number}</span>
                    </td>
                    <td>
                      <span className="drive-loc-cell" title={folderName}>
                        <span className="material-symbols-rounded">folder</span>
                        <span>{folderName}</span>
                      </span>
                    </td>
                    <td className="drive-muted-cell tabular-num">{formatShortDate(v.mod_time)}</td>
                    <td className="drive-muted-cell tabular-num">{formatBytes(v.size)}</td>
                    <td className="col-drive-actions">
                      <div className="drive-row-actions">
                        <div className="drive-hover-actions">
                          {match && (
                            <button
                              type="button"
                              className="md-icon-btn sm"
                              title={`Restore v${v.version_number}`}
                              onClick={(e) => {
                                e.stopPropagation();
                                onRestore(match, v.version_number);
                              }}
                            >
                              <span className="material-symbols-rounded">restore</span>
                            </button>
                          )}
                          {(match || v.url) && (
                            <a
                              className="md-icon-btn sm"
                              href={
                                match
                                  ? fileDownloadUrl(
                                      apiBase,
                                      match.id,
                                      "archived",
                                      token,
                                      false,
                                      v.version_number
                                    )
                                  : v.url
                              }
                              target="_blank"
                              rel="noreferrer"
                              title={`Download v${v.version_number}`}
                              onClick={(e) => e.stopPropagation()}
                            >
                              <span className="material-symbols-rounded">download</span>
                            </a>
                          )}
                        </div>

                        <div className="row-menu-anchor">
                          <button
                            type="button"
                            className="md-icon-btn sm"
                            title="More actions"
                            aria-label={`More actions for ${fileName}`}
                            aria-haspopup="menu"
                            aria-expanded={menuOpen}
                            onClick={(e) => {
                              e.stopPropagation();
                              toggleMenu(key, e.currentTarget, 160);
                            }}
                          >
                            <span className="material-symbols-rounded">more_horiz</span>
                          </button>

                          {menuOpen &&
                            menuPos &&
                            typeof document !== "undefined" &&
                            createPortal(
                              <div
                                className="m3-menu floating-fixed"
                                style={menuPos}
                                role="menu"
                                onClick={(e) => e.stopPropagation()}
                              >
                                {match && (
                                  <button
                                    type="button"
                                    className="m3-menu-item"
                                    role="menuitem"
                                    onClick={() => {
                                      closeMenu();
                                      onPreview(match);
                                    }}
                                  >
                                    <span className="material-symbols-rounded">visibility</span>
                                    <span>Quick Look</span>
                                  </button>
                                )}
                                {match && (
                                  <button
                                    type="button"
                                    className="m3-menu-item"
                                    role="menuitem"
                                    onClick={() => {
                                      closeMenu();
                                      onRestore(match, v.version_number);
                                    }}
                                  >
                                    <span className="material-symbols-rounded">restore</span>
                                    <span>Restore v{v.version_number}</span>
                                  </button>
                                )}
                                {(match || v.url) && (
                                  <a
                                    className="m3-menu-item"
                                    role="menuitem"
                                    href={
                                      match
                                        ? fileDownloadUrl(
                                            apiBase,
                                            match.id,
                                            "archived",
                                            token,
                                            false,
                                            v.version_number
                                          )
                                        : v.url
                                    }
                                    target="_blank"
                                    rel="noreferrer"
                                    onClick={closeMenu}
                                  >
                                    <span className="material-symbols-rounded">download</span>
                                    <span>Download v{v.version_number}</span>
                                  </a>
                                )}
                              </div>,
                              document.body
                            )}
                        </div>
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
      </div>

      <div className="ios-canvas-footer">
        <strong>
          {countShown} {scope === "versions" ? "snapshot" : scope === "trash" ? "deleted item" : "archived item"}
          {countShown === 1 ? "" : "s"}
        </strong>
        <span>{isAdmin ? "Preserved on Server #4" : "Archived backup"}</span>
      </div>
    </section>
  );
}
