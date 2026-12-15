"use client";

import { X, ChevronLeft, ChevronRight, ZoomIn, ZoomOut, Flag } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import {
  fetchAdminPdfPreviewUrl,
  fetchPdfPreviewUrl,
  fetchScopedModerationPdfPreviewUrl,
} from "@/lib/api";
import type { NoteContribution } from "@/lib/subjects";
import { formatFileSize } from "@/lib/utils";
import { useAuth } from "@/components/AuthContext";
import EqualizerLoader from "@/components/EqualizerLoader";
import { RoleBadge } from "@/components/RoleBadge";

declare global {
  interface Window {
    pdfjsLib?: {
      GlobalWorkerOptions: { workerSrc: string };
      getDocument: (source: { url: string }) => { promise: Promise<{
        numPages: number;
        getPage: (pageNumber: number) => Promise<{
          getViewport: (options: { scale: number }) => { width: number; height: number };
          render: (options: { canvasContext: CanvasRenderingContext2D; viewport: { width: number; height: number } }) => { promise: Promise<void> };
        }>;
      }> };
    };
  }
}

const PDFJS_VERSION = "3.11.174";
const PDFJS_SCRIPT = `https://cdnjs.cloudflare.com/ajax/libs/pdf.js/${PDFJS_VERSION}/pdf.min.js`;

function loadPdfJs(): Promise<NonNullable<Window["pdfjsLib"]>> {
  if (window.pdfjsLib) return Promise.resolve(window.pdfjsLib);
  return new Promise((resolve, reject) => {
    const existing = document.querySelector<HTMLScriptElement>('script[data-batchnotes-pdfjs="true"]');
    const script = existing ?? document.createElement("script");
    const onLoad = () => window.pdfjsLib ? resolve(window.pdfjsLib) : reject(new Error("PDF viewer failed to initialize."));
    const onError = () => reject(new Error("Could not load the secure PDF viewer. Check your connection and retry."));
    script.addEventListener("load", onLoad, { once: true });
    script.addEventListener("error", onError, { once: true });
    if (!existing) {
      script.src = PDFJS_SCRIPT;
      script.async = true;
      script.dataset.batchnotesPdfjs = "true";
      document.head.appendChild(script);
    }
  });
}

interface PdfPreviewModalProps {
  note: NoteContribution | null;
  onClose: () => void;
  adminPreview?: boolean;
  previewMode?: "normal" | "admin" | "moderation";
  onReport?: (note: NoteContribution) => void;
}

