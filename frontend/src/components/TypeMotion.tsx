"use client";

import { animate, AnimatePresence, motion, useInView, useReducedMotion } from "motion/react";
import { useEffect, useRef, useState } from "react";
import { cn } from "@/lib/utils";

interface AnimatedHeadlineProps {
  text: string;
  as?: "h1" | "h2" | "h3";
  className?: string;
  delay?: number;
  scrollTriggered?: boolean;
}

const EASE_OUT_EXPO: [number, number, number, number] = [0.22, 1, 0.36, 1];

/** Word-by-word masked rising reveal for headings, preserving natural wrapping and screen-reader semantics. */
export function AnimatedHeadline({
  text,
  as = "h2",
  className,
  delay = 0,
  scrollTriggered = true,
}: AnimatedHeadlineProps) {
  const words = text.split(" ");
  const prefersReduced = useReducedMotion();

  const inner = words.map((word, idx) => (
    <span key={`${word}-${idx}`} className="inline-block overflow-hidden align-bottom">
      <motion.span
        className="inline-block"
        initial={prefersReduced ? false : { y: "34%", opacity: 0.28 }}
        animate={scrollTriggered || prefersReduced ? undefined : { y: "0%", opacity: 1 }}
        whileInView={scrollTriggered && !prefersReduced ? { y: "0%", opacity: 1 } : undefined}
        viewport={scrollTriggered ? { once: true, amount: 0.3 } : undefined}
        transition={{
          duration: 0.44,
          delay: delay + idx * 0.045,
          ease: EASE_OUT_EXPO,
        }}
      >
        {word}
      </motion.span>
      {idx < words.length - 1 ? " " : ""}
    </span>
  ));

  if (as === "h1") {
    return (
      <h1 aria-label={text} className={className}>
        {inner}
      </h1>
    );
  }
  if (as === "h3") {
    return (
      <h3 aria-label={text} className={className}>
        {inner}
      </h3>
    );
  }
  return (
    <h2 aria-label={text} className={className}>
      {inner}
    </h2>
  );
}

interface AnimatedFigureProps {
  value: number;
  prefix?: string;
  suffix?: string;
  className?: string;
}

/** Tabular numerical count-up triggered when scrolled into view, honoring reduced motion. */
export function AnimatedFigure({
  value,
  prefix = "",
  suffix = "",
  className,
}: AnimatedFigureProps) {
  const ref = useRef<HTMLSpanElement>(null);
  const inView = useInView(ref, { once: true, amount: 0.5 });
  const prefersReduced = useReducedMotion();
  const [display, setDisplay] = useState(value);

  useEffect(() => {
    if (prefersReduced) {
      setDisplay(value);
      return;
    }
    if (!inView) return;
    const controls = animate(0, value, {
      duration: 0.85,
      ease: EASE_OUT_EXPO,
      onUpdate: (latest) => {
        setDisplay(Math.round(latest));
      },
    });
    return () => controls.stop();
  }, [value, inView, prefersReduced]);

  return (
    <span ref={ref} className={cn("tabular-nums", className)}>
      {prefix}
      {display}
      {suffix}
    </span>
  );
}

interface AnimatedTitleSwapProps {
  valueKey: string;
  text: string;
  as?: "h2" | "h3" | "p";
  className?: string;
}

/** Masked typographic swap animation when switching tabs, modes, or selected course titles. */
export function AnimatedTitleSwap({
  valueKey,
  text,
  as = "h3",
  className,
}: AnimatedTitleSwapProps) {
  const Tag = as;
  const prefersReduced = useReducedMotion();

  return (
    <div className="overflow-hidden">
      <AnimatePresence mode="wait" initial={false}>
        <motion.div
          key={valueKey}
          initial={prefersReduced ? false : { y: 8, opacity: 0.2 }}
          animate={{ y: 0, opacity: 1 }}
          exit={prefersReduced ? undefined : { y: -8, opacity: 0.2 }}
          transition={{ duration: 0.2, ease: EASE_OUT_EXPO }}
        >
          <Tag className={className}>{text}</Tag>
        </motion.div>
      </AnimatePresence>
    </div>
  );
}

interface NavUnderlineLinkProps {
  href: string;
  label: string;
  className?: string;
}

/** Anchor link paired with a GPU-accelerated scaleX underline animation on hover/focus. */
export function NavUnderlineLink({ href, label, className }: NavUnderlineLinkProps) {
  return (
    <a
      href={href}
      className={cn(
        "group relative inline-flex flex-col py-1 whitespace-nowrap text-sm font-medium text-fg-muted transition-colors hover:text-fg",
        className,
      )}
    >
      <span>{label}</span>
      <span
        aria-hidden="true"
        className="h-0.5 w-full origin-left scale-x-0 rounded-full bg-accent transition-transform duration-200 ease-out group-hover:scale-x-100 group-focus-visible:scale-x-100"
      />
    </a>
  );
}
