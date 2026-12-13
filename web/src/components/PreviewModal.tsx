"use client";

import React, { useEffect, useMemo, useState } from "react";
import {
  decodeUTF8Text,
  detectPreviewCategory,
  fileDownloadUrl,
  fileExtension,
  fileIconForName,
  formatBytes,
  formatHexDump,
  parseCSV,
  renderSimpleMarkdown,
} from "@/lib/api";
import { FileRecord, NodeRole } from "@/lib/types";

export type PreviewSource =
  | { kind: "remote"; file: FileRecord; node: NodeRole }
  | { kind: "local"; localFile: File };

interface PreviewModalProps {
  isAdmin?: boolean;
  canEditRemote?: boolean;
  source: PreviewSource | null;
  apiBase: string;
  token: string;
  remoteFiles: FileRecord[];
  onClose: () => void;
  onNavigateRemote: (file: FileRecord) => void;
  onChangeNode: (node: NodeRole) => void;
  onEditRemote: (file: FileRecord) => void;
  onNotify: (msg: string, isError?: boolean) => void;
}

export function PreviewModal({
  isAdmin = false,
  canEditRemote = false,
  source,
  apiBase,
  token,
  remoteFiles,
  onClose,
  onNavigateRemote,
  onChangeNode,
  onEditRemote,
  onNotify,
}: PreviewModalProps) {
  const [zoom, setZoom] = useState(1);
  const [rawMode, setRawMode] = useState(false);
  const [localUrl, setLocalUrl] = useState("");
  const [loading, setLoading] = useState(false);
  const [loadError, setLoadError] = useState("");
  const [bytes, setBytes] = useState<Uint8Array | null>(null);

  const fileMeta = useMemo(() => {
    if (!source) return null;
    if (source.kind === "local") {
      return {
        id: 0,
        name: source.localFile.name,
        size: source.localFile.size,
        contentType: source.localFile.type || "application/octet-stream",
        sha256: "",
        onMain: false,
      };
    }
    return {
      id: source.file.id,
      name: source.file.name,
      size: source.file.size,
      contentType: source.file.content_type || "application/octet-stream",
      sha256: source.file.sha256,
      onMain: source.file.on_main,
    };
  }, [source]);

  useEffect(() => {
    setZoom(1);
    setRawMode(false);
    setBytes(null);
    setLoadError("");

    if (!source) {
      setLocalUrl("");
      return;
    }

    let created = "";
    if (source.kind === "local") {
      created = URL.createObjectURL(source.localFile);
      setLocalUrl(created);
    } else {
      setLocalUrl("");
    }

    return () => {
      if (created) URL.revokeObjectURL(created);
    };
  }, [source]);

  const archiveFallbackVersion =
    source?.kind === "remote" &&
    source.node === "archived" &&
    !source.file.on_archived &&
    source.file.current_version > 0
      ? source.file.current_version
      : undefined;

  const inlineUrl = useMemo(() => {
    if (!source) return "";
    if (source.kind === "local") return localUrl;
    return fileDownloadUrl(
      apiBase,
      source.file.id,
      source.node,
      token,
      true,
      archiveFallbackVersion
    );
  }, [source, localUrl, apiBase, token, archiveFallbackVersion]);

  const downloadUrl = useMemo(() => {
    if (!source) return "";
    if (source.kind === "local") return localUrl;
    return fileDownloadUrl(
      apiBase,
      source.file.id,
      source.node,
      token,
      false,
      archiveFallbackVersion
    );
  }, [source, localUrl, apiBase, token, archiveFallbackVersion]);

  const category = useMemo(() => {
    if (!fileMeta) return "probe" as const;
    return detectPreviewCategory(fileMeta.name, fileMeta.contentType);
  }, [fileMeta]);

  useEffect(() => {
    if (!source || !fileMeta) return;
    if (category === "image" || category === "pdf" || category === "video" || category === "audio") {
      setLoading(false);
      return;
    }
    if (source.kind === "remote" && !inlineUrl) return;

    let cancelled = false;
    setLoading(true);
    setLoadError("");

    (async () => {
      try {
        let arr: Uint8Array;
        if (source.kind === "local") {
          arr = new Uint8Array(await source.localFile.arrayBuffer());
        } else {
          const resp = await fetch(inlineUrl);
          if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
          arr = new Uint8Array(await resp.arrayBuffer());
        }
        if (!cancelled) {
          setBytes(arr);
        }
      } catch (err) {
        if (!cancelled) {
          setLoadError(err instanceof Error ? err.message : "Failed to load file");
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [source, fileMeta, category, inlineUrl]);

  const remoteIdx = useMemo(() => {
    if (!source || source.kind !== "remote") return -1;
    return remoteFiles.findIndex((x) => x.id === source.file.id);
  }, [source, remoteFiles]);

  useEffect(() => {
    if (!source) return;
    function onKey(e: KeyboardEvent) {
      if (e.key === "Escape") {
        onClose();
      } else if (e.key === "ArrowLeft" && remoteIdx > 0) {
        onNavigateRemote(remoteFiles[remoteIdx - 1]);
      } else if (e.key === "ArrowRight" && remoteIdx >= 0 && remoteIdx < remoteFiles.length - 1) {
        onNavigateRemote(remoteFiles[remoteIdx + 1]);
      }
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [source, remoteIdx, remoteFiles, onClose, onNavigateRemote]);

  if (!source || !fileMeta) return null;

  const ext = (fileExtension(fileMeta.name) || "FILE").toUpperCase();
  const decodedText = bytes ? decodeUTF8Text(bytes) : null;
  const isTextRender = bytes !== null && (category !== "probe" || decodedText !== null);
  const textValue =
    isTextRender && bytes
      ? decodedText !== null
        ? decodedText
        : new TextDecoder("utf-8", { fatal: false }).decode(bytes.subarray(0, 256 * 1024))
      : null;

  let formattedJson = textValue || "";
  if (category === "json" && textValue) {
    try {
      formattedJson = JSON.stringify(JSON.parse(textValue), null, 2);
    } catch {
      formattedJson = textValue;
    }
  }

  return (
    <div
      id="preview-modal"
      className="preview-scrim"
      role="dialog"
      aria-modal="true"
      aria-labelledby="preview-filename"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="preview-topbar">
        <div className="preview-title-group">
          <span className="material-symbols-rounded">{fileIconForName(fileMeta.name)}</span>
          <span id="preview-filename" className="preview-filename">
            {fileMeta.name}
          </span>
          <span className="preview-ext-pill">{ext}</span>
        </div>

        <div className="preview-node-tabs">
          {source.kind === "local" ? (
            <span className="preview-node-btn active">Local Queue Draft</span>
          ) : isAdmin ? (
            (
              [
                { role: "main", label: "#2 Main", ok: source.file.on_main },
                { role: "standby", label: "#3 Standby", ok: source.file.on_standby },
                {
                  role: "archived",
                  label: "#4 Archived",
                  ok: source.file.on_archived || source.file.current_version > 0,
                },
              ] as const
            )
              .filter((n) => n.ok)
              .map((n) => (
                <button
                  key={n.role}
                  type="button"
                  className={`preview-node-btn ${source.node === n.role ? "active" : ""}`}
                  onClick={() => onChangeNode(n.role)}
                >
                  {n.label}
                </button>
              ))
          ) : null}
        </div>

        <div className="preview-actions">
          <button
            type="button"
            className="preview-icon-btn"
            title="Previous"
            aria-label="Previous file"
            disabled={source.kind !== "remote" || remoteIdx <= 0}
            onClick={() => remoteIdx > 0 && onNavigateRemote(remoteFiles[remoteIdx - 1])}
          >
            <span className="material-symbols-rounded">chevron_left</span>
          </button>
          <button
            type="button"
            className="preview-icon-btn"
            title="Next"
            aria-label="Next file"
            disabled={
              source.kind !== "remote" ||
              remoteIdx < 0 ||
              remoteIdx >= remoteFiles.length - 1
            }
            onClick={() =>
              remoteIdx >= 0 &&
              remoteIdx < remoteFiles.length - 1 &&
              onNavigateRemote(remoteFiles[remoteIdx + 1])
            }
          >
            <span className="material-symbols-rounded">chevron_right</span>
          </button>
          <a
            className="preview-icon-btn"
            href={inlineUrl || "#"}
            target="_blank"
            rel="noreferrer"
            title="Open"
            aria-label="Open in new tab"
          >
            <span className="material-symbols-rounded">open_in_new</span>
          </a>
          <a
            className="preview-icon-btn"
            href={downloadUrl || "#"}
            download={fileMeta.name}
            target="_blank"
            rel="noreferrer"
            title="Download"
            aria-label="Download"
          >
            <span className="material-symbols-rounded">download</span>
          </a>
          <button
            type="button"
            className="preview-icon-btn"
            title="Close"
            aria-label="Close preview"
            onClick={onClose}
          >
            <span className="material-symbols-rounded">close</span>
          </button>
        </div>
      </div>

      <div
        className="preview-stage"
        onClick={(e) => {
          if (e.target === e.currentTarget) onClose();
        }}
      >
        {category === "image" && inlineUrl && (
          <div className="preview-image-frame">
            <img
              className="preview-image-el"
              src={inlineUrl}
              alt={fileMeta.name}
              style={{ transform: `scale(${zoom})` }}
            />
          </div>
        )}

        {category === "pdf" && inlineUrl && (
          <iframe className="preview-pdf-frame" src={inlineUrl} title={fileMeta.name} />
        )}

        {category === "video" && inlineUrl && (
          <video className="preview-video-el" src={inlineUrl} controls playsInline />
        )}

        {category === "audio" && inlineUrl && (
          <div className="preview-audio-card">
            <span className="material-symbols-rounded">audio_file</span>
            <strong>{fileMeta.name}</strong>
            <audio src={inlineUrl} controls />
          </div>
        )}

        {loading && <div className="muted">Loading file preview...</div>}

        {!loading && loadError && (
          <div className="preview-binary-card">
            <strong>Preview failed: {loadError}</strong>
          </div>
        )}

        {!loading && !loadError && textValue !== null && (
          <div className="preview-doc-card">
            {category === "csv" && !rawMode ? (
              (() => {
                const rows = parseCSV(
                  textValue,
                  fileExtension(fileMeta.name) === "tsv" ? "\t" : ","
                );
                const head = rows[0] || [];
                const body = rows.slice(1);
                return (
                  <table className="preview-csv-table">
                    <thead>
                      <tr>
                        {head.map((c, i) => (
                          <th key={i}>{c}</th>
                        ))}
                      </tr>
                    </thead>
                    <tbody>
                      {body.map((r, ri) => (
                        <tr key={ri}>
                          {r.map((c, ci) => (
                            <td key={ci}>{c}</td>
                          ))}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                );
              })()
            ) : category === "markdown" && !rawMode ? (
              <div
                className="preview-md-body"
                dangerouslySetInnerHTML={{ __html: renderSimpleMarkdown(textValue) }}
              />
            ) : (
              <pre className="preview-code-lines">
                {category === "json" && !rawMode ? formattedJson : textValue}
                {bytes && bytes.length > 512 * 1024
                  ? "\n\n[Preview truncated at 512 KB - click Download for full file]"
                  : ""}
              </pre>
            )}
          </div>
        )}

        {!loading && !loadError && bytes && textValue === null && (
          <div className="preview-binary-card">
            <div className="binary-card-top">
              <div className="binary-ext-tile">{ext.slice(0, 6)}</div>
              <div>
                <strong>{fileMeta.name}</strong>
                <div className="body-small muted">
                  {fileMeta.contentType} · {formatBytes(fileMeta.size)}
                </div>
              </div>
            </div>
            <div className="body-small muted">
              Binary file header preview (first {Math.min(bytes.length, 512)} bytes):
            </div>
            <pre className="hex-dump-box">{formatHexDump(bytes, 512)}</pre>
            <div className="toolbar-actions">
              <a
                className="md-btn md-btn-sm md-btn-filled"
                href={downloadUrl || "#"}
                download={fileMeta.name}
                target="_blank"
                rel="noreferrer"
              >
                <span className="material-symbols-rounded">download</span>
                <span>Download File</span>
              </a>
            </div>
          </div>
        )}
      </div>

      <div className="preview-footer">
        <div className="preview-meta tabular-num">
          {formatBytes(fileMeta.size)} · {fileMeta.contentType}
          {fileMeta.sha256 ? ` · SHA-256 ${fileMeta.sha256.slice(0, 12)}...` : ""}
        </div>

        <div className="preview-tools">
          {category === "image" && (
            <>
              <button
                type="button"
                className="preview-tool-btn"
                onClick={() => setZoom((z) => Math.max(0.25, +(z - 0.25).toFixed(2)))}
              >
                - Zoom
              </button>
              <button type="button" className="preview-tool-btn" onClick={() => setZoom(1)}>
                {Math.round(zoom * 100)}%
              </button>
              <button
                type="button"
                className="preview-tool-btn"
                onClick={() => setZoom((z) => Math.min(4, +(z + 0.25).toFixed(2)))}
              >
                + Zoom
              </button>
            </>
          )}

          {(category === "csv" || category === "json" || category === "markdown") &&
            textValue !== null && (
              <button
                type="button"
                className={`preview-tool-btn ${rawMode ? "active" : ""}`}
                onClick={() => setRawMode((r) => !r)}
              >
                {rawMode ? "View Formatted" : "View Raw"}
              </button>
            )}

          {textValue !== null && (
            <button
              type="button"
              className="preview-tool-btn"
              onClick={async () => {
                try {
                  await navigator.clipboard.writeText(textValue);
                  onNotify("Copied file content to clipboard");
                } catch {
                  onNotify("Clipboard copy unavailable", true);
                }
              }}
            >
              Copy Text
            </button>
          )}

          {textValue !== null &&
            source.kind === "remote" &&
            source.file.on_main &&
            canEditRemote && (
              <button
                type="button"
                className="preview-tool-btn"
                onClick={() => {
                  onClose();
                  onEditRemote(source.file);
                }}
              >
                Edit Content
              </button>
            )}
        </div>
      </div>
    </div>
  );
}