/** Authenticated, canvas-based PDF viewer. It does not expose the browser's native PDF toolbar. */
export function PdfPreviewModal({
  note,
  onClose,
  adminPreview = false,
  previewMode,
  onReport,
}: PdfPreviewModalProps) {
  const { user } = useAuth();
  const [blobUrl, setBlobUrl] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [pageCount, setPageCount] = useState(0);
  const [pageNumber, setPageNumber] = useState(1);
  const [zoom, setZoom] = useState(1);
  const [rendering, setRendering] = useState(false);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const pageHostRef = useRef<HTMLDivElement>(null);
  const pdfRef = useRef<Awaited<ReturnType<NonNullable<Window["pdfjsLib"]>["getDocument"]>["promise"]> | null>(null);

  useEffect(() => {
    if (!note) {
      setBlobUrl(null);
      setError("");
      setPageCount(0);
      setPageNumber(1);
      return;
    }
    let active = true;
    let createdUrl: string | null = null;
    setLoading(true);
    setError("");
    setBlobUrl(null);
    const effectiveMode = previewMode ?? (adminPreview ? "admin" : "normal");
    const loaderFn =
      effectiveMode === "admin"
        ? fetchAdminPdfPreviewUrl
        : effectiveMode === "moderation"
          ? fetchScopedModerationPdfPreviewUrl
          : fetchPdfPreviewUrl;
    loaderFn(note.id).then((res) => {
      if (!active) {
        if (res.ok) URL.revokeObjectURL(res.url);
        return;
      }
      if (res.ok) {
        createdUrl = res.url;
        setBlobUrl(res.url);
      } else {
        setLoading(false);
        setError(res.error);
      }
    }).catch(() => {
      if (active) {
        setLoading(false);
        setError("Could not load this PDF. Please try again.");
      }
    });
    return () => {
      active = false;
      if (createdUrl) URL.revokeObjectURL(createdUrl);
    };
  }, [note, adminPreview, previewMode]);

  useEffect(() => {
    if (!blobUrl) return;
    let active = true;
    setLoading(true);
    loadPdfJs().then(async (pdfjs) => {
      pdfjs.GlobalWorkerOptions.workerSrc = `https://cdnjs.cloudflare.com/ajax/libs/pdf.js/${PDFJS_VERSION}/pdf.worker.min.js`;
      const pdf = await pdfjs.getDocument({ url: blobUrl }).promise;
      if (!active) return;
      pdfRef.current = pdf;
      setPageCount(pdf.numPages);
      setPageNumber(1);
      setLoading(false);
    }).catch((reason: unknown) => {
      if (!active) return;
      setLoading(false);
      setError(reason instanceof Error ? reason.message : "Unable to render this PDF.");
    });
    return () => {
      active = false;
      pdfRef.current = null;
    };
  }, [blobUrl]);

  const renderPage = useCallback(async () => {
    const pdf = pdfRef.current;
    const canvas = canvasRef.current;
    const host = pageHostRef.current;
    if (!pdf || !canvas || !host || !pageCount) return;
    setRendering(true);
    try {
      const page = await pdf.getPage(pageNumber);
      const base = page.getViewport({ scale: 1 });
      const fitScale = Math.max(0.35, (host.clientWidth - 24) / base.width);
      const viewport = page.getViewport({ scale: fitScale * zoom });
      const ratio = window.devicePixelRatio || 1;
      const context = canvas.getContext("2d");
      if (!context) throw new Error("Canvas rendering is unavailable.");
      canvas.width = Math.floor(viewport.width * ratio);
      canvas.height = Math.floor(viewport.height * ratio);
      canvas.style.width = `${viewport.width}px`;
      canvas.style.height = `${viewport.height}px`;
      context.setTransform(ratio, 0, 0, ratio, 0, 0);
      await page.render({ canvasContext: context, viewport }).promise;
    } catch {
      setError("This page could not be rendered. Please reload the preview.");
    } finally {
      setRendering(false);
    }
  }, [pageCount, pageNumber, zoom]);

  useEffect(() => {
    void renderPage();
  }, [renderPage]);

  useEffect(() => {
    if (!note) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
      if ((e.ctrlKey || e.metaKey) && ["s", "p", "u"].includes(e.key.toLowerCase())) {
        e.preventDefault();
        e.stopPropagation();
      }
      if (e.key === "ArrowLeft") setPageNumber((p) => Math.max(1, p - 1));
      if (e.key === "ArrowRight") setPageNumber((p) => Math.min(pageCount || 1, p + 1));
    };
    const onContextMenu = (e: MouseEvent) => e.preventDefault();
    window.addEventListener("keydown", onKey, true);
    window.addEventListener("contextmenu", onContextMenu);
    return () => {
      window.removeEventListener("keydown", onKey, true);
      window.removeEventListener("contextmenu", onContextMenu);
    };
  }, [note, onClose, pageCount]);

  if (!note) return null;
  const watermark = user?.studentId?.trim() || "Registered viewer";

  return (
    <div role="dialog" aria-modal="true" aria-labelledby="pdf-preview-title"
      onClick={onClose}
      className="fixed inset-0 z-50 flex items-center justify-center bg-backdrop p-3 backdrop-blur-[2px] sm:p-6">
      <div onClick={(e) => e.stopPropagation()}
        className="flex h-[90vh] w-full max-w-5xl flex-col overflow-hidden rounded-2xl border border-border-strong bg-raised shadow-2xl">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border px-4 py-3 sm:px-5">
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-2">
              <h2 id="pdf-preview-title" className="truncate font-display text-base font-bold text-fg sm:text-lg">{note.topic}</h2>
              <RoleBadge uploadedAsRole={note.uploadedAsRole} section={note.contributorSection} />
            </div>
            <p className="truncate text-xs text-fg-muted">{note.fileName} ({formatFileSize(note.fileSizeBytes)}) · {note.subjectCode} Module {note.moduleNumber}</p>
          </div>
          <div className="flex items-center gap-2">
            {!adminPreview && previewMode !== "moderation" && onReport && (
              <button
                type="button"
                onClick={() => onReport(note)}
                className="inline-flex min-h-9 items-center gap-1.5 rounded-lg border border-border bg-surface px-2.5 py-1 text-xs font-medium text-fg-muted hover:bg-sunken hover:text-fg"
              >
                <Flag className="size-3.5 text-warning" aria-hidden="true" />
                Report
              </button>
            )}
            <span className="rounded-full border border-border bg-sunken px-2.5 py-1 text-[10px] font-bold uppercase tracking-wider text-fg-muted">View only</span>
            <button type="button" onClick={onClose} aria-label="Close PDF preview" className="rounded-lg border border-border p-1.5 text-fg-muted hover:bg-sunken hover:text-fg"><X className="size-4" aria-hidden="true" /></button>
          </div>
        </div>

        <div className="flex items-center justify-between gap-2 border-b border-border bg-surface px-3 py-2">
          <div className="flex items-center gap-2">
            <button type="button" disabled={pageNumber <= 1 || loading} onClick={() => setPageNumber((p) => Math.max(1, p - 1))} aria-label="Previous page" className="rounded-md border border-border p-1.5 disabled:opacity-40"><ChevronLeft className="size-4" /></button>
            <span className="min-w-20 text-center text-xs tabular-nums text-fg-muted">{pageCount ? `Page ${pageNumber} / ${pageCount}` : "— / —"}</span>
            <button type="button" disabled={!pageCount || pageNumber >= pageCount || loading} onClick={() => setPageNumber((p) => Math.min(pageCount, p + 1))} aria-label="Next page" className="rounded-md border border-border p-1.5 disabled:opacity-40"><ChevronRight className="size-4" /></button>
          </div>
          <div className="flex items-center gap-2">
            <button type="button" disabled={zoom <= 0.7} onClick={() => setZoom((z) => Math.max(0.7, Number((z - 0.15).toFixed(2))))} aria-label="Zoom out" className="rounded-md border border-border p-1.5 disabled:opacity-40"><ZoomOut className="size-4" /></button>
            <span className="w-12 text-center text-xs tabular-nums text-fg-muted">{Math.round(zoom * 100)}%</span>
            <button type="button" disabled={zoom >= 2} onClick={() => setZoom((z) => Math.min(2, Number((z + 0.15).toFixed(2))))} aria-label="Zoom in" className="rounded-md border border-border p-1.5 disabled:opacity-40"><ZoomIn className="size-4" /></button>
          </div>
        </div>

        <div ref={pageHostRef} className="relative flex-1 overflow-auto bg-sunken p-3"
          onContextMenu={(e) => e.preventDefault()} style={{ userSelect: "none" }}>
          {loading ? (
            <EqualizerLoader
              size="md"
              label="Loading secure preview…"
              slowHint="The server is waking up. This can take up to a minute."
              className="h-full"
            />
          ) : error ? <div className="flex h-full items-center justify-center p-6 text-center text-sm font-semibold text-danger">{error}</div>
            : <div className="relative mx-auto w-fit shadow-lg">
                <canvas ref={canvasRef} aria-label={`PDF page ${pageNumber}`} className="block bg-white" />
                <div aria-hidden="true" className="pointer-events-none absolute inset-0 grid grid-cols-2 grid-rows-3 overflow-hidden opacity-[0.17]">
                  {Array.from({ length: 6 }, (_, index) => <div key={index} className="flex items-center justify-center -rotate-[28deg] whitespace-nowrap text-center text-[10px] font-black tracking-widest text-slate-900">BATCHNOTES · VIEW ONLY · {watermark}</div>)}
                </div>
              </div>}
          {rendering && !loading && (
            <div className="absolute right-5 top-5 rounded-full bg-black/75 px-3 py-1 text-[10px] font-semibold text-white">
              <EqualizerLoader size="sm" label="Rendering…" />
            </div>
          )}
        </div>
        <div className="border-t border-border bg-surface px-4 py-2 text-center text-[10px] text-fg-muted">
          View-only preview · Watermarked for {watermark} · Screenshots and external recording cannot be fully blocked on laptops.
        </div>
      </div>
    </div>
  );
}
