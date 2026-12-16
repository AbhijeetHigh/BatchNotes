"use client";

import { useEffect, useState } from "react";

interface NetworkInfo {
  saveData?: boolean;
  effectiveType?: string;
}

/**
 * Gates WebGL/Three.js scenes so reduced-motion, Save-Data, 2g/3g, and non-WebGL2
 * devices never download or execute the 3D bundle.
 */
export function useCanRender3D(): boolean {
  const [canRender, setCanRender] = useState(false);

  useEffect(() => {
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;

    const conn = (navigator as Navigator & { connection?: NetworkInfo }).connection;
    if (conn?.saveData || conn?.effectiveType === "2g" || conn?.effectiveType === "3g") return;

    if (typeof navigator.hardwareConcurrency === "number" && navigator.hardwareConcurrency <= 4) {
      return;
    }
    const devMem = (navigator as Navigator & { deviceMemory?: number }).deviceMemory;
    if (typeof devMem === "number" && devMem <= 4) {
      return;
    }

    try {
      const canvas = document.createElement("canvas");
      if (!canvas.getContext("webgl2")) return;
    } catch {
      return;
    }

    setCanRender(true);
  }, []);

  return canRender;
}
