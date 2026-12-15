"use client";

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  apiFetch,
  buildClusterSummaryItems,
  computeStorageBreakdown,
  DEFAULT_API_BASE,
  fileExtension,
  fileTypeVisual,
  preferredNodeForFile,
  resolveApiBase,
  storageCategoryForFile,
  uploadFileWithProgress,
} from "@/lib/api";
import {
  ClusterHealth,
  CompareResult,
  Department,
  DriveSortKey,
  FileRecord,
  FileVersion,
  Folder,
  FolderPermission,
  SortDir,
  StorageCategory,
  SyncLog,
  SyncReport,
  SyncSchedule,
  TabKey,
  UploadTask,
  User,
} from "@/lib/types";
import { MOTION, usePresence } from "@/lib/motion";
import { AppleIcon } from "./AppleIcons";
import { ArchivesTab } from "./ArchivesTab";
import { ClusterTab } from "./ClusterTab";
import { DriveTab } from "./DriveTab";
import { InspectorDrawer } from "./InspectorDrawer";
import { LoginView } from "./LoginView";
import {
  ConfirmModal,
  ConfirmState,
  DeptModal,
  FolderModal,
  PermModal,
  ScheduleModal,
  TextFileModal,
  UploadModal,
  UserModal,
  VersionsModal,
} from "./Modals";
import { PreviewModal, PreviewSource } from "./PreviewModal";
import { RecentsTab } from "./RecentsTab";
import { SharedTab } from "./SharedTab";
import { Sidebar } from "./Sidebar";
import { StorageTab } from "./StorageTab";
import { TopBar } from "./TopBar";
import { UploadManager } from "./UploadManager";

interface NavEntry {
  tab: TabKey;
  folder: string;
}

