"use client";

import { Loader2, X } from "lucide-react";
import { useEffect, useState } from "react";
import { fetchPdfPreviewUrl } from "@/lib/api";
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
      if ((e.ctrlKey || e.metaKey) && ["s", "p", "u"].includes(e.key.toLowerCase())) {
        e.preventDefault();
        e.stopPropagation();
      }
    };
    const onContextMenu = (e: MouseEvent) => e.preventDefault();
    window.addEventListener("keydown", onKey, true);
    window.addEventListener("contextmenu", onContextMenu);
    return () => {
      window.removeEventListener("keydown", onKey, true);
      window.removeEventListener("contextmenu", onContextMenu);
    };
  }, [note, onClose]);

  if (!note) return null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="pdf-preview-title"
      onClick={onClose}
      className="fixed inset-0 z-50 flex items-center justify-center bg-backdrop p-3 backdrop-blur-[2px] sm:p-6"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="flex h-[88vh] w-full max-w-5xl flex-col overflow-hidden rounded-2xl border border-border-strong bg-raised shadow-2xl"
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
            <span className="rounded-full border border-border bg-sunken px-2.5 py-1 text-[10px] font-bold uppercase tracking-wider text-fg-muted">
              View only
            </span>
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

            </div>
          ) : blobUrl ? (
            <div className="relative h-full w-full overflow-hidden" onContextMenu={(e) => e.preventDefault()}>
              <iframe
                src={`${blobUrl}#toolbar=0&navpanes=0`}
                title={`View-only PDF: ${note.topic}`}
                className="h-full w-full border-0"
                referrerPolicy="no-referrer"
              />
              <div aria-hidden="true" className="pointer-events-none absolute inset-0 z-10 grid grid-cols-2 grid-rows-3 overflow-hidden opacity-[0.13]">
                {Array.from({ length: 6 }, (_, index) => (
                  <div key={index} className="flex items-center justify-center -rotate-[28deg] whitespace-nowrap text-xs font-black tracking-widest text-slate-900">
                    BATCHNOTES · VIEW ONLY · ${note.contributorStudentId || note.contributorSection || note.id}
                  </div>
                ))}
              </div>
            </div>
          ) : null}
        </div>
      </div>
    </div>
  );
}
