import { ClusterHealth, FileRecord, NodeRole, StorageCategory, StorageNodeHealth } from "./types";

export const DEFAULT_API_BASE =
  (typeof process !== "undefined" && process.env.NEXT_PUBLIC_CENTRAL_API_URL) ||
  "http://localhost:8080";

export async function resolveApiBase(): Promise<string> {
  try {
    const res = await fetch("/api/config", { cache: "no-store" });
    if (res.ok) {
      const data = (await res.json()) as { apiBase?: string };
      if (data.apiBase) return data.apiBase.replace(/\/+$/, "");
    }
  } catch {
    // Fallback to env/default
  }
  return DEFAULT_API_BASE.replace(/\/+$/, "");
}

export async function apiFetch<T>(
  apiBase: string,
  path: string,
  token: string,
  options: RequestInit = {},
  onUnauthorized?: () => void
): Promise<T> {
  const headers = new Headers(options.headers || {});
  if (token) {
    headers.set("Authorization", `Bearer ${token}`);
  }
  const resp = await fetch(`${apiBase}${path}`, { ...options, headers });
  const text = await resp.text();
  let data: unknown = {};
  try {
    data = text ? JSON.parse(text) : {};
  } catch {
    data = { raw: text };
  }
  if (!resp.ok) {
    if (resp.status === 401 && path !== "/api/auth/login" && onUnauthorized) {
      onUnauthorized();
    }
    const errMsg =
      typeof data === "object" && data !== null && "error" in data
        ? String((data as { error: unknown }).error)
        : `HTTP ${resp.status}`;
    throw new Error(errMsg);
  }
  return data as T;
}

export function fileDownloadUrl(
  apiBase: string,
  fileId: number,
  node: NodeRole,
  token: string,
  inline = false,
  version?: number
): string {
  const q = new URLSearchParams({ node, token });
  if (inline) q.set("inline", "true");
  if (version && version > 0) q.set("version", String(version));
  return `${apiBase}/api/files/${fileId}/download?${q.toString()}`;
}

