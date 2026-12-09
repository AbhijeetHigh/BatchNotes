"use client";

import { motion } from "motion/react";
import type { LucideIcon } from "lucide-react";
import type { ReactNode } from "react";
import { AnimatedFigure } from "@/components/TypeMotion";
import { cn } from "@/lib/utils";

/** Subtle, reduced-motion-safe entrance wrapper without hiding SSR text at opacity 0. */
export function PageEnter({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <motion.div
      initial={{ y: 6 }}
      animate={{ y: 0 }}
      transition={{ duration: 0.22, ease: "easeOut" }}
      className={className}
    >
      {children}
    </motion.div>
  );
}

interface StatTileProps {
  label: string;
  value: string | number;
  meta: string;
  icon: LucideIcon;
  tone?: "primary" | "accent" | "success" | "teal" | "indigo" | "neutral";
}

/** Crisp KPI stat tile with balanced tonal indicator and tabular figures. */
export function StatTile({ label, value, meta, icon: Icon, tone = "primary" }: StatTileProps) {
  const toneStyles =
    tone === "accent"
      ? { icon: "bg-accent-soft text-accent border-accent/20", strip: "bg-accent" }
      : tone === "success"
        ? { icon: "bg-success-soft text-success border-success/20", strip: "bg-success" }
        : tone === "teal"
          ? { icon: "bg-teal-soft text-teal border-teal/20", strip: "bg-teal" }
          : tone === "indigo"
            ? { icon: "bg-indigo-soft text-indigo border-indigo/20", strip: "bg-indigo" }
            : { icon: "bg-primary-soft text-primary border-primary/20", strip: "bg-primary" };

  return (
    <div className="relative overflow-hidden rounded-xl border border-border bg-surface p-5 shadow-xs transition-[border-color,box-shadow] duration-150 hover:border-border-strong">
      <span className={cn("absolute inset-x-0 top-0 h-0.5", toneStyles.strip)} aria-hidden="true" />
      <div className="flex items-center justify-between gap-2">
        <span className="text-xs font-semibold text-fg-muted">{label}</span>
        <span className={cn("grid size-9 place-items-center rounded-lg border", toneStyles.icon)}>
          <Icon className="size-4" aria-hidden="true" />
        </span>
      </div>
      <div className="mt-3 font-display text-3xl font-bold tabular-nums text-fg">
        {typeof value === "number" ? <AnimatedFigure value={value} /> : value}
      </div>
      <p className="mt-1 text-xs text-fg-subtle">{meta}</p>
    </div>
  );
}

interface BarItem {
  label: string;
  count: number;
  tone?: "primary" | "accent" | "success" | "teal" | "indigo" | "danger";
}

/** Animated horizontal progress distribution using GPU transform scaleX. */
export function CoverageBarList({ items }: { items: BarItem[] }) {
  const max = Math.max(1, ...items.map((item) => item.count));

  return (
    <div className="space-y-3">
      {items.map((item) => {
        const ratio = item.count / max;
        const fillClass =
          item.tone === "accent"
            ? "bg-accent"
            : item.tone === "success"
              ? "bg-success"
              : item.tone === "teal"
                ? "bg-teal"
                : item.tone === "indigo"
                  ? "bg-indigo"
                  : item.tone === "danger"
                    ? "bg-danger"
                    : "bg-primary";

        return (
          <div key={item.label} className="space-y-1">
            <div className="flex items-center justify-between text-xs">
              <span className="font-semibold text-fg">{item.label}</span>
              <span className="font-mono font-medium tabular-nums text-fg-muted">
                {item.count}
              </span>
            </div>
            <div className="h-2 overflow-hidden rounded-full bg-sunken">
              <motion.div
                initial={{ scaleX: 0 }}
                animate={{ scaleX: ratio }}
                transition={{ duration: 0.45, ease: "easeOut" }}
                style={{ transformOrigin: "left" }}
                className={cn("h-full w-full rounded-full", fillClass)}
              />
            </div>
          </div>
        );
      })}
    </div>
  );
}

interface TabOption<T extends string> {
  value: T;
  label: string;
  count?: number;
}

/** Reusable Motion tab switcher using shared layoutId pill. */
export function AnimatedCategoryTabs<T extends string>({
  options,
  value,
  onChange,
  layoutId,
  ariaLabel,
}: {
  options: TabOption<T>[];
  value: T;
  onChange: (value: T) => void;
  layoutId: string;
  ariaLabel: string;
}) {
  return (
    <div
      role="tablist"
      aria-label={ariaLabel}
      className="inline-flex flex-wrap gap-1 rounded-xl border border-border bg-sunken p-1"
    >
      {options.map((opt) => {
        const active = value === opt.value;
        return (
          <button
            key={opt.value}
            type="button"
            role="tab"
            aria-selected={active}
            onClick={() => onChange(opt.value)}
            className={cn(
              "relative inline-flex h-9 items-center gap-1.5 rounded-lg px-3.5 text-xs font-bold transition-colors",
              active ? "text-on-primary" : "text-fg-muted hover:text-fg",
            )}
          >
            {active && (
              <motion.span
                layoutId={layoutId}
                transition={{ type: "spring", bounce: 0.2, visualDuration: 0.28 }}
                className="absolute inset-0 rounded-lg bg-primary shadow-xs"
                aria-hidden="true"
              />
            )}
            <span className="relative z-10 whitespace-nowrap">{opt.label}</span>
            {typeof opt.count === "number" && (
              <span
                className={cn(
                  "relative z-10 rounded-full px-1.5 py-0.5 font-mono text-[11px] tabular-nums",
                  active ? "bg-on-primary/20 text-on-primary" : "bg-sunken text-fg-subtle",
                )}
              >
                {opt.count}
              </span>
            )}
          </button>
        );
      })}
    </div>
  );
}
