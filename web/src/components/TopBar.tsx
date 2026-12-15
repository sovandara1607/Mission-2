"use client";

import React, { useEffect, useRef } from "react";
import { ServerSummaryItem } from "@/lib/api";
import { TabKey, User } from "@/lib/types";
import { AppleIcon } from "./AppleIcons";

interface TopBarProps {
  user: User;
  isAdmin: boolean;
  activeTab: TabKey;
  selectedFolder: string;
  onSelectFolder: (folder: string) => void;
  canGoBack: boolean;
  canGoForward: boolean;
  onGoBack: () => void;
  onGoForward: () => void;
  sidebarCollapsed: boolean;
  onShowSidebar: () => void;
  viewMode: "list" | "grid";
  onChangeViewMode: (mode: "list" | "grid") => void;
  inspectorOpen: boolean;
  onToggleInspector: () => void;
  selectionMode: boolean;
  selectedCount: number;
  onToggleSelectionMode: () => void;
  canWriteCurrentFolder: boolean;
  onNewFolder: () => void;
  onNewTextFile: () => void;
  onOpenUpload: () => void;
  searchQuery: string;
  onSearchChange: (q: string) => void;
  searchOpen: boolean;
  onSetSearchOpen: (open: boolean) => void;
  syncing: boolean;
  onSync: () => void;
  theme: "light" | "dark";
  onToggleTheme: () => void;
  openPopover: "cluster" | "account" | null;
  setOpenPopover: (p: "cluster" | "account" | null) => void;
  clusterItems: ServerSummaryItem[];
  onLogout: () => void;
  scrolled?: boolean;
}

const TAB_TITLES: Record<TabKey, string> = {
  recents: "Recents",
  shared: "Shared",
  files: "My Drive",
  archive: "Archives & Trash",
  storage: "Storage",
  cluster: "Cluster",
};

