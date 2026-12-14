"use client";

import { useEffect, useState } from "react";
import { cn } from "@/lib/utils";

type Props = {
  label?: string;
  size?: "sm" | "md" | "lg";
  fullScreen?: boolean;
  slowHint?: string;
  slowAfterMs?: number;
  className?: string;
};

const SIZE = { sm: "h-4 gap-0.5", md: "h-8 gap-1", lg: "h-14 gap-1.5" } as const;
const BAR = { sm: "w-0.5", md: "w-1.5", lg: "w-2.5" } as const;
const DELAYS = [0, 0.15, 0.3, 0.1, 0.25];

/** CSS-only five-bar equalizer loader styled with BatchNotes light/dark theme tokens. */
export default function EqualizerLoader({
  label = "Loading",
  size = "md",
  fullScreen = false,
  slowHint,
  slowAfterMs = 6000,
  className = "",
}: Props) {
  const [slow, setSlow] = useState(false);

  useEffect(() => {
    setSlow(false);
    if (!slowHint) return;
    const t = window.setTimeout(() => setSlow(true), slowAfterMs);
    return () => window.clearTimeout(t);
  }, [slowHint, slowAfterMs]);

  const inline = size === "sm" && !fullScreen;

  return (
    <div
      role="status"
      aria-live="polite"
      className={cn(
        inline
          ? "inline-flex items-center justify-center gap-2 text-current"
          : "flex flex-col items-center justify-center gap-3 px-4 text-center text-primary",
        fullScreen && "fixed inset-0 z-50 min-h-screen bg-bg",
        className,
      )}
    >
      <div className={cn("flex shrink-0 items-end", SIZE[size])} aria-hidden="true">
        {DELAYS.map((d, i) => (
          <span
            key={i}
            className={cn("eq-bar h-full rounded-full bg-current", BAR[size])}
            style={{ animationDelay: `${d}s` }}
          />
        ))}
      </div>
      {label ? (
        inline ? (
          <span className="text-current">{label}</span>
        ) : (
          <p className="text-sm font-medium text-fg-muted">{label}</p>
        )
      ) : null}
      {slow && slowHint && (
        <p className="max-w-xs text-xs text-fg-subtle">{slowHint}</p>
      )}
    </div>
  );
}
