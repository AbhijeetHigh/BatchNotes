"use client";

import { ArrowUpIcon, CheckIcon, XIcon } from "lucide-react";
import * as React from "react";
import { cn, formatFileSize } from "@/lib/utils";

interface FileDropzoneProps {
  file: File | null;
  onFileChange: (file: File | null) => void;
  maxSize?: number;
  disabled?: boolean;
  errorMessage?: string;
}

export function FileDropzone({
  file,
  onFileChange,
  maxSize = 25 * 1024 * 1024,
  disabled = false,
  errorMessage,
}: FileDropzoneProps) {
  const inputRef = React.useRef<HTMLInputElement>(null);
  const depth = React.useRef(0);
  const [drag, setDrag] = React.useState<"idle" | "accept" | "reject">("idle");
  const [localError, setLocalError] = React.useState("");
  const [announce, setAnnounce] = React.useState("");
  const id = React.useId();

  React.useEffect(() => {
    if (file) setLocalError("");
  }, [file]);

  const validateAndSet = (incoming: File | null) => {
    if (!incoming) return;
    const isPdf = incoming.type === "application/pdf" || incoming.name.toLowerCase().endsWith(".pdf");
    if (!isPdf) {
      setLocalError("Only .pdf files are accepted.");
      onFileChange(null);
      setAnnounce("File rejected. Only PDF files are accepted.");
      return;
    }
    if (incoming.size === 0) {
      setLocalError("The selected PDF file is empty.");
      onFileChange(null);
      return;
    }
    if (incoming.size > maxSize) {
      setLocalError(`File exceeds maximum size (${formatFileSize(maxSize)}).`);
      onFileChange(null);
      return;
    }
    setLocalError("");
    onFileChange(incoming);
    setAnnounce(`Selected ${incoming.name}, ${formatFileSize(incoming.size)}`);
  };

  const dragKind = (e: React.DragEvent): "accept" | "reject" => {
    const items = Array.from(e.dataTransfer.items ?? []).filter((i) => i.kind === "file");
    if (!items.length) return "accept";
    if (items.length > 1) return "reject";
    return !items[0].type || items[0].type === "application/pdf" ? "accept" : "reject";
  };

  const open = () => !disabled && inputRef.current?.click();
  const over = drag !== "idle";
  const reject = drag === "reject";
  const shownError = localError || errorMessage;

  return (
    <div className="w-full">
      <input
        id={`${id}-input`}
        ref={inputRef}
        type="file"
        className="sr-only"
        tabIndex={-1}
        accept=".pdf,application/pdf"
        disabled={disabled}
        onChange={(e) => {
          if (e.target.files?.[0]) validateAndSet(e.target.files[0]);
          e.target.value = "";
        }}
      />
      <div
        id="contrib-dropzone"
        role="button"
        tabIndex={disabled ? -1 : 0}
        aria-disabled={disabled || undefined}
        aria-describedby={`${id}-hint`}
        onClick={open}
        onKeyDown={(e) => {
          if (e.key === "Enter" || e.key === " ") {
            e.preventDefault();
            open();
          }
        }}
        onDragEnter={(e) => {
          e.preventDefault();
          if (disabled) return;
          depth.current += 1;
          setDrag(dragKind(e));
        }}
        onDragOver={(e) => {
          e.preventDefault();
          e.dataTransfer.dropEffect = reject || disabled ? "none" : "copy";
        }}
        onDragLeave={() => {
          depth.current = Math.max(0, depth.current - 1);
          if (depth.current === 0) setDrag("idle");
        }}
        onDrop={(e) => {
          e.preventDefault();
          depth.current = 0;
          setDrag("idle");
          if (!disabled && e.dataTransfer.files?.[0]) {
            validateAndSet(e.dataTransfer.files[0]);
          }
        }}
        className={cn(
          "group/drop relative isolate flex w-full cursor-pointer flex-col items-center justify-center gap-3 overflow-hidden rounded-xl px-6 py-8 text-center outline-none transition-colors duration-150",
          "bg-bg focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2",
          !over && "hover:bg-sunken/60",
          over && !reject && "bg-accent-soft/60",
          reject && "bg-danger-soft",
          disabled && "pointer-events-none opacity-50",
        )}
      >
        <svg aria-hidden="true" className="pointer-events-none absolute inset-[0.5px] size-[calc(100%-1px)] overflow-visible">
          <rect
            width="100%"
            height="100%"
            rx="11.5"
            fill="none"
            strokeWidth="1.25"
            strokeDasharray="6 5"
            className={cn(
              "transition-[stroke] duration-150",
              reject || shownError
                ? "stroke-danger"
                : over
                  ? "stroke-accent"
                  : "stroke-border-strong group-hover/drop:stroke-primary",
              over && !reject && "animate-[dash-march_0.6s_linear_infinite]",
            )}
          />
        </svg>
        <div
          aria-hidden="true"
          className={cn(
            "absolute inset-0 -z-10 bg-dots opacity-0 transition-opacity duration-200 [mask-image:radial-gradient(60%_70%_at_50%_45%,black,transparent)]",
            over && "opacity-100",
          )}
        />
        <span
          className={cn(
            "grid size-10 place-items-center rounded-[10px] border shadow-xs transition-all duration-200",
            reject
              ? "border-danger/40 bg-surface text-danger"
              : over
                ? "-translate-y-0.5 border-accent bg-accent text-on-accent"
                : "border-border bg-surface text-fg-muted group-hover/drop:text-primary",
          )}
        >
          {reject ? <XIcon className="size-4" aria-hidden="true" /> : <ArrowUpIcon className="size-4" aria-hidden="true" />}
        </span>
        <div className="space-y-1">
          <p className="text-sm font-bold text-fg">
            {reject ? "Only a single PDF file is accepted" : over ? "Release to attach PDF" : "Drop your lecture PDF here"}
          </p>
          <p id={`${id}-hint`} className="text-xs text-fg-muted">
            <span className="font-semibold text-primary underline underline-offset-2">Browse</span> or drag here · PDF up to{" "}
            {formatFileSize(maxSize)}
          </p>
        </div>
      </div>

      {shownError && (
        <p role="alert" className="mt-2 text-xs font-medium text-danger">
          {shownError}
        </p>
      )}

      {file && !shownError && (
        <div className="mt-3 flex items-center gap-3 rounded-xl border border-border bg-surface p-2.5 pr-3 shadow-xs animate-[rise-in_200ms_var(--ease-hairline)_both]">
          <span className="grid size-10 shrink-0 place-items-center rounded-lg border border-border bg-sunken font-mono text-[10px] font-semibold text-primary">
            PDF
          </span>
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-2">
              <p className="truncate text-sm font-medium text-fg">{file.name}</p>
              <span className="grid size-4 shrink-0 animate-[pop-in_220ms_var(--ease-hairline)_both] place-items-center rounded-full bg-success text-white">
                <CheckIcon className="size-2.5" strokeWidth={3} aria-hidden="true" />
              </span>
            </div>
            <p className="mt-0.5 text-xs tabular-nums text-fg-muted">{formatFileSize(file.size)} · Ready to upload</p>
          </div>
          <button
            type="button"
            onClick={() => {
              setLocalError("");
              onFileChange(null);
            }}
            aria-label={`Remove ${file.name}`}
            className="grid size-7 place-items-center rounded-md text-fg-subtle hover:bg-sunken hover:text-fg"
          >
            <XIcon className="size-4" aria-hidden="true" />
          </button>
        </div>
      )}

      <span className="sr-only" aria-live="polite">
        {announce}
      </span>
    </div>
  );
}