export function TopBar({
  user,
  isAdmin,
  activeTab,
  selectedFolder,
  onSelectFolder,
  canGoBack,
  canGoForward,
  onGoBack,
  onGoForward,
  sidebarCollapsed,
  onShowSidebar,
  viewMode,
  onChangeViewMode,
  inspectorOpen,
  onToggleInspector,
  selectionMode,
  selectedCount,
  onToggleSelectionMode,
  canWriteCurrentFolder,
  onNewFolder,
  onNewTextFile,
  onOpenUpload,
  searchQuery,
  onSearchChange,
  searchOpen,
  onSetSearchOpen,
  syncing,
  onSync,
  theme,
  onToggleTheme,
  openPopover,
  setOpenPopover,
  clusterItems,
  onLogout,
  scrolled = false,
}: TopBarProps) {
  const searchInputRef = useRef<HTMLInputElement | null>(null);
  const segs = activeTab === "files" && selectedFolder ? selectedFolder.split("/") : [];
  const showSearchInput = searchOpen || searchQuery.length > 0;
  const searchable =
    activeTab === "files" ||
    activeTab === "recents" ||
    activeTab === "shared" ||
    activeTab === "archive";
  const inspectable =
    activeTab === "files" || activeTab === "recents" || activeTab === "storage";
  const viewSwitchable = activeTab === "files" || activeTab === "archive";
  const initials = (user.full_name || user.username || "U").trim().charAt(0).toUpperCase();
  const onlineCount = clusterItems.filter((i) => i.ok).length;

  useEffect(() => {
    if (searchOpen) {
      searchInputRef.current?.focus();
    }
  }, [searchOpen]);

  return (
    <header className={`ios-toolbar ${scrolled ? "scrolled" : ""}`}>
      <div className="ios-toolbar-left">
        <button
          type="button"
          className={`ios-pill-single ${sidebarCollapsed ? "" : "mobile-sidebar-trigger"}`}
          title="Show sidebar"
          aria-label="Show sidebar"
          onClick={(e) => {
            e.stopPropagation();
            onShowSidebar();
          }}
        >
          <AppleIcon name="sidebar" size={17} />
        </button>

        <div className="ios-pill-group">
          <button
            type="button"
            className="ios-pill-btn"
            title="Back"
            aria-label="Back"
            disabled={!canGoBack}
            onClick={onGoBack}
          >
            <AppleIcon name="chevron-left" size={17} />
          </button>
          <button
            type="button"
            className="ios-pill-btn"
            title="Forward"
            aria-label="Forward"
            disabled={!canGoForward}
            onClick={onGoForward}
          >
            <AppleIcon name="chevron-right" size={17} />
          </button>
        </div>

        <div className="ios-title-crumbs">
          {activeTab === "files" && segs.length > 0 ? (
            <>
              <button
                type="button"
                className="ios-crumb-btn"
                onClick={() => onSelectFolder("")}
              >
                My Drive
              </button>
              {segs.map((seg, idx) => {
                const acc = segs.slice(0, idx + 1).join("/");
                const isLast = idx === segs.length - 1;
                return (
                  <React.Fragment key={acc}>
                    <AppleIcon name="chevron-right" size={14} className="ios-crumb-sep" />
                    {isLast ? (
                      <h1 className="ios-workspace-title">{seg}</h1>
                    ) : (
                      <button
                        type="button"
                        className="ios-crumb-btn"
                        onClick={() => onSelectFolder(acc)}
                      >
                        {seg}
                      </button>
                    )}
                  </React.Fragment>
                );
              })}
            </>
          ) : (
            <h1 className="ios-workspace-title">{TAB_TITLES[activeTab]}</h1>
          )}
        </div>
      </div>

      <div className="ios-toolbar-right">
        {activeTab === "files" && (
          <>
            <button
              type="button"
              className={`ios-pill-text ${selectionMode ? "accent-active" : ""}`}
              title={selectionMode ? "Done selecting" : "Select files"}
              aria-pressed={selectionMode}
              onClick={onToggleSelectionMode}
            >
              <span>
                {selectionMode
                  ? selectedCount > 0
                    ? `Done (${selectedCount})`
                    : "Done"
                  : "Select"}
              </span>
            </button>

            {canWriteCurrentFolder && (
              <button
                type="button"
                className="ios-pill-text"
                title="Upload files (⌘U)"
                aria-label="Upload files"
                onClick={onOpenUpload}
              >
                <AppleIcon name="upload" size={16} />
                <span className="ios-pill-label-hide-sm">Upload</span>
              </button>
            )}

            {(isAdmin || canWriteCurrentFolder) && (
              <div className="ios-pill-group">
                {isAdmin && (
                  <button
                    type="button"
                    className="ios-pill-btn"
                    title="New folder (⌘⇧N)"
                    aria-label="New folder"
                    onClick={onNewFolder}
                  >
                    <AppleIcon name="folder-plus" size={17} />
                  </button>
                )}
                {canWriteCurrentFolder && (
                  <button
                    type="button"
                    className="ios-pill-btn"
                    title="New file"
                    aria-label="New file"
                    onClick={onNewTextFile}
                  >
                    <AppleIcon name="doc-plus" size={17} />
                  </button>
                )}
              </div>
            )}
          </>
        )}

        {(viewSwitchable || inspectable) && (
          <div className="ios-pill-group" role="group" aria-label="View controls">
            {viewSwitchable && (
              <>
                <button
                  type="button"
                  className={`ios-pill-btn ${viewMode === "list" ? "active" : ""}`}
                  title="List view"
                  aria-label="List"
                  aria-pressed={viewMode === "list"}
                  onClick={() => onChangeViewMode("list")}
                >
                  <AppleIcon name="list" size={17} />
                </button>
                <button
                  type="button"
                  className={`ios-pill-btn ${viewMode === "grid" ? "active" : ""}`}
                  title="Grid view"
                  aria-label="Grid"
                  aria-pressed={viewMode === "grid"}
                  onClick={() => onChangeViewMode("grid")}
                >
                  <AppleIcon name="grid" size={17} />
                </button>
              </>
            )}
            {inspectable && (
              <button
                type="button"
                className={`ios-pill-btn ${inspectorOpen ? "accent-active" : ""}`}
                title="Details"
                aria-label="Details"
                aria-pressed={inspectorOpen}
                onClick={onToggleInspector}
              >
                <AppleIcon name="info" size={17} />
              </button>
            )}
          </div>
        )}

        {isAdmin && (
          <button
            type="button"
            className="ios-pill-primary"
            title="Sync all 3 servers"
            disabled={syncing}
            onClick={onSync}
          >
            <AppleIcon name="sync" size={16} className={syncing ? "spinning" : ""} />
            <span className="ios-pill-label-hide-sm">Sync</span>
          </button>
        )}

        {searchable &&
          (showSearchInput ? (
            <div className="ios-search-pill">
              <AppleIcon name="search" size={15} className="muted" />
              <input
                ref={searchInputRef}
                type="search"
                name="search-files"
                placeholder="Search (⌘K)"
                aria-label="Search files"
                autoComplete="off"
                value={searchQuery}
                onChange={(e) => onSearchChange(e.target.value)}
              />
              <button
                type="button"
                className="md-icon-btn sm"
                title="Close search"
                aria-label="Close search"
                onClick={() => {
                  onSearchChange("");
                  onSetSearchOpen(false);
                }}
              >
                <AppleIcon name="close" size={15} />
              </button>
            </div>
          ) : (
            <button
              type="button"
              className="ios-pill-single"
              title="Search files (⌘K)"
              aria-label="Search files"
              onClick={() => onSetSearchOpen(true)}
            >
              <AppleIcon name="search" size={17} />
            </button>
          ))}

        {sidebarCollapsed && (
          <div className="popover-anchor">
            <button
              type="button"
              className="ios-pill-single"
              title="Account & Settings"
              aria-label="Account and cluster options"
              onClick={(e) => {
                e.stopPropagation();
                setOpenPopover(openPopover === "cluster" ? null : "cluster");
              }}
            >
              <AppleIcon name="ellipsis" size={17} />
            </button>

            {openPopover === "cluster" && (
              <div className="m3-popover align-right account-popover" onClick={(e) => e.stopPropagation()}>
                <div className="account-pop-head">
                  <div className="ios-avatar">
                    <span>{initials}</span>
                  </div>
                  <div className="account-pop-meta">
                    <strong>{user.full_name || user.username}</strong>
                    <span className="body-small muted">
                      {isAdmin
                        ? `${user.username} · ${onlineCount}/${clusterItems.length} Online`
                        : `${user.username} · ${user.department_name || "Member"}`}
                    </span>
                  </div>
                </div>
                <div className="popover-divider" />
                <button type="button" className="m3-menu-item" onClick={onToggleTheme}>
                  <AppleIcon name={theme === "dark" ? "sun" : "moon"} size={17} />
                  <span>{theme === "dark" ? "Light appearance" : "Dark appearance"}</span>
                </button>
                <button type="button" className="m3-menu-item danger" onClick={onLogout}>
                  <AppleIcon name="signout" size={17} />
                  <span>Sign out</span>
                </button>
              </div>
            )}
          </div>
        )}
      </div>
    </header>
  );
}