export function SyncDriveApp() {
  const [apiBase, setApiBase] = useState(DEFAULT_API_BASE);
  const [token, setToken] = useState("");
  const [user, setUser] = useState<User | null>(null);
  const [booting, setBooting] = useState(true);

  const [theme, setTheme] = useState<"light" | "dark">("light");
  const [viewMode, setViewMode] = useState<"list" | "grid">("grid");
  const [activeTab, setActiveTab] = useState<TabKey>("files");
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const [openPopover, setOpenPopover] = useState<"cluster" | "account" | null>(null);

  const [health, setHealth] = useState<ClusterHealth | null>(null);
  const [folders, setFolders] = useState<Folder[]>([]);
  const [files, setFiles] = useState<FileRecord[]>([]);
  const [allWorkspaceFiles, setAllWorkspaceFiles] = useState<FileRecord[]>([]);
  const [departments, setDepartments] = useState<Department[]>([]);
  const [users, setUsers] = useState<User[]>([]);
  const [schedules, setSchedules] = useState<SyncSchedule[]>([]);
  const [comparison, setComparison] = useState<CompareResult | null>(null);
  const [logs, setLogs] = useState<SyncLog[]>([]);
  const [permFolderId, setPermFolderId] = useState<number | "">("");
  const [folderPerms, setFolderPerms] = useState<FolderPermission[]>([]);
  const [sharedInitialSection, setSharedInitialSection] = useState<"folders" | "manage">("folders");

  const [selectedFolder, setSelectedFolder] = useState("");
  const [selectedFileId, setSelectedFileId] = useState<number | null>(null);
  const [selectionMode, setSelectionMode] = useState(false);
  const [selectedFileIds, setSelectedFileIds] = useState<number[]>([]);
  const [inspectorOpen, setInspectorOpen] = useState(false);
  const [inspectorVersions, setInspectorVersions] = useState<FileVersion[]>([]);

  const [navState, setNavState] = useState<{ history: NavEntry[]; index: number }>({
    history: [{ tab: "files", folder: "" }],
    index: 0,
  });

  const [searchQuery, setSearchQuery] = useState("");
  const [debouncedSearch, setDebouncedSearch] = useState("");
  const [searchOpen, setSearchOpen] = useState(false);
  const [includeArchived, setIncludeArchived] = useState(false);
  const [serverFilter, setServerFilter] = useState<"all" | "main" | "archived_only">("all");
  const [typeFilter, setTypeFilter] = useState<"all" | StorageCategory>("all");
  const [sortKey, setSortKey] = useState<DriveSortKey>("name");
  const [sortDir, setSortDir] = useState<SortDir>("asc");
  const [syncing, setSyncing] = useState(false);

  const [uploadTasks, setUploadTasks] = useState<UploadTask[]>([]);

  const [toastMsg, setToastMsg] = useState<{ text: string; error: boolean } | null>(null);
  const toastTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const lastToastRef = useRef<{ text: string; error: boolean } | null>(null);
  if (toastMsg) {
    lastToastRef.current = toastMsg;
  }
  const { mounted: toastMounted, state: toastState } = usePresence(
    Boolean(toastMsg),
    MOTION.duration.base
  );

  const [workspaceLoading, setWorkspaceLoading] = useState(false);
  const [workspaceScrolled, setWorkspaceScrolled] = useState(false);

  // Modals & Preview
  const [uploadOpen, setUploadOpen] = useState(false);
  const [uploadInitial, setUploadInitial] = useState<File[]>([]);
  const [folderModalOpen, setFolderModalOpen] = useState(false);
  const [textFileModal, setTextFileModal] = useState<{ open: boolean; editFile: FileRecord | null }>({
    open: false,
    editFile: null,
  });
  const [scheduleModal, setScheduleModal] = useState<{
    open: boolean;
    existing: SyncSchedule | null;
  }>({ open: false, existing: null });
  const [permModalOpen, setPermModalOpen] = useState(false);
  const [userModalOpen, setUserModalOpen] = useState(false);
  const [deptModalOpen, setDeptModalOpen] = useState(false);
  const [versionsModal, setVersionsModal] = useState<{
    open: boolean;
    file: FileRecord | null;
    versions: FileVersion[];
  }>({ open: false, file: null, versions: [] });
  const [confirmState, setConfirmState] = useState<ConfirmState | null>(null);
  const [previewSource, setPreviewSource] = useState<PreviewSource | null>(null);

  const [dragActive, setDragActive] = useState(false);
  const dragDepthRef = useRef(0);
  const { mounted: dragMounted, state: dragState } = usePresence(
    dragActive,
    MOTION.duration.fast
  );

  const notify = useCallback((text: string, error = false) => {
    setToastMsg({ text, error });
    if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
    toastTimerRef.current = setTimeout(() => setToastMsg(null), 4000);
  }, []);

  const logout = useCallback(() => {
    localStorage.removeItem("onesync_token");
    setToken("");
    setUser(null);
    setSelectedFileId(null);
    setSelectedFileIds([]);
    setSelectionMode(false);
    setSelectedFolder("");
    setOpenPopover(null);
    setPreviewSource(null);
    setUploadTasks([]);
    setNavState({ history: [{ tab: "files", folder: "" }], index: 0 });
  }, []);

  const request = useCallback(
    <T,>(path: string, options: RequestInit = {}, overrideToken?: string) =>
      apiFetch<T>(apiBase, path, overrideToken ?? token, options, logout),
    [apiBase, token, logout]
  );

  useEffect(() => {
    const t = setTimeout(() => setDebouncedSearch(searchQuery), 150);
    return () => clearTimeout(t);
  }, [searchQuery]);

  // Initialize theme, view mode, sidebar collapse state, API base, and saved token
  useEffect(() => {
    const savedTheme = localStorage.getItem("onesync_theme") === "dark" ? "dark" : "light";
    setTheme(savedTheme);
    document.documentElement.setAttribute("data-theme", savedTheme);

    const savedView = localStorage.getItem("onesync_view") === "list" ? "list" : "grid";
    setViewMode(savedView);

    const savedCollapsed = localStorage.getItem("syncdrive_sidebar_collapsed") === "true";
    setSidebarCollapsed(savedCollapsed);

    const savedTok = localStorage.getItem("onesync_token") || "";
    setToken(savedTok);

    (async () => {
      const resolved = await resolveApiBase();
      setApiBase(resolved);
      if (savedTok) {
        try {
          const me = await apiFetch<User>(resolved, "/api/auth/me", savedTok, {}, logout);
          setUser(me);
        } catch {
          localStorage.removeItem("onesync_token");
          setToken("");
        }
      }
      setBooting(false);
    })();
  }, [logout]);

  const toggleTheme = () => {
    const next = theme === "dark" ? "light" : "dark";
    setTheme(next);
    document.documentElement.setAttribute("data-theme", next);
    localStorage.setItem("onesync_theme", next);
  };

  const changeViewMode = (mode: "list" | "grid") => {
    setViewMode(mode);
    localStorage.setItem("onesync_view", mode);
  };

  const setDesktopSidebarCollapsed = (next: boolean) => {
    setSidebarCollapsed(next);
    localStorage.setItem("syncdrive_sidebar_collapsed", String(next));
  };

  // Close popovers on outside click
  useEffect(() => {
    function onDocClick(e: MouseEvent) {
      const target = e.target as HTMLElement | null;
      if (!target?.closest(".popover-anchor") && !target?.closest(".ios-sidebar-head")) {
        setOpenPopover(null);
      }
      if (!target?.closest(".ios-sidebar") && !target?.closest(".mobile-sidebar-trigger")) {
        setMobileNavOpen(false);
      }
    }
    document.addEventListener("click", onDocClick);
    return () => document.removeEventListener("click", onDocClick);
  }, []);

  const refreshHealth = useCallback(async () => {
    if (user?.role !== "admin") return;
    try {
      const h = await request<ClusterHealth>("/health");
      setHealth(h);
    } catch {
      setHealth(null);
    }
  }, [request, user]);

  const refreshFoldersAndFiles = useCallback(async () => {
    const [fldList, fileList, allFilesList] = await Promise.all([
      request<Folder[]>("/api/folders"),
      request<FileRecord[]>(
        `/api/files?${new URLSearchParams({
          ...(selectedFolder ? { folder: selectedFolder } : {}),
          include_archived: includeArchived ? "true" : "false",
        }).toString()}`
      ),
      request<FileRecord[]>("/api/files?include_archived=true"),
    ]);
    setFolders(fldList);
    setFiles(fileList);
    setAllWorkspaceFiles(allFilesList);
    setPermFolderId((prev) => {
      if (prev && fldList.some((f) => f.id === prev)) return prev;
      return fldList[0]?.id ?? "";
    });
  }, [request, selectedFolder, includeArchived]);

  const refreshDepartments = useCallback(async () => {
    const depts = await request<Department[]>("/api/departments");
    setDepartments(depts);
  }, [request]);

  const refreshUsers = useCallback(async () => {
    const uList = await request<User[]>("/api/users");
    setUsers(uList);
  }, [request]);

  const refreshArchives = useCallback(async () => {
    if (user?.role === "admin") {
      const [archFiles, comp] = await Promise.all([
        request<FileRecord[]>("/api/files?include_archived=true"),
        request<CompareResult>("/api/nodes/trees"),
      ]);
      setAllWorkspaceFiles(archFiles);
      setComparison(comp);
      return;
    }
    const archFiles = await request<FileRecord[]>("/api/files?include_archived=true");
    setAllWorkspaceFiles(archFiles);
    setComparison(null);
  }, [request, user]);

  const refreshCluster = useCallback(async () => {
    const [, comp, logRows, sc] = await Promise.all([
      refreshHealth(),
      request<CompareResult>("/api/nodes/trees"),
      request<SyncLog[]>("/api/logs?limit=25"),
      request<SyncSchedule[]>("/api/schedules"),
    ]);
    setComparison(comp);
    setLogs(logRows);
    setSchedules(sc);
  }, [refreshHealth, request]);

  const refreshStorage = useCallback(async () => {
    const [allFilesList, comp] = await Promise.all([
      request<FileRecord[]>("/api/files?include_archived=true"),
      request<CompareResult>("/api/nodes/trees"),
    ]);
    setAllWorkspaceFiles(allFilesList);
    setComparison(comp);
  }, [request]);

  const refreshSchedules = useCallback(async () => {
    const sc = await request<SyncSchedule[]>("/api/schedules");
    setSchedules(sc);
  }, [request]);

  const refreshPermissions = useCallback(
    async (fId: number | "") => {
      if (!fId) {
        setFolderPerms([]);
        return;
      }
      const perms = await request<FolderPermission[]>(`/api/folders/${fId}/permissions`);
      setFolderPerms(perms);
    },
    [request]
  );

  const refreshActiveSecondaryTab = useCallback(
    async (tab: TabKey = activeTab) => {
      if (tab === "archive") await refreshArchives();
      if (user?.role !== "admin") return;
      if (tab === "cluster") await refreshCluster();
      if (tab === "storage") await refreshStorage();
      if (tab === "shared") await refreshPermissions(permFolderId);
    },
    [activeTab, refreshArchives, refreshCluster, refreshStorage, refreshPermissions, permFolderId, user]
  );

  const navigateTo = useCallback(
    (nextTab: TabKey, nextFolder?: string) => {
      const resolvedTab: TabKey =
        user?.role !== "admin" && (nextTab === "cluster" || nextTab === "storage")
          ? "files"
          : nextTab;
      const folderVal = nextFolder !== undefined ? nextFolder : selectedFolder;
      setActiveTab(resolvedTab);
      if (nextFolder !== undefined && nextFolder !== selectedFolder) {
        setSelectedFolder(nextFolder);
        setSelectedFileId(null);
      }
      if (resolvedTab !== "files" || nextFolder !== selectedFolder) {
        setSelectionMode(false);
        setSelectedFileIds([]);
      }
      setMobileNavOpen(false);
      setOpenPopover(null);
      const allowsInspector =
        resolvedTab === "files" || resolvedTab === "recents" || resolvedTab === "storage";
      if (!allowsInspector && inspectorOpen) {
        setInspectorOpen(false);
      }
      void refreshActiveSecondaryTab(resolvedTab).catch((err) =>
        notify(err instanceof Error ? err.message : "Refresh failed", true)
      );

      setNavState((prev) => {
        const current = prev.history[prev.index];
        if (current && current.tab === resolvedTab && current.folder === folderVal) {
          return prev;
        }
        const trimmed = prev.history.slice(0, prev.index + 1);
        return {
          history: [...trimmed, { tab: resolvedTab, folder: folderVal }],
          index: trimmed.length,
        };
      });
    },
    [user, selectedFolder, inspectorOpen, refreshActiveSecondaryTab, notify]
  );

  const canGoBack = navState.index > 0;
  const canGoForward = navState.index < navState.history.length - 1;

  const goBack = () => {
    if (!canGoBack) return;
    const nextIdx = navState.index - 1;
    const entry = navState.history[nextIdx];
    setNavState((prev) => ({ ...prev, index: nextIdx }));
    setActiveTab(entry.tab);
    setSelectedFolder(entry.folder);
    setSelectedFileId(null);
    setSelectionMode(false);
    setSelectedFileIds([]);
    const allowsInspector =
      entry.tab === "files" || entry.tab === "recents" || entry.tab === "storage";
    if (!allowsInspector && inspectorOpen) setInspectorOpen(false);
    void refreshActiveSecondaryTab(entry.tab).catch(() => {});
  };

  const goForward = () => {
    if (!canGoForward) return;
    const nextIdx = navState.index + 1;
    const entry = navState.history[nextIdx];
    setNavState((prev) => ({ ...prev, index: nextIdx }));
    setActiveTab(entry.tab);
    setSelectedFolder(entry.folder);
    setSelectedFileId(null);
    setSelectionMode(false);
    setSelectedFileIds([]);
    const allowsInspector =
      entry.tab === "files" || entry.tab === "recents" || entry.tab === "storage";
    if (!allowsInspector && inspectorOpen) setInspectorOpen(false);
    void refreshActiveSecondaryTab(entry.tab).catch(() => {});
  };

  // Initial load after sign-in
  useEffect(() => {
    if (!user || !token) return;
    let active = true;
    setWorkspaceLoading(true);
    void (async () => {
      try {
        if (user.role === "admin") {
          await Promise.all([
            refreshHealth(),
            refreshFoldersAndFiles(),
            refreshDepartments(),
            refreshUsers(),
          ]);
        } else {
          setHealth(null);
          setDepartments([]);
          setUsers([]);
          setComparison(null);
          setLogs([]);
          setSchedules([]);
          await refreshFoldersAndFiles();
        }
      } catch (err) {
        notify(err instanceof Error ? err.message : "Failed to load workspace", true);
      } finally {
        if (active) setWorkspaceLoading(false);
      }
    })();
    return () => {
      active = false;
    };
  }, [user, token, refreshHealth, refreshFoldersAndFiles, refreshDepartments, refreshUsers, notify]);

  // Refresh files when folder or archived filter changes
  useEffect(() => {
    if (!user || !token) return;
    refreshFoldersAndFiles().catch((err) =>
      notify(err instanceof Error ? err.message : "Failed to load files", true)
    );
  }, [user, token, selectedFolder, includeArchived, refreshFoldersAndFiles, notify]);

  const selectedFile = useMemo(
    () =>
      allWorkspaceFiles.find((f) => f.id === selectedFileId) ||
      files.find((f) => f.id === selectedFileId) ||
      null,
    [allWorkspaceFiles, files, selectedFileId]
  );

  useEffect(() => {
    if (!inspectorOpen || !selectedFile) {
      setInspectorVersions([]);
      return;
    }
    request<FileVersion[]>(`/api/files/${selectedFile.id}/versions`)
      .then(setInspectorVersions)
      .catch(() => setInspectorVersions([]));
  }, [inspectorOpen, selectedFile, request]);

  useEffect(() => {
    if (activeTab === "shared" && user?.role === "admin") {
      refreshPermissions(permFolderId).catch(() => setFolderPerms([]));
    }
  }, [activeTab, permFolderId, user, refreshPermissions]);

  const runSingleUpload = useCallback(
    async (task: UploadTask): Promise<boolean> => {
      setUploadTasks((prev) =>
        prev.map((t) =>
          t.id === task.id ? { ...t, status: "uploading", progress: 4, error: undefined } : t
        )
      );
      try {
        await uploadFileWithProgress(apiBase, token, task.folderPath, task.file, (pct) => {
          setUploadTasks((prev) =>
            prev.map((t) => (t.id === task.id ? { ...t, progress: pct } : t))
          );
        });
        setUploadTasks((prev) =>
          prev.map((t) => (t.id === task.id ? { ...t, status: "done", progress: 100 } : t))
        );
        return true;
      } catch (err) {
        const msg = err instanceof Error ? err.message : "Upload failed";
        setUploadTasks((prev) =>
          prev.map((t) => (t.id === task.id ? { ...t, status: "error", error: msg } : t))
        );
        return false;
      }
    },
    [apiBase, token]
  );

  const isAdmin = user?.role === "admin";

  const folderByPath = useMemo(() => {
    const map = new Map<string, Folder>();
    for (const f of folders) map.set(f.path, f);
    return map;
  }, [folders]);

  const canWriteFile = useCallback(
    (f: FileRecord) => isAdmin || Boolean(folderByPath.get(f.folder_path)?.can_write),
    [isAdmin, folderByPath]
  );

  const canDeleteFile = useCallback(
    (f: FileRecord) => isAdmin || Boolean(folderByPath.get(f.folder_path)?.can_delete),
    [isAdmin, folderByPath]
  );

  const hasAnyWritableFolder = useMemo(
    () => isAdmin || folders.some((f) => f.can_write),
    [isAdmin, folders]
  );

  const canWriteInSelectedFolder = useMemo(() => {
    if (isAdmin) return true;
    if (selectedFolder) return Boolean(folderByPath.get(selectedFolder)?.can_write);
    return hasAnyWritableFolder;
  }, [isAdmin, selectedFolder, folderByPath, hasAnyWritableFolder]);

  const enqueueUploads = useCallback(
    (pickedFiles: File[], folderPath: string) => {
      if (!pickedFiles.length) return;
      const created: UploadTask[] = pickedFiles.map((file, idx) => ({
        id: `${Date.now()}-${idx}-${Math.random().toString(36).slice(2, 7)}-${file.name}`,
        file,
        folderPath,
        progress: 0,
        status: "queued",
      }));
      setUploadTasks((prev) => [...prev.slice(-15), ...created]);
      void (async () => {
        let okCount = 0;
        for (const task of created) {
          const ok = await runSingleUpload(task);
          if (ok) okCount++;
        }
        if (okCount > 0) {
          notify(
            isAdmin
              ? `Uploaded ${okCount} file(s) to #2 Main. Click Sync to replicate.`
              : `Uploaded ${okCount} file(s).`
          );
          await Promise.all([
            isAdmin ? refreshHealth() : Promise.resolve(),
            refreshFoldersAndFiles(),
            refreshActiveSecondaryTab(),
          ]);
        }
      })();
    },
    [isAdmin, runSingleUpload, notify, refreshHealth, refreshFoldersAndFiles, refreshActiveSecondaryTab]
  );

  const retryUploadTask = useCallback(
    (id: string) => {
      const target = uploadTasks.find((t) => t.id === id);
      if (!target) return;
      void (async () => {
        const ok = await runSingleUpload(target);
        if (ok) {
          notify(
            isAdmin
              ? `Uploaded "${target.file.name}" to #2 Main.`
              : `Uploaded "${target.file.name}".`
          );
          await Promise.all([
            isAdmin ? refreshHealth() : Promise.resolve(),
            refreshFoldersAndFiles(),
            refreshActiveSecondaryTab(),
          ]);
        }
      })();
    },
    [
      isAdmin,
      uploadTasks,
      runSingleUpload,
      notify,
      refreshHealth,
      refreshFoldersAndFiles,
      refreshActiveSecondaryTab,
    ]
  );

  // Window-level Drag & Drop upload
  useEffect(() => {
    if (!user) return;
    function onDragEnter(e: DragEvent) {
      if (uploadOpen || !e.dataTransfer?.types?.includes("Files")) return;
      e.preventDefault();
      dragDepthRef.current += 1;
      setDragActive(true);
    }
    function onDragOver(e: DragEvent) {
      if (uploadOpen || !e.dataTransfer?.types?.includes("Files")) return;
      e.preventDefault();
    }
    function onDragLeave() {
      dragDepthRef.current = Math.max(0, dragDepthRef.current - 1);
      if (dragDepthRef.current === 0) setDragActive(false);
    }
    function onDrop(e: DragEvent) {
      if (uploadOpen) return;
      e.preventDefault();
      dragDepthRef.current = 0;
      setDragActive(false);
      const arr = Array.from(e.dataTransfer?.files || []);
      if (!arr.length) return;
      if (!canWriteInSelectedFolder) {
        notify("Write permission required to upload here", true);
        return;
      }
      if (user?.role !== "admin" && !selectedFolder) {
        setUploadInitial(arr);
        setUploadOpen(true);
        return;
      }
      enqueueUploads(arr, selectedFolder);
    }

    window.addEventListener("dragenter", onDragEnter);
    window.addEventListener("dragover", onDragOver);
    window.addEventListener("dragleave", onDragLeave);
    window.addEventListener("drop", onDrop);
    return () => {
      window.removeEventListener("dragenter", onDragEnter);
      window.removeEventListener("dragover", onDragOver);
      window.removeEventListener("dragleave", onDragLeave);
      window.removeEventListener("drop", onDrop);
    };
  }, [user, uploadOpen, selectedFolder, canWriteInSelectedFolder, notify, enqueueUploads]);

  const clusterItems = useMemo(() => buildClusterSummaryItems(health), [health]);

  const storageSummary = useMemo(
    () => computeStorageBreakdown(allWorkspaceFiles),
    [allWorkspaceFiles]
  );

  const pendingSyncCount = useMemo(
    () =>
      allWorkspaceFiles.filter((f) => f.on_main && (!f.on_standby || !f.on_archived)).length,
    [allWorkspaceFiles]
  );

  const visibleFolders = useMemo(() => {
    const q = debouncedSearch.trim().toLowerCase();
    const filtered = q
      ? folders.filter(
          (f) =>
            f.path.toLowerCase().includes(q) ||
            (f.department_name || "").toLowerCase().includes(q)
        )
      : folders;
    if (selectedFolder !== "" && !q) {
      return filtered.filter((f) => f.parent_path === selectedFolder);
    }
    return filtered;
  }, [folders, debouncedSearch, selectedFolder]);

  const filteredFiles = useMemo(() => {
    const q = debouncedSearch.trim().toLowerCase();
    const list = files.filter((f) => {
      if (serverFilter === "main" && !f.on_main) return false;
      if (serverFilter === "archived_only" && !f.deleted_from_main) return false;
      if (typeFilter !== "all" && storageCategoryForFile(f.name, f.content_type) !== typeFilter) {
        return false;
      }
      if (!q) return true;
      return (
        f.name.toLowerCase().includes(q) ||
        f.path.toLowerCase().includes(q) ||
        (f.folder_path || "").toLowerCase().includes(q)
      );
    });

    const mult = sortDir === "asc" ? 1 : -1;
    return [...list].sort((a, b) => {
      if (sortKey === "size") {
        return ((a.size || 0) - (b.size || 0)) * mult;
      }
      if (sortKey === "updated_at") {
        const ta = Date.parse(a.updated_at || a.created_at || "") || 0;
        const tb = Date.parse(b.updated_at || b.created_at || "") || 0;
        return (ta - tb) * mult;
      }
      if (sortKey === "type") {
        const extA = fileExtension(a.name) || fileTypeVisual(a.name, a.content_type).kindLabel;
        const extB = fileExtension(b.name) || fileTypeVisual(b.name, b.content_type).kindLabel;
        const cmp = extA.localeCompare(extB);
        return (cmp !== 0 ? cmp : a.name.localeCompare(b.name)) * mult;
      }
      return a.name.localeCompare(b.name) * mult;
    });
  }, [files, serverFilter, typeFilter, debouncedSearch, sortKey, sortDir]);

  async function handleLogin(username: string, password: string) {
    const res = await apiFetch<{ token: string; user: User }>(
      apiBase,
      "/api/auth/login",
      "",
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ username, password }),
      }
    );
    localStorage.setItem("onesync_token", res.token);
    setToken(res.token);
    setUser(res.user);
    setActiveTab("files");
    setNavState({ history: [{ tab: "files", folder: "" }], index: 0 });
  }

  async function handleSyncAll() {
    setSyncing(true);
    const t0 = performance.now();
    try {
      const report = await request<SyncReport>("/api/sync", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ target: "all", mode: "full_sync" }),
      });
      const elapsed = Math.round(performance.now() - t0);
      const identical = Boolean(report.comparison?.all_identical);
      notify(`Synced in ${elapsed} ms (${identical ? "identical" : "updated"})`);
      await Promise.all([refreshHealth(), refreshFoldersAndFiles(), refreshActiveSecondaryTab()]);
    } catch (err) {
      notify(err instanceof Error ? err.message : "Sync failed", true);
    } finally {
      setSyncing(false);
    }
  }

  async function handleOpenVersions(file: FileRecord) {
    try {
      const vers = await request<FileVersion[]>(`/api/files/${file.id}/versions`);
      setVersionsModal({ open: true, file, versions: vers });
    } catch (err) {
      notify(err instanceof Error ? err.message : "Failed to load versions", true);
    }
  }

  async function handleRestoreFile(file: FileRecord, versionNumber?: number) {
    try {
      await request(`/api/files/${file.id}/restore`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(versionNumber ? { version_number: versionNumber } : {}),
      });
      notify(
        isAdmin
          ? versionNumber
            ? `Restored v${versionNumber} to #2 Main & #3 Standby`
            : "Restored to #2 Main & #3 Standby"
          : versionNumber
          ? `Restored v${versionNumber}`
          : "File restored"
      );
      await Promise.all([
        isAdmin ? refreshHealth() : Promise.resolve(),
        refreshFoldersAndFiles(),
        refreshActiveSecondaryTab(),
      ]);
    } catch (err) {
      notify(err instanceof Error ? err.message : "Restore failed", true);
    }
  }

  const handleConfirmDeleteFile = useCallback(
    (file: FileRecord) => {
      setConfirmState({
        title: `Delete "${isAdmin ? file.path : file.name}"?`,
        message: isAdmin
          ? "Removes from #2 Main & #3 Standby. Kept in #4 Archived."
          : "Moves this file to Trash. You can restore it from Archives & Trash.",
        confirmLabel: "Delete",
        danger: true,
        onConfirm: async () => {
          await request(`/api/files/${file.id}`, { method: "DELETE" });
          setSelectedFileId((prev) => (prev === file.id ? null : prev));
          setSelectedFileIds((prev) => prev.filter((id) => id !== file.id));
          notify(
            isAdmin
              ? file.on_archived
                ? "Deleted from #2 & #3. Kept on #4 Archived."
                : "Deleted from #2 Main."
              : "Moved file to Trash."
          );
          await Promise.all([
            isAdmin ? refreshHealth() : Promise.resolve(),
            refreshFoldersAndFiles(),
            refreshActiveSecondaryTab(),
          ]);
        },
      });
    },
    [isAdmin, request, notify, refreshHealth, refreshFoldersAndFiles, refreshActiveSecondaryTab]
  );

  const handleConfirmBulkDelete = useCallback(
    (targets: FileRecord[]) => {
      if (!targets.length) return;
      setConfirmState({
        title: `Delete ${targets.length} selected file${targets.length === 1 ? "" : "s"}?`,
        message: isAdmin
          ? "Removes from #2 Main & #3 Standby. Versions remain safe on #4 Archived."
          : "Moves selected files to Trash. They can be restored from Archives & Trash.",
        confirmLabel: `Delete (${targets.length})`,
        danger: true,
        onConfirm: async () => {
          for (const f of targets) {
            await request(`/api/files/${f.id}`, { method: "DELETE" });
          }
          setSelectedFileId(null);
          setSelectedFileIds([]);
          setSelectionMode(false);
          notify(
            isAdmin
              ? `Deleted ${targets.length} file(s) from Main & Standby. Preserved on #4 Archived.`
              : `Moved ${targets.length} file(s) to Trash.`
          );
          await Promise.all([
            isAdmin ? refreshHealth() : Promise.resolve(),
            refreshFoldersAndFiles(),
            refreshActiveSecondaryTab(),
          ]);
        },
      });
    },
    [isAdmin, request, notify, refreshHealth, refreshFoldersAndFiles, refreshActiveSecondaryTab]
  );

  async function handleBulkRestore(targets: FileRecord[]) {
    if (!targets.length) return;
    try {
      for (const f of targets) {
        await request(`/api/files/${f.id}/restore`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({}),
        });
      }
      setSelectedFileIds([]);
      setSelectionMode(false);
      notify(
        isAdmin
          ? `Restored ${targets.length} file(s) to #2 Main & #3 Standby`
          : `Restored ${targets.length} file(s)`
      );
      await Promise.all([
        isAdmin ? refreshHealth() : Promise.resolve(),
        refreshFoldersAndFiles(),
        refreshActiveSecondaryTab(),
      ]);
    } catch (err) {
      notify(err instanceof Error ? err.message : "Bulk restore failed", true);
    }
  }

  // Global keyboard shortcuts (Cmd/Ctrl+K Search, Cmd/Ctrl+U Upload, Cmd/Ctrl+Shift+N Folder, Del, Esc)
  useEffect(() => {
    if (!user) return;
    function onKeyDown(e: KeyboardEvent) {
      const target = e.target as HTMLElement | null;
      const isTyping = Boolean(
        target &&
          (target.tagName === "INPUT" ||
            target.tagName === "TEXTAREA" ||
            target.tagName === "SELECT" ||
            target.isContentEditable)
      );
      const anyOverlay =
        Boolean(previewSource) ||
        Boolean(confirmState) ||
        uploadOpen ||
        folderModalOpen ||
        textFileModal.open ||
        scheduleModal.open ||
        permModalOpen ||
        userModalOpen ||
        deptModalOpen ||
        versionsModal.open;

      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        if (
          activeTab !== "files" &&
          activeTab !== "recents" &&
          activeTab !== "shared" &&
          activeTab !== "archive"
        ) {
          navigateTo("files");
        }
        setSearchOpen(true);
        return;
      }

      if (isTyping) {
        if (e.key === "Escape") {
          (target as HTMLElement).blur();
          if (!anyOverlay && (searchOpen || searchQuery)) {
            setSearchQuery("");
            setSearchOpen(false);
          }
        }
        return;
      }

      if (e.key === "Escape") {
        if (openPopover) {
          setOpenPopover(null);
          return;
        }
        if (searchOpen || searchQuery) {
          setSearchQuery("");
          setSearchOpen(false);
          return;
        }
        if (selectionMode || selectedFileIds.length) {
          setSelectionMode(false);
          setSelectedFileIds([]);
          return;
        }
      }

      if (anyOverlay) return;

      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "u") {
        e.preventDefault();
        if (!canWriteInSelectedFolder) {
          notify("Write permission required to upload here", true);
          return;
        }
        setUploadInitial([]);
        setUploadOpen(true);
        return;
      }

      if (
        (e.metaKey || e.ctrlKey) &&
        e.shiftKey &&
        e.key.toLowerCase() === "n" &&
        user?.role === "admin"
      ) {
        e.preventDefault();
        setFolderModalOpen(true);
        return;
      }

      if ((e.key === "Backspace" || e.key === "Delete") && activeTab === "files") {
        const chosen =
          selectedFileIds.length > 0
            ? filteredFiles.filter((f) => selectedFileIds.includes(f.id) && f.on_main && canDeleteFile(f))
            : selectedFile && selectedFile.on_main && canDeleteFile(selectedFile)
            ? [selectedFile]
            : [];
        if (chosen.length === 1) {
          e.preventDefault();
          handleConfirmDeleteFile(chosen[0]);
        } else if (chosen.length > 1) {
          e.preventDefault();
          handleConfirmBulkDelete(chosen);
        }
      }
    }

    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [
    user,
    activeTab,
    navigateTo,
    openPopover,
    searchOpen,
    searchQuery,
    selectionMode,
    selectedFileIds,
    selectedFile,
    filteredFiles,
    canWriteInSelectedFolder,
    canDeleteFile,
    notify,
    previewSource,
    confirmState,
    uploadOpen,
    folderModalOpen,
    textFileModal.open,
    scheduleModal.open,
    permModalOpen,
    userModalOpen,
    deptModalOpen,
    versionsModal.open,
    handleConfirmDeleteFile,
    handleConfirmBulkDelete,
  ]);

  if (booting) {
    return null;
  }

  if (!user) {
    return <LoginView onLogin={handleLogin} />;
  }

  const showInspectorTab =
    activeTab === "files" || activeTab === "recents" || (isAdmin && activeTab === "storage");

  return (
    <div className="ios-shell">
      <div
        className={`ios-sidebar-backdrop ${mobileNavOpen ? "open" : ""}`}
        onClick={() => setMobileNavOpen(false)}
      />

      <Sidebar
        user={user}
        isAdmin={isAdmin}
        activeTab={activeTab}
        onSelectTab={(tab) => {
          if (tab === "shared") setSharedInitialSection("folders");
          navigateTo(tab, tab === "files" ? selectedFolder : undefined);
        }}
        collapsed={sidebarCollapsed}
        mobileOpen={mobileNavOpen}
        onHideSidebar={() => {
          if (typeof window !== "undefined" && window.innerWidth <= 960) {
            setMobileNavOpen(false);
          } else {
            setDesktopSidebarCollapsed(true);
          }
        }}
        openPopover={openPopover}
        setOpenPopover={setOpenPopover}
        clusterItems={clusterItems}
        pendingSyncCount={pendingSyncCount}
        deletedCount={storageSummary.deletedCount}
        storageSummary={storageSummary}
        theme={theme}
        onToggleTheme={toggleTheme}
        onLogout={logout}
      />

      <div className="ios-main-pane">
        <TopBar
          user={user}
          isAdmin={isAdmin}
          activeTab={activeTab}
          selectedFolder={selectedFolder}
          onSelectFolder={(f) => navigateTo("files", f)}
          canGoBack={canGoBack}
          canGoForward={canGoForward}
          onGoBack={goBack}
          onGoForward={goForward}
          sidebarCollapsed={sidebarCollapsed}
          onShowSidebar={() => {
            if (typeof window !== "undefined" && window.innerWidth <= 960) {
              setMobileNavOpen((o) => !o);
            } else {
              setDesktopSidebarCollapsed(false);
            }
          }}
          viewMode={viewMode}
          onChangeViewMode={changeViewMode}
          inspectorOpen={inspectorOpen}
          onToggleInspector={() => setInspectorOpen((o) => !o)}
          selectionMode={selectionMode}
          selectedCount={selectedFileIds.length}
          onToggleSelectionMode={() => {
            setSelectionMode((prev) => {
              const next = !prev;
              if (!next) setSelectedFileIds([]);
              return next;
            });
          }}
          canWriteCurrentFolder={canWriteInSelectedFolder}
          onNewFolder={() => setFolderModalOpen(true)}
          onNewTextFile={() => setTextFileModal({ open: true, editFile: null })}
          onOpenUpload={() => {
            setUploadInitial([]);
            setUploadOpen(true);
          }}
          searchQuery={searchQuery}
          onSearchChange={setSearchQuery}
          searchOpen={searchOpen}
          onSetSearchOpen={setSearchOpen}
          syncing={syncing}
          onSync={handleSyncAll}
          theme={theme}
          onToggleTheme={toggleTheme}
          openPopover={openPopover}
          setOpenPopover={setOpenPopover}
          clusterItems={clusterItems}
          onLogout={logout}
          scrolled={workspaceScrolled}
        />

        <div className="ios-body-row">
          <main
            className="ios-workspace"
            onScroll={(e) => {
              const next = e.currentTarget.scrollTop > 6;
              setWorkspaceScrolled((prev) => (prev === next ? prev : next));
            }}
          >
            {dragMounted && (
              <div className="drive-drop-overlay" data-state={dragState}>
                <div className="drop-overlay-card">
                  <AppleIcon name="upload" size={40} />
                  <strong>Drop files to upload</strong>
                </div>
              </div>
            )}

            <div
              key={activeTab === "files" ? `files:${selectedFolder}` : activeTab}
              className="motion-page-enter"
            >

            {activeTab === "recents" && (
              <RecentsTab
                isAdmin={isAdmin}
                canUpload={hasAnyWritableFolder}
                apiBase={apiBase}
                token={token}
                files={allWorkspaceFiles}
                searchQuery={debouncedSearch}
                selectedFileId={selectedFileId}
                onSelectFile={setSelectedFileId}
                onPreviewFile={(f) =>
                  setPreviewSource({ kind: "remote", file: f, node: preferredNodeForFile(f) })
                }
                onOpenFolder={(folderPath) => navigateTo("files", folderPath)}
                onOpenUpload={() => {
                  setUploadInitial([]);
                  setUploadOpen(true);
                }}
                onOpenInspector={(f) => {
                  setSelectedFileId(f.id);
                  setInspectorOpen(true);
                }}
              />
            )}

            {activeTab === "shared" && (
              <SharedTab
                user={user}
                isAdmin={isAdmin}
                folders={folders}
                selectedFolderId={permFolderId}
                onSelectFolderId={setPermFolderId}
                permissions={folderPerms}
                departments={departments}
                users={users}
                searchQuery={debouncedSearch}
                onOpenFolder={(folderPath) => navigateTo("files", folderPath)}
                onGrantAccess={() => setPermModalOpen(true)}
                onRevokePermission={(p) => {
                  const label = p.department_name
                    ? `Dept: ${p.department_name}`
                    : `User: ${p.username}`;
                  setConfirmState({
                    title: `Revoke ${label}?`,
                    message: "Remove this folder permission?",
                    confirmLabel: "Revoke",
                    danger: true,
                    onConfirm: async () => {
                      await request(`/api/folders/${permFolderId}/permissions/${p.id}`, {
                        method: "DELETE",
                      });
                      notify("Permission revoked");
                      await refreshPermissions(permFolderId);
                    },
                  });
                }}
                onAddDept={() => setDeptModalOpen(true)}
                onAddUser={() => setUserModalOpen(true)}
                initialSection={sharedInitialSection}
              />
            )}

            {activeTab === "files" && (
              <DriveTab
                loading={workspaceLoading}
                apiBase={apiBase}
                token={token}
                isAdmin={isAdmin}
                folders={folders}
                visibleFolders={visibleFolders}
                files={filteredFiles}
                selectedFolder={selectedFolder}
                onSelectFolder={(p) => navigateTo("files", p)}
                selectedFileId={selectedFileId}
                onSelectFile={(id) => {
                  setSelectedFileId(id);
                  setSelectedFileIds([]);
                }}
                viewMode={viewMode}
                includeArchived={includeArchived}
                onToggleIncludeArchived={(val) => {
                  setIncludeArchived(val);
                  if (!val && serverFilter === "archived_only") {
                    setServerFilter("all");
                  }
                }}
                serverFilter={serverFilter}
                onChangeServerFilter={(val) => {
                  setServerFilter(val);
                  if (val === "archived_only") {
                    setIncludeArchived(true);
                  }
                }}
                typeFilter={typeFilter}
                onChangeTypeFilter={setTypeFilter}
                sortKey={sortKey}
                sortDir={sortDir}
                onChangeSort={(k) => {
                  if (k === sortKey) {
                    setSortDir((d) => (d === "asc" ? "desc" : "asc"));
                  } else {
                    setSortKey(k);
                    setSortDir(k === "updated_at" || k === "size" ? "desc" : "asc");
                  }
                }}
                onToggleSortDir={() => setSortDir((d) => (d === "asc" ? "desc" : "asc"))}
                selectionMode={selectionMode}
                selectedFileIds={selectedFileIds}
                onToggleSelectFile={(id) => {
                  setSelectedFileId(id);
                  setSelectedFileIds((prev) =>
                    prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]
                  );
                }}
                onSelectAllFiles={() => setSelectedFileIds(filteredFiles.map((f) => f.id))}
                onClearSelection={() => {
                  setSelectionMode(false);
                  setSelectedFileIds([]);
                }}
                onBulkDelete={handleConfirmBulkDelete}
                onBulkRestore={(targets) => void handleBulkRestore(targets)}
                onOpenFolderPermissions={
                  isAdmin
                    ? (folderId) => {
                        setPermFolderId(folderId);
                        setSharedInitialSection("manage");
                        navigateTo("shared");
                      }
                    : undefined
                }
                onOpenInspector={(f) => {
                  setSelectedFileId(f.id);
                  setInspectorOpen(true);
                }}
                onNotify={notify}
                canWriteInFolder={canWriteInSelectedFolder}
                canWriteFile={canWriteFile}
                canDeleteFile={canDeleteFile}
                onNewFolder={() => setFolderModalOpen(true)}
                onNewTextFile={() => setTextFileModal({ open: true, editFile: null })}
                onOpenUpload={() => {
                  setUploadInitial([]);
                  setUploadOpen(true);
                }}
                onPreviewFile={(f) =>
                  setPreviewSource({ kind: "remote", file: f, node: preferredNodeForFile(f) })
                }
                onEditFile={(f) => setTextFileModal({ open: true, editFile: f })}
                onOpenVersions={handleOpenVersions}
                onDeleteFile={handleConfirmDeleteFile}
                onRestoreFile={(f) => void handleRestoreFile(f)}
              />
            )}

            {activeTab === "archive" && (
              <ArchivesTab
                isAdmin={isAdmin}
                apiBase={apiBase}
                token={token}
                files={allWorkspaceFiles}
                versions={comparison?.archived?.versions || []}
                searchQuery={debouncedSearch}
                viewMode={viewMode}
                canRestoreFile={canWriteFile}
                onRefresh={() =>
                  refreshArchives().catch((err) =>
                    notify(err instanceof Error ? err.message : "Failed to load archives", true)
                  )
                }
                onPreview={(f) => setPreviewSource({ kind: "remote", file: f, node: "archived" })}
                onOpenVersions={handleOpenVersions}
                onRestore={(f, v) => void handleRestoreFile(f, v)}
              />
            )}

            {isAdmin && activeTab === "storage" && (
              <StorageTab
                files={allWorkspaceFiles}
                comparison={comparison}
                onRefresh={() =>
                  refreshStorage().catch((err) =>
                    notify(err instanceof Error ? err.message : "Failed to load storage", true)
                  )
                }
                onOpenDrive={() => navigateTo("files")}
                onOpenArchives={() => navigateTo("archive")}
                onOpenCluster={() => navigateTo("cluster")}
                onPreviewFile={(f) =>
                  setPreviewSource({ kind: "remote", file: f, node: preferredNodeForFile(f) })
                }
                onSelectFileAndInspect={(f) => {
                  setSelectedFileId(f.id);
                  setInspectorOpen(true);
                }}
                onDeleteFile={handleConfirmDeleteFile}
              />
            )}

            {isAdmin && activeTab === "cluster" && (
              <ClusterTab
                isAdmin={isAdmin}
                clusterItems={clusterItems}
                comparison={comparison}
                logs={logs}
                pendingCount={pendingSyncCount}
                syncing={syncing}
                onSync={() => void handleSyncAll()}
                onRefresh={() =>
                  refreshCluster().catch((err) =>
                    notify(err instanceof Error ? err.message : "Failed to load Cluster", true)
                  )
                }
                schedules={schedules}
                onAddSchedule={() => setScheduleModal({ open: true, existing: null })}
                onEditSchedule={(sc) => setScheduleModal({ open: true, existing: sc })}
                onRunSchedule={async (sc) => {
                  try {
                    await request(`/api/schedules/${sc.id}/run`, { method: "POST" });
                    notify("Schedule executed");
                    await Promise.all([
                      refreshSchedules(),
                      refreshHealth(),
                      refreshFoldersAndFiles(),
                    ]);
                  } catch (err) {
                    notify(err instanceof Error ? err.message : "Run failed", true);
                  }
                }}
                onToggleSchedule={async (sc) => {
                  try {
                    await request(`/api/schedules/${sc.id}`, {
                      method: "PATCH",
                      headers: { "Content-Type": "application/json" },
                      body: JSON.stringify({ enabled: !sc.enabled }),
                    });
                    await refreshSchedules();
                  } catch (err) {
                    notify(err instanceof Error ? err.message : "Toggle failed", true);
                  }
                }}
                onDeleteSchedule={(sc) =>
                  setConfirmState({
                    title: `Delete "${sc.name}"?`,
                    message: "Stop this background sync schedule?",
                    confirmLabel: "Delete",
                    danger: true,
                    onConfirm: async () => {
                      await request(`/api/schedules/${sc.id}`, { method: "DELETE" });
                      notify("Schedule deleted");
                      await refreshSchedules();
                    },
                  })
                }
              />
            )}
            </div>
          </main>

          {showInspectorTab && (
            <InspectorDrawer
              open={inspectorOpen}
              isAdmin={isAdmin}
              canWrite={selectedFile ? canWriteFile(selectedFile) : false}
              canDelete={selectedFile ? canDeleteFile(selectedFile) : false}
              apiBase={apiBase}
              token={token}
              file={selectedFile}
              versions={inspectorVersions}
              onClose={() => setInspectorOpen(false)}
              onPreview={(f) =>
                setPreviewSource({ kind: "remote", file: f, node: preferredNodeForFile(f) })
              }
              onEdit={(f) => setTextFileModal({ open: true, editFile: f })}
              onDelete={handleConfirmDeleteFile}
              onRestore={(f, v) => void handleRestoreFile(f, v)}
            />
          )}
        </div>
      </div>

      <UploadManager
        isAdmin={isAdmin}
        tasks={uploadTasks}
        syncing={syncing}
        onRetry={retryUploadTask}
        onDismiss={() => setUploadTasks([])}
        onClearDone={() => setUploadTasks((prev) => prev.filter((t) => t.status !== "done"))}
        onSyncAll={() => void handleSyncAll()}
      />

      {toastMounted && (toastMsg ?? lastToastRef.current) && (
        <div
          className={`drive-snackbar ${(toastMsg ?? lastToastRef.current)?.error ? "error" : ""}`}
          data-state={toastState}
          role="status"
          aria-live="polite"
        >
          {(toastMsg ?? lastToastRef.current)?.text}
        </div>
      )}

      <UploadModal
        open={uploadOpen}
        isAdmin={isAdmin}
        folders={folders}
        selectedFolder={selectedFolder}
        initialQueue={uploadInitial}
        onClose={() => setUploadOpen(false)}
        onPreviewLocal={(file) => setPreviewSource({ kind: "local", localFile: file })}
        onSubmit={async (queueFiles, folderPath) => {
          enqueueUploads(queueFiles, folderPath);
        }}
      />

      <FolderModal
        open={folderModalOpen}
        folders={folders}
        departments={departments}
        selectedFolder={selectedFolder}
        onClose={() => setFolderModalOpen(false)}
        onSubmit={async (payload) => {
          const res = await request<{ folder?: Folder }>("/api/folders", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify(payload),
          });
          notify(`Created folder "${res.folder?.path || payload.name || payload.path}"`);
          await Promise.all([
            refreshHealth(),
            refreshFoldersAndFiles(),
            refreshActiveSecondaryTab(),
          ]);
        }}
      />

      <TextFileModal
        open={textFileModal.open}
        apiBase={apiBase}
        token={token}
        isAdmin={isAdmin}
        folders={folders}
        selectedFolder={selectedFolder}
        editFile={textFileModal.editFile}
        onClose={() => setTextFileModal({ open: false, editFile: null })}
        onSubmit={async (payload) => {
          await request("/api/files/create", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify(payload),
          });
          notify(
            isAdmin
              ? `Saved "${payload.name}" on #2 Main. Click Sync to replicate.`
              : `Saved "${payload.name}".`
          );
          await Promise.all([
            isAdmin ? refreshHealth() : Promise.resolve(),
            refreshFoldersAndFiles(),
            refreshActiveSecondaryTab(),
          ]);
        }}
      />

      <ScheduleModal
        open={scheduleModal.open}
        existing={scheduleModal.existing}
        onClose={() => setScheduleModal({ open: false, existing: null })}
        onSubmit={async (id, payload) => {
          if (id) {
            await request(`/api/schedules/${id}`, {
              method: "PATCH",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify(payload),
            });
            notify("Schedule updated");
          } else {
            await request("/api/schedules", {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({ ...payload, enabled: true }),
            });
            notify("Schedule created");
          }
          await refreshSchedules();
        }}
      />

      <PermModal
        open={permModalOpen}
        departments={departments}
        users={users}
        onClose={() => setPermModalOpen(false)}
        onSubmit={async (payload) => {
          await request(`/api/folders/${permFolderId}/permissions`, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify(payload),
          });
          notify("Permission updated");
          await refreshPermissions(permFolderId);
        }}
      />

      <UserModal
        open={userModalOpen}
        departments={departments}
        onClose={() => setUserModalOpen(false)}
        onSubmit={async (payload) => {
          await request("/api/users", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify(payload),
          });
          notify("User created");
          await refreshUsers();
        }}
      />

      <DeptModal
        open={deptModalOpen}
        onClose={() => setDeptModalOpen(false)}
        onSubmit={async (payload) => {
          await request("/api/departments", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify(payload),
          });
          notify("Department created");
          await refreshDepartments();
        }}
      />

      <VersionsModal
        open={versionsModal.open}
        apiBase={apiBase}
        token={token}
        file={versionsModal.file}
        versions={versionsModal.versions}
        canRestore={versionsModal.file ? canWriteFile(versionsModal.file) : false}
        onClose={() => setVersionsModal({ open: false, file: null, versions: [] })}
        onRestore={handleRestoreFile}
      />

      <ConfirmModal
        confirm={confirmState}
        onClose={() => setConfirmState(null)}
        onError={(msg) => notify(msg, true)}
      />

      <PreviewModal
        isAdmin={isAdmin}
        canEditRemote={
          previewSource?.kind === "remote" ? canWriteFile(previewSource.file) : false
        }
        source={previewSource}
        apiBase={apiBase}
        token={token}
        remoteFiles={activeTab === "archive" || activeTab === "recents" ? allWorkspaceFiles : filteredFiles}
        onClose={() => setPreviewSource(null)}
        onNavigateRemote={(f) =>
          setPreviewSource({
            kind: "remote",
            file: f,
            node: activeTab === "archive" ? "archived" : preferredNodeForFile(f),
          })
        }
        onChangeNode={(node) =>
          setPreviewSource((prev) =>
            prev && prev.kind === "remote" ? { ...prev, node } : prev
          )
        }
        onEditRemote={(f) => setTextFileModal({ open: true, editFile: f })}
        onNotify={notify}
      />
    </div>
  );
}
