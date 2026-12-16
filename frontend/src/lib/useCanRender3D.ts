"use client";

import { useEffect, useState } from "react";

interface NetworkInfo {
  saveData?: boolean;
  effectiveType?: string;
}

/**
 * Capability gate for landing-page Three.js scenes.
 * Skips WebGL on reduced-motion, Save-Data, 2g/3g, genuinely constrained
 * hardware (<=2 cores or <=2 GB RAM), or devices without WebGL.
 * Defers enabling by one animation frame so first paint is never blocked.
 */
export function useCanRender3D(): boolean {
  const [canRender, setCanRender] = useState(false);

  useEffect(() => {
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;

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
    const rafId = window.requestAnimationFrame(() => {
      if (!cancelled) setCanRender(true);
    });

    return () => {
      cancelled = true;
      window.cancelAnimationFrame(rafId);
    };
  }, []);

  return canRender;
}
