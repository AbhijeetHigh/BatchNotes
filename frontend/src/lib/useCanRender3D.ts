"use client";

import { useEffect, useState } from "react";

interface NetworkInfo {
  saveData?: boolean;
  effectiveType?: string;
}

export const THREE_D_DISABLED_SESSION_KEY = "batchnotes_3d_disabled";

/**
 * Capability gate for landing-page Three.js scenes.
 * Skips WebGL on reduced-motion, Save-Data, 2g/3g, genuinely constrained
 * hardware (<=2 cores or <=2 GB RAM), devices without WebGL, or sessions
 * that tripped the runtime FPS watchdog.
 * Defers enabling until after first paint so LCP is never blocked.
 */
export function useCanRender3D(): boolean {
  const [canRender, setCanRender] = useState(false);

  useEffect(() => {
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;

    try {
      if (sessionStorage.getItem(THREE_D_DISABLED_SESSION_KEY) === "1") return;
    } catch {
      // sessionStorage may be unavailable in restricted contexts
    }

    const conn = (navigator as Navigator & { connection?: NetworkInfo }).connection;
    if (conn?.saveData || conn?.effectiveType === "2g" || conn?.effectiveType === "3g") return;

    if (typeof navigator.hardwareConcurrency === "number" && navigator.hardwareConcurrency <= 2) {
      return;
    }
    const devMem = (navigator as Navigator & { deviceMemory?: number }).deviceMemory;
    if (typeof devMem === "number" && devMem <= 2) {
      return;
    }

    try {
      const canvas = document.createElement("canvas");
      const gl = canvas.getContext("webgl2") || canvas.getContext("webgl");
      if (!gl) return;
    } catch {
      return;
    }

    let cancelled = false;
    let idleId: number | null = null;
    let timeoutId: ReturnType<typeof setTimeout> | null = null;

    const rafId = window.requestAnimationFrame(() => {
      if (cancelled) return;
      const enable = () => {
        if (!cancelled) setCanRender(true);
      };
      if (typeof window.requestIdleCallback === "function") {
        idleId = window.requestIdleCallback(enable, { timeout: 250 });
      } else {
        timeoutId = setTimeout(enable, 40);
      }
    });

    return () => {
      cancelled = true;
      window.cancelAnimationFrame(rafId);
      if (idleId !== null && typeof window.cancelIdleCallback === "function") {
        window.cancelIdleCallback(idleId);
      }
      if (timeoutId !== null) clearTimeout(timeoutId);
    };
  }, []);

  return canRender;
}
