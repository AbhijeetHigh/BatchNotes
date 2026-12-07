"use client";

import { Download, ExternalLink, Loader2, X } from "lucide-react";
import { useEffect, useState } from "react";
import { downloadPdf, fetchPdfPreviewUrl } from "@/lib/api";
import type { NoteContribution } from "@/lib/subjects";
import { formatFileSize } from "@/lib/utils";
import { useToast } from "./ToastProvider";

interface PdfPreviewModalProps {
  note: NoteContribution | null;
  onClose: () => void;
}

/** Authenticated in-app PDF preview modal that loads from FastAPI without exposing tokens in URLs. */
export function PdfPreviewModal({ note, onClose }: PdfPreviewModalProps) {
  const { showToast } = useToast();
  const [blobUrl, setBlobUrl] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    if (!note) {
      setBlobUrl(null);
      setError("");
      return;
    }

    let active = true;
    let createdUrl: string | null = null;
    setLoading(true);
    setError("");
    setBlobUrl(null);

    fetchPdfPreviewUrl(note.id).then((res) => {
      if (!active) {
        if (res.ok) URL.revokeObjectURL(res.url);
        return;
      }
      setLoading(false);
      if (res.ok) {
        createdUrl = res.url;
        setBlobUrl(res.url);
      } else {
        setError(res.error);
      }
    });

    return () => {
      active = false;
      if (createdUrl) URL.revokeObjectURL(createdUrl);
    };
  }, [note]);

  useEffect(() => {
    if (!note) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [note, onClose]);

  if (!note) return null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="pdf-preview-title"
      onClick={onClose}
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-3 backdrop-blur-[2px] sm:p-6"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="flex h-[88vh] w-full max-w-5xl flex-col overflow-hidden rounded-2xl border border-border-strong bg-surface shadow-2xl"
      >
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border px-4 py-3 sm:px-5">
          <div className="min-w-0 flex-1">
            <h2 id="pdf-preview-title" className="truncate font-display text-base font-bold text-fg sm:text-lg">
              {note.topic}
            </h2>
            <p className="truncate text-xs text-fg-muted">
              {note.fileName} ({formatFileSize(note.fileSizeBytes)}) · {note.subjectCode} Module {note.moduleNumber}
            </p>
          </div>
          <div className="flex items-center gap-2">
            {blobUrl && (
              <a
                href={blobUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1.5 rounded-lg border border-border bg-bg px-3 py-1.5 text-xs font-medium text-fg hover:bg-sunken"
              >
                <ExternalLink className="size-3.5" aria-hidden="true" />
                <span className="hidden sm:inline">Open Tab</span>
              </a>
            )}
            <button
              type="button"
              onClick={async () => {
                const res = await downloadPdf(note.id, note.fileName);
                if (!res.ok) showToast(res.error || "Download failed.", "danger");
              }}
              className="inline-flex items-center gap-1.5 rounded-lg bg-primary px-3 py-1.5 text-xs font-bold text-on-primary hover:opacity-90"
            >
              <Download className="size-3.5" aria-hidden="true" />
              Download
            </button>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close PDF preview"
              className="rounded-lg border border-border p-1.5 text-fg-muted hover:bg-sunken hover:text-fg"
            >
              <X className="size-4" aria-hidden="true" />
            </button>
          </div>
        </div>

        <div className="relative flex-1 bg-sunken">
          {loading ? (
            <div className="flex h-full items-center justify-center gap-2.5 text-sm text-fg-muted">
              <Loader2 className="size-4 animate-spin text-primary" aria-hidden="true" />
              <span>Loading PDF from backend…</span>
            </div>
          ) : error ? (
            <div className="flex h-full flex-col items-center justify-center p-6 text-center">
              <p className="text-sm font-bold text-danger">{error}</p>
              <button
                type="button"
                onClick={async () => {
                  const res = await downloadPdf(note.id, note.fileName);
                  if (!res.ok) showToast(res.error || "Download failed.", "danger");
                }}
                className="mt-3 rounded-lg bg-primary px-4 py-2 text-xs font-bold text-on-primary"
              >
                Download PDF Instead
              </button>
            </div>
          ) : blobUrl ? (
            <iframe
              src={blobUrl}
              title={`PDF Preview: ${note.topic}`}
              className="h-full w-full border-0"
            />
          ) : null}
        </div>
      </div>
    </div>
  );
}