export function formatShortDate(iso?: string | null): string {
  if (!iso) return "";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  return d.toLocaleString(undefined, {
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

export function formatBytes(bytes: number): string {
  if (!bytes) return "0 B";
  const units = ["B", "KB", "MB", "GB"];
  let i = 0;
  let v = bytes;
  while (v >= 1024 && i < units.length - 1) {
    v /= 1024;
    i++;
  }
  return `${v.toFixed(i === 0 ? 0 : 1)} ${units[i]}`;
}

export function fileExtension(name: string): string {
  const base = String(name || "").split("/").pop() || "";
  const idx = base.lastIndexOf(".");
  if (idx <= 0 || idx === base.length - 1) return "";
  return base.slice(idx + 1).toLowerCase();
}

export function fileIconForName(name: string): string {
  const ext = fileExtension(name);
  if (/^(png|jpg|jpeg|gif|webp|svg|bmp|ico|avif)$/.test(ext)) return "image";
  if (ext === "pdf") return "picture_as_pdf";
  if (/^(mp4|webm|mov|m4v|ogv|mkv|avi)$/.test(ext)) return "movie";
  if (/^(mp3|wav|ogg|flac|m4a|aac|opus)$/.test(ext)) return "audio_file";
  if (/^(csv|tsv|xlsx|xls)$/.test(ext)) return "table_chart";
  if (/^(doc|docx|rtf|odt)$/.test(ext)) return "article";
  if (/^(ppt|pptx|key)$/.test(ext)) return "slideshow";
  if (/^(zip|tar|gz|7z|rar|bz2|xz)$/.test(ext)) return "folder_zip";
  if (/^(json|yaml|yml|go|js|mjs|ts|tsx|jsx|py|html|htm|css|sql|sh|xml|toml|ini|md)$/.test(ext))
    return "code";
  if (/^(exe|dmg|pkg|deb|rpm|bin|iso|wasm)$/.test(ext)) return "deployed_code";
  return "description";
}

export type FileTypeTone =
  | "pdf"
  | "image"
  | "video"
  | "audio"
  | "sheet"
  | "doc"
  | "slide"
  | "code"
  | "archive"
  | "binary"
  | "default";

export interface FileTypeVisual {
  icon: string;
  tone: FileTypeTone;
  extLabel: string;
  kindLabel: string;
}

export function fileTypeVisual(name: string, contentType = ""): FileTypeVisual {
  const ext = fileExtension(name);
  const ct = String(contentType || "").toLowerCase();
  const extLabel = (ext || "FILE").slice(0, 6).toUpperCase();

  if (ext === "pdf" || ct === "application/pdf") {
    return { icon: "picture_as_pdf", tone: "pdf", extLabel, kindLabel: "PDF" };
  }
  if (isImageExtension(name, ct)) {
    return { icon: "image", tone: "image", extLabel, kindLabel: "Image" };
  }
  if (/^(mp4|webm|mov|m4v|ogv|mkv|avi)$/.test(ext) || ct.startsWith("video/")) {
    return { icon: "movie", tone: "video", extLabel, kindLabel: "Video" };
  }
  if (/^(mp3|wav|ogg|flac|m4a|aac|opus)$/.test(ext) || ct.startsWith("audio/")) {
    return { icon: "audio_file", tone: "audio", extLabel, kindLabel: "Audio" };
  }
  if (/^(csv|tsv|xlsx|xls)$/.test(ext) || ct.includes("spreadsheet")) {
    return { icon: "table_chart", tone: "sheet", extLabel, kindLabel: "Sheet" };
  }
  if (/^(doc|docx|rtf|odt|txt|md)$/.test(ext) || ct === "text/plain" || ct === "text/markdown") {
    return { icon: "article", tone: "doc", extLabel, kindLabel: "Document" };
  }
  if (/^(ppt|pptx|key)$/.test(ext) || ct.includes("presentation")) {
    return { icon: "slideshow", tone: "slide", extLabel, kindLabel: "Slides" };
  }
  if (/^(json|yaml|yml|go|js|mjs|ts|tsx|jsx|py|html|htm|css|sql|sh|xml|toml|ini)$/.test(ext)) {
    return { icon: "code", tone: "code", extLabel, kindLabel: "Code" };
  }
  if (/^(zip|tar|gz|7z|rar|bz2|xz)$/.test(ext)) {
    return { icon: "folder_zip", tone: "archive", extLabel, kindLabel: "Archive" };
  }
  if (/^(exe|dmg|pkg|deb|rpm|bin|iso|wasm)$/.test(ext)) {
    return { icon: "deployed_code", tone: "binary", extLabel, kindLabel: "Binary" };
  }
  return { icon: fileIconForName(name), tone: "default", extLabel, kindLabel: "File" };
}

export function isImageExtension(name: string, contentType = ""): boolean {
  return (
    /^image\//i.test(contentType) ||
    /^(png|jpg|jpeg|gif|webp|svg|bmp|ico|avif)$/.test(fileExtension(name))
  );
}

export function isEditableTextFile(name: string, contentType = ""): boolean {
  if (/^text\//i.test(contentType)) return true;
  return /^(txt|md|json|yaml|yml|csv|tsv|log|html|htm|css|js|mjs|ts|go|py|sql|sh|env|conf|ini|toml|xml)$/.test(
    fileExtension(name)
  );
}

export type PreviewCategory =
  | "image"
  | "pdf"
  | "video"
  | "audio"
  | "csv"
  | "json"
  | "markdown"
  | "text"
  | "probe";

export function detectPreviewCategory(name: string, contentType = ""): PreviewCategory {
  const ext = fileExtension(name);
  const ct = String(contentType || "").toLowerCase();
  if (isImageExtension(name, ct)) return "image";
  if (ext === "pdf" || ct === "application/pdf") return "pdf";
  if (/^(mp4|webm|mov|m4v|ogv|mkv)$/.test(ext) || ct.startsWith("video/")) return "video";
  if (/^(mp3|wav|ogg|flac|m4a|aac|opus)$/.test(ext) || ct.startsWith("audio/")) return "audio";
  if (ext === "csv" || ext === "tsv" || ct.includes("text/csv") || ct.includes("tab-separated"))
    return "csv";
  if (ext === "json" || ct.includes("application/json")) return "json";
  if (ext === "md" || ct.includes("text/markdown")) return "markdown";
  if (isEditableTextFile(name, ct) || ct.startsWith("text/")) return "text";
  return "probe";
}

export function parseCSV(text: string, delimiter = ","): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = "";
  let inQuotes = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (inQuotes) {
      if (ch === '"' && text[i + 1] === '"') {
        cell += '"';
        i++;
      } else if (ch === '"') {
        inQuotes = false;
      } else {
        cell += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === delimiter) {
      row.push(cell);
      cell = "";
    } else if (ch === "\n") {
      row.push(cell);
      rows.push(row);
      row = [];
      cell = "";
    } else if (ch !== "\r") {
      cell += ch;
    }
  }
  if (cell.length || row.length) {
    row.push(cell);
    rows.push(row);
  }
  return rows.slice(0, 200);
}

export function escapeHTML(str: string): string {
  return String(str ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}

export function renderSimpleMarkdown(mdText: string): string {
  const lines = String(mdText || "").split(/\r?\n/);
  const out: string[] = [];
  let inCode = false;
  for (const line of lines) {
    if (line.trim().startsWith("```")) {
      out.push(inCode ? "</code></pre>" : "<pre><code>");
      inCode = !inCode;
      continue;
    }
    if (inCode) {
      out.push(escapeHTML(line) + "\n");
      continue;
    }
    const esc = escapeHTML(line)
      .replace(/`([^`]+)`/g, "<code>$1</code>")
      .replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>");
    if (/^###\s+/.test(line)) out.push(`<h3>${esc.replace(/^###\s+/, "")}</h3>`);
    else if (/^##\s+/.test(line)) out.push(`<h2>${esc.replace(/^##\s+/, "")}</h2>`);
    else if (/^#\s+/.test(line)) out.push(`<h1>${esc.replace(/^#\s+/, "")}</h1>`);
    else if (/^[-*]\s+/.test(line)) out.push(`<div>&bull; ${esc.replace(/^[-*]\s+/, "")}</div>`);
    else if (!line.trim()) out.push("<br/>");
    else out.push(`<p>${esc}</p>`);
  }
  if (inCode) out.push("</code></pre>");
  return out.join("");
}

export function decodeUTF8Text(uint8: Uint8Array): string | null {
  const sample = uint8.subarray(0, Math.min(uint8.length, 512 * 1024));
  for (let i = 0; i < sample.length; i++) {
    if (sample[i] === 0) return null;
  }
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(sample);
  } catch {
    return null;
  }
}

export function formatHexDump(uint8: Uint8Array, maxBytes = 512): string {
  const slice = uint8.subarray(0, Math.min(uint8.length, maxBytes));
  const lines: string[] = [];
  for (let offset = 0; offset < slice.length; offset += 16) {
    const hexParts: string[] = [];
    let ascii = "";
    for (let i = 0; i < 16; i++) {
      if (offset + i < slice.length) {
        const b = slice[offset + i];
        hexParts.push(b.toString(16).padStart(2, "0"));
        ascii += b >= 32 && b <= 126 ? String.fromCharCode(b) : ".";
      } else {
        hexParts.push("  ");
        ascii += " ";
      }
    }
    lines.push(`${offset.toString(16).padStart(4, "0")}  ${hexParts.join(" ")}  |${ascii}|`);
  }
  return lines.join("\n");
}

export function resolveNodeHealth(
  storageNodes: ClusterHealth["storage_nodes"],
  role: NodeRole
): StorageNodeHealth {
  if (!storageNodes) return { role, status: "offline", file_count: 0 };
  if (Array.isArray(storageNodes)) {
    return (
      storageNodes.find((n) => n.role === role || n.id === role) || {
        role,
        status: "offline",
        file_count: 0,
      }
    );
  }
  return (
    storageNodes[role] ||
    Object.values(storageNodes).find((n) => n && n.role === role) || {
      role,
      status: "offline",
      file_count: 0,
    }
  );
}

export interface ServerSummaryItem {
  label: string;
  ok: boolean;
  meta: string;
}

export function buildClusterSummaryItems(health: ClusterHealth | null): ServerSummaryItem[] {
  if (!health) return [];
  const mainNode = resolveNodeHealth(health.storage_nodes, "main");
  const standbyNode = resolveNodeHealth(health.storage_nodes, "standby");
  const archNode = resolveNodeHealth(health.storage_nodes, "archived");
  const dbOk =
    (health.database && health.database.status === "online") || health.database_status === "online";

  return [
    { label: "#1 Web", ok: true, meta: ":3000" },
    { label: "#2 Main", ok: mainNode.status === "online", meta: `${mainNode.file_count ?? 0} files` },
    { label: "#3 Standby", ok: standbyNode.status === "online", meta: `${standbyNode.file_count ?? 0} files` },
    { label: "#4 Archived", ok: archNode.status === "online", meta: `${archNode.file_count ?? 0} files` },
    { label: "#5 Central", ok: health.status === "online", meta: ":8080" },
    { label: "#6 DB", ok: Boolean(dbOk), meta: dbOk ? "ready" : "down" },
  ];
}

export function preferredNodeForFile(f: FileRecord): NodeRole {
  if (f.on_main) return "main";
  if (f.on_standby) return "standby";
  return "archived";
}

export function uploadFileWithProgress(
  apiBase: string,
  token: string,
  folderPath: string,
  file: File,
  onProgress: (pct: number) => void
): Promise<unknown> {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open("POST", `${apiBase}/api/files/upload`, true);
    if (token) {
      xhr.setRequestHeader("Authorization", `Bearer ${token}`);
    }
    xhr.upload.onprogress = (ev) => {
      if (ev.lengthComputable && ev.total > 0) {
        onProgress(Math.min(99, Math.round((ev.loaded / ev.total) * 100)));
      }
    };
    xhr.onload = () => {
      let data: unknown = {};
      try {
        data = xhr.responseText ? JSON.parse(xhr.responseText) : {};
      } catch {
        data = { raw: xhr.responseText };
      }
      if (xhr.status >= 200 && xhr.status < 300) {
        onProgress(100);
        resolve(data);
        return;
      }
      const errMsg =
        typeof data === "object" && data !== null && "error" in data
          ? String((data as { error: unknown }).error)
          : `HTTP ${xhr.status}`;
      reject(new Error(errMsg));
    };
    xhr.onerror = () => {
      reject(new Error("Network error while uploading file"));
    };
    const fd = new FormData();
    fd.append("folder", folderPath);
    fd.append("file", file);
    xhr.send(fd);
  });
}

export function storageCategoryForFile(name: string, contentType = ""): StorageCategory {
  const visual = fileTypeVisual(name, contentType);
  if (
    visual.tone === "pdf" ||
    visual.tone === "doc" ||
    visual.tone === "sheet" ||
    visual.tone === "slide"
  ) {
    return "documents";
  }
  if (visual.tone === "image") return "images";
  if (visual.tone === "video") return "videos";
  if (visual.tone === "audio") return "audio";
  return "other";
}

export interface StorageCategorySummary {
  key: StorageCategory;
  label: string;
  bytes: number;
  count: number;
  pct: number;
}

export interface StorageBreakdown {
  totalBytes: number;
  activeCount: number;
  deletedCount: number;
  categories: StorageCategorySummary[];
}

const STORAGE_CATEGORY_LABELS: Array<{ key: StorageCategory; label: string }> = [
  { key: "documents", label: "Documents" },
  { key: "images", label: "Images" },
  { key: "videos", label: "Videos" },
  { key: "audio", label: "Audio" },
  { key: "other", label: "Code & Other" },
];

export function computeStorageBreakdown(files: FileRecord[]): StorageBreakdown {
  const buckets: Record<StorageCategory, { bytes: number; count: number }> = {
    documents: { bytes: 0, count: 0 },
    images: { bytes: 0, count: 0 },
    videos: { bytes: 0, count: 0 },
    audio: { bytes: 0, count: 0 },
    other: { bytes: 0, count: 0 },
  };
  let totalBytes = 0;
  let activeCount = 0;
  let deletedCount = 0;

  for (const f of files) {
    if (f.deleted_from_main) {
      deletedCount++;
      continue;
    }
    activeCount++;
    const size = Math.max(0, Number(f.size) || 0);
    totalBytes += size;
    const cat = storageCategoryForFile(f.name, f.content_type);
    buckets[cat].bytes += size;
    buckets[cat].count += 1;
  }

  const categories = STORAGE_CATEGORY_LABELS.map(({ key, label }) => {
    const b = buckets[key];
    return {
      key,
      label,
      bytes: b.bytes,
      count: b.count,
      pct: totalBytes > 0 ? Math.round((b.bytes / totalBytes) * 1000) / 10 : 0,
    };
  });

  return { totalBytes, activeCount, deletedCount, categories };
}

export function describeSyncStatus(file: FileRecord): {
  kind: "synced" | "pending" | "partial" | "archived";
  label: string;
} {
  if (file.deleted_from_main) {
    return { kind: "archived", label: "Archived only" };
  }
  if (file.on_main && file.on_standby && file.on_archived) {
    return { kind: "synced", label: "Synced (3 nodes)" };
  }
  if (file.on_main && !file.on_standby && !file.on_archived) {
    return { kind: "pending", label: "Pending sync" };
  }
  return { kind: "partial", label: "Partial sync" };
}

export function dayBucketForDate(
  iso: string
): "Today" | "Yesterday" | "Previous 7 Days" | "Earlier" {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "Earlier";
  const now = new Date();
  const startToday = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  const startDay = new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
  const diffDays = Math.round((startToday - startDay) / 86400000);
  if (diffDays <= 0) return "Today";
  if (diffDays === 1) return "Yesterday";
  if (diffDays <= 7) return "Previous 7 Days";
  return "Earlier";
}

export function computeFloatingMenuStyle(
  triggerEl: HTMLElement,
  menuWidth = 232,
  menuHeight = 260
): { top: number; left: number; minWidth: number } {
  const rect = triggerEl.getBoundingClientRect();
  const pad = 12;
  const sidebar = document.querySelector(".ios-sidebar") as HTMLElement | null;
  let minLeft = pad;
  if (sidebar) {
    const sRect = sidebar.getBoundingClientRect();
    if (sRect.width > 0 && sRect.right > pad && sRect.right < window.innerWidth - menuWidth - pad) {
      minLeft = Math.max(pad, Math.round(sRect.right) + 8);
    }
  }
  const maxLeft = Math.max(pad, window.innerWidth - menuWidth - pad);
  let left = rect.right - menuWidth;
  if (left < minLeft) {
    left = rect.left;
  }
  left = Math.min(Math.max(left, minLeft), maxLeft);

  let top = rect.bottom + 6;
  if (top + menuHeight > window.innerHeight - pad) {
    top = Math.max(pad, rect.top - menuHeight - 6);
  }
  return {
    top: Math.round(top),
    left: Math.round(left),
    minWidth: menuWidth,
  };
}
