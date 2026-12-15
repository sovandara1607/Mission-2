"use client";

import React, { useState } from "react";
import { formatBytes, ServerSummaryItem, StorageCategorySummary } from "@/lib/api";
import { MOTION, usePresence } from "@/lib/motion";
import { TabKey, User } from "@/lib/types";
import { AppleIcon } from "./AppleIcons";
import { Collapsible } from "./Motion";

interface SidebarProps {
  user: User;
  isAdmin: boolean;
  activeTab: TabKey;
  onSelectTab: (tab: TabKey) => void;
  collapsed: boolean;
  mobileOpen: boolean;
  onHideSidebar: () => void;
  openPopover: "cluster" | "account" | null;
  setOpenPopover: (p: "cluster" | "account" | null) => void;
  clusterItems: ServerSummaryItem[];
  pendingSyncCount: number;
  deletedCount: number;
  storageSummary: {
    totalBytes: number;
    activeCount: number;
    categories: StorageCategorySummary[];
  };
  theme: "light" | "dark";
  onToggleTheme: () => void;
  onLogout: () => void;
}

const DOT_COLORS = ["blue", "orange", "green", "purple", "gray"] as const;

export function Sidebar({
  user,
  isAdmin,
  activeTab,
  onSelectTab,
  collapsed,
  mobileOpen,
  onHideSidebar,
  openPopover,
  setOpenPopover,
  clusterItems,
  pendingSyncCount,
  deletedCount,
  storageSummary,
  theme,
  onToggleTheme,
  onLogout,
}: SidebarProps) {
  const [locationsOpen, setLocationsOpen] = useState(true);
  const [serversOpen, setServersOpen] = useState(true);
  const { mounted: accountPopMounted, state: accountPopState } = usePresence(
    openPopover === "account",
    MOTION.duration.fast
  );

  const initials = (user.full_name || user.username || "U").trim().charAt(0).toUpperCase();
  const onlineCount = clusterItems.filter((i) => i.ok).length;
  const allOnline = clusterItems.length > 0 && onlineCount === clusterItems.length;
  const serverNodes = clusterItems.slice(1);

  return (
    <aside
      className={`ios-sidebar ${collapsed ? "collapsed" : ""} ${mobileOpen ? "open" : ""}`}
      aria-label="Sidebar"
    >
      <div className="ios-sidebar-head">
        <div className="ios-sidebar-brand">
          <img src="/logo.svg" alt="SyncDrive" className="brand-logo" />
          <span className="ios-sidebar-brand-name">SyncDrive</span>
        </div>

        <div className="ios-pill-group">
          <button
            type="button"
            className={`ios-pill-btn ${openPopover === "account" ? "active" : ""}`}
            title="Account & Settings"
            aria-label="Account and settings"
            aria-expanded={openPopover === "account"}
            onClick={(e) => {
              e.stopPropagation();
              setOpenPopover(openPopover === "account" ? null : "account");
            }}
          >
            <AppleIcon name="ellipsis" size={17} />
          </button>

          <button
            type="button"
            className="ios-pill-btn"
            title="Hide sidebar"
            aria-label="Hide sidebar"
            onClick={onHideSidebar}
          >
            <AppleIcon name="sidebar" size={17} />
          </button>
        </div>

        {accountPopMounted && (
          <div
            className="m3-popover ios-sidebar-popover account-popover"
            data-state={accountPopState}
            onClick={(e) => e.stopPropagation()}
          >
            <div className="account-pop-head">
              <div className="ios-avatar">
                <span>{initials}</span>
              </div>
              <div className="account-pop-meta">
                <strong>{user.full_name || user.username}</strong>
                <span className="body-small muted">
                  {user.username} · {user.department_name || "No Dept"}
                </span>
                <span className="m3-role-chip">{user.role}</span>
              </div>
            </div>

            <div className="popover-divider" />

            {isAdmin && (
              <button
                type="button"
                className="m3-menu-item ios-pop-cluster-row"
                onClick={() => {
                  setOpenPopover(null);
                  onSelectTab("cluster");
                }}
              >
                <span className={`ios-dot ${allOnline ? "green" : "red"}`} />
                <span>Cluster</span>
                <span className="menu-item-meta tabular-num">
                  {clusterItems.length ? `${onlineCount}/${clusterItems.length} Online` : "Offline"}
                </span>
              </button>
            )}

            <div className="ios-pop-shortcut-hint">
              <span>⌘K Search · ⌘U Upload{isAdmin ? " · ⌘⇧N Folder" : ""}</span>
            </div>

            <div className="popover-divider" />

            <button
              type="button"
              className="m3-menu-item"
              onClick={() => {
                onToggleTheme();
              }}
            >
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

      <div className="ios-sidebar-scroll">
        <nav aria-label="Workspace navigation">
          <div className="ios-nav-section">
            <button
              type="button"
              className={`ios-nav-item ${activeTab === "recents" ? "active" : ""}`}
              title="Recents"
              onClick={() => onSelectTab("recents")}
            >
              <span className="ios-nav-left">
                <AppleIcon name="clock" size={18} />
                <span className="ios-nav-label">Recents</span>
              </span>
            </button>

            <button
              type="button"
              className={`ios-nav-item ${activeTab === "shared" ? "active" : ""}`}
              title="Shared & Permissions"
              onClick={() => onSelectTab("shared")}
            >
              <span className="ios-nav-left">
                <AppleIcon name="people" size={18} />
                <span className="ios-nav-label">Shared</span>
              </span>
            </button>

            {isAdmin && (
              <button
                type="button"
                className={`ios-nav-item ${activeTab === "cluster" ? "active" : ""}`}
                title="Cluster"
                onClick={() => onSelectTab("cluster")}
              >
                <span className="ios-nav-left">
                  <AppleIcon name="server" size={18} />
                  <span className="ios-nav-label">Cluster</span>
                </span>
                {pendingSyncCount > 0 && (
                  <span className="ios-nav-badge warn tabular-num">{pendingSyncCount}</span>
                )}
              </button>
            )}
          </div>

          <div className="ios-nav-divider" />

          <button
            type="button"
            className={`ios-nav-group-btn ${locationsOpen ? "" : "collapsed"}`}
            aria-expanded={locationsOpen}
            onClick={() => setLocationsOpen((v) => !v)}
          >
            <span>Locations</span>
            <AppleIcon name="chevron-down" size={15} className="ios-group-chevron" />
          </button>

          <Collapsible open={locationsOpen}>
            <div className="ios-nav-section">
              <button
                type="button"
                className={`ios-nav-item ${activeTab === "files" ? "active" : ""}`}
                title="My Drive"
                onClick={() => onSelectTab("files")}
              >
                <span className="ios-nav-left">
                  <AppleIcon name="cloud" size={18} />
                  <span className="ios-nav-label">My Drive</span>
                </span>
              </button>

              <button
                type="button"
                className={`ios-nav-item ${activeTab === "archive" ? "active" : ""}`}
                title="Archives & Trash"
                onClick={() => onSelectTab("archive")}
              >
                <span className="ios-nav-left">
                  <AppleIcon name="trash" size={18} />
                  <span className="ios-nav-label">Archives &amp; Trash</span>
                </span>
                {deletedCount > 0 && (
                  <span className="ios-nav-badge tabular-num">{deletedCount}</span>
                )}
              </button>

              {isAdmin && (
                <button
                  type="button"
                  className={`ios-nav-item ${activeTab === "storage" ? "active" : ""}`}
                  title="Storage Management"
                  onClick={() => onSelectTab("storage")}
                >
                  <span className="ios-nav-left">
                    <AppleIcon name="hard-drive" size={18} />
                    <span className="ios-nav-label">Storage</span>
                  </span>
                </button>
              )}
            </div>
          </Collapsible>

          {isAdmin && (
            <>
              <div className="ios-nav-divider" />

              <button
                type="button"
                className={`ios-nav-group-btn ${serversOpen ? "" : "collapsed"}`}
                aria-expanded={serversOpen}
                onClick={() => setServersOpen((v) => !v)}
              >
                <span>Servers</span>
                <AppleIcon name="chevron-down" size={15} className="ios-group-chevron" />
              </button>

              <Collapsible open={serversOpen}>
                <div className="ios-nav-section">
                  {serverNodes.length ? (
                    serverNodes.map((it, idx) => {
                      const dotColor = it.ok ? DOT_COLORS[idx % DOT_COLORS.length] : "red";
                      const targetTab: TabKey =
                        idx === 0 ? "files" : idx === 2 ? "archive" : "cluster";
                      const showMeta = it.meta.includes("file");
                      return (
                        <button
                          key={it.label}
                          type="button"
                          className="ios-nav-item"
                          onClick={() => onSelectTab(targetTab)}
                        >
                          <span className="ios-nav-left">
                            <span className={`ios-dot ${dotColor}`} />
                            <span className="ios-nav-label">{it.label}</span>
                          </span>
                          {showMeta && <span className="ios-nav-meta tabular-num">{it.meta}</span>}
                        </button>
                      );
                    })
                  ) : (
                    <div className="ios-nav-meta" style={{ padding: "6px 10px" }}>
                      Checking nodes...
                    </div>
                  )}
                </div>
              </Collapsible>
            </>
          )}
        </nav>
      </div>

      <div className="ios-sidebar-footer">
        {isAdmin && (
          <button
            type="button"
            className={`ios-sidebar-storage ${activeTab === "storage" ? "active" : ""}`}
            onClick={() => onSelectTab("storage")}
            title="Open Storage Management"
          >
            <div className="ios-sidebar-storage-top">
              <span>Storage</span>
              <strong className="tabular-num">{formatBytes(storageSummary.totalBytes)}</strong>
            </div>
            <div className="ios-storage-bar" aria-hidden="true">
              {storageSummary.totalBytes > 0 ? (
                storageSummary.categories
                  .filter((c) => c.bytes > 0)
                  .map((c) => (
                    <div
                      key={c.key}
                      className={`ios-storage-seg ios-storage-seg-${c.key}`}
                      style={{ width: `${Math.max(4, c.pct)}%` }}
                    />
                  ))
              ) : (
                <div className="ios-storage-seg-empty" />
              )}
            </div>
            <div className="ios-sidebar-storage-sub tabular-num">
              {storageSummary.activeCount} file{storageSummary.activeCount === 1 ? "" : "s"} ·
              Protected on #4
            </div>
          </button>
        )}

        <div className="ios-sidebar-status">
          {isAdmin ? (
            <span className="ios-cluster-mini-left">
              <span className={`ios-dot ${allOnline ? "green" : "red"}`} />
              <span>
                {clusterItems.length ? `${onlineCount}/${clusterItems.length} Online` : "Offline"}
              </span>
            </span>
          ) : (
            <span>{user.department_name || "Member"}</span>
          )}
          <span>{user.username}</span>
        </div>
      </div>
    </aside>
  );
}
