"use client";

import { useEffect, useState } from "react";

interface NetworkInfo {
  saveData?: boolean;
  effectiveType?: string;
}

export type ThreeDCapability = "pending" | "yes" | "no";

/**
 * Capability gate for landing-page Three.js scenes.
 * Returns "pending" during SSR/first paint, "no" on reduced-motion, Save-Data,
 * 2g/3g, genuinely constrained hardware (<=2 cores or <=2 GB RAM), or missing
 * WebGL, and "yes" after one animation frame on capable devices.
 */
export function use3DCapability(): ThreeDCapability {
  const [status, setStatus] = useState<ThreeDCapability>("pending");

  useEffect(() => {
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      setStatus("no");
      return;
    }

    const conn = (navigator as Navigator & { connection?: NetworkInfo }).connection;
    if (conn?.saveData || conn?.effectiveType === "2g" || conn?.effectiveType === "3g") {
      setStatus("no");
      return;
    }

    if (typeof navigator.hardwareConcurrency === "number" && navigator.hardwareConcurrency <= 2) {
      setStatus("no");
      return;
    }
    const devMem = (navigator as Navigator & { deviceMemory?: number }).deviceMemory;
    if (typeof devMem === "number" && devMem <= 2) {
      setStatus("no");
      return;
    }

    try {
      const canvas = document.createElement("canvas");
      const gl = canvas.getContext("webgl2") || canvas.getContext("webgl");
      if (!gl) {
        setStatus("no");
        return;
      }
    } catch {
      setStatus("no");
      return;
    }

    let cancelled = false;
    const rafId = window.requestAnimationFrame(() => {
      if (!cancelled) setStatus("yes");
    });

    return () => {
      cancelled = true;
      window.cancelAnimationFrame(rafId);
    };
  }, []);

  return status;
}

export function useCanRender3D(): boolean {
  return use3DCapability() === "yes";
}
