"use client";

import type { MotionValue } from "motion/react";
import { useEffect, useRef, useState } from "react";
import * as THREE from "three";

interface ScrollArchitectureSceneProps {
  /** Scroll progress (0..1) across the pinned workflow section. */
  progress: MotionValue<number>;
  /** Explicit stage override (0, 1, or 2) when clicked or focused on reduced motion. */
  activeStage: number;
  className?: string;
}

function readPaletteTokens() {
  const styles = getComputedStyle(document.documentElement);
  const primary = styles.getPropertyValue("--primary").trim() || "#1e3a5f";
  const accent = styles.getPropertyValue("--accent").trim() || "#b45309";
  const borderStrong = styles.getPropertyValue("--border-strong").trim() || "#8fa0b6";
  const surface = styles.getPropertyValue("--surface").trim() || "#fcfdfe";
  const isDark = document.documentElement.classList.contains("dark");
  return { primary, accent, borderStrong, surface, isDark };
}

/** Scroll-synchronized 3D layer stack illustrating Raw PDF preservation, PyMuPDF parsing, and CSE 1-5 AI synthesis. */
export function ScrollArchitectureScene({
  progress,
  activeStage,
  className = "",
}: ScrollArchitectureSceneProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const scrollProgressRef = useRef(0);
  const stageRef = useRef(activeStage);
  const [webglFailed, setWebglFailed] = useState(false);

  useEffect(() => {
    stageRef.current = activeStage;
  }, [activeStage]);

  useEffect(() => {
    scrollProgressRef.current = progress.get();
    return progress.on("change", (latest) => {
      scrollProgressRef.current = latest;
    });
  }, [progress]);

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    const useAntialias =
      !window.matchMedia("(pointer: coarse)").matches && window.innerWidth >= 768;

    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({
        antialias: useAntialias,
        alpha: true,
        powerPreference: "high-performance",
      });
    } catch {
      setWebglFailed(true);
      return;
    }

    const prefersReducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const initialTokens = readPaletteTokens();

    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.5));
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.domElement.style.display = "block";
    renderer.domElement.style.width = "100%";
    renderer.domElement.style.height = "100%";
    renderer.domElement.setAttribute("aria-hidden", "true");
    container.replaceChildren(renderer.domElement);

    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(34, 1, 0.1, 40);
    camera.position.set(0, 0.9, 7.2);
    camera.lookAt(0, 0, 0);

    const rig = new THREE.Group();
    rig.rotation.set(0.36, -0.52, 0);
    scene.add(rig);

    const ambientLight = new THREE.AmbientLight(0xffffff, initialTokens.isDark ? 0.9 : 1.25);
    scene.add(ambientLight);

    const keyLight = new THREE.DirectionalLight(initialTokens.primary, 1.65);
    keyLight.position.set(4, 6, 5);
    scene.add(keyLight);

    const accentLight = new THREE.DirectionalLight(initialTokens.accent, 1.25);
    accentLight.position.set(-5, 2, 4);
    scene.add(accentLight);

    // Three exploded architectural layers stacked vertically:
    // 0: Original Preserved PDF Base
    // 1: PyMuPDF Token Extraction Lattice
    // 2: AI Verification & Cross-Section Crown
    const plateGeom = new THREE.BoxGeometry(2.65, 0.08, 2.0);
    const plateEdgeGeom = new THREE.EdgesGeometry(plateGeom);

    const baseFillMat = new THREE.MeshPhysicalMaterial({
      color: new THREE.Color(initialTokens.surface),
      transparent: true,
      opacity: initialTokens.isDark ? 0.34 : 0.82,
      roughness: 0.25,
      metalness: 0.1,
    });
    const baseEdgeMat = new THREE.LineBasicMaterial({
      color: new THREE.Color(initialTokens.primary),
      transparent: true,
      opacity: 0.8,
    });
    const baseLayer = new THREE.Group();
    const basePlate = new THREE.Mesh(plateGeom, baseFillMat);
    basePlate.add(new THREE.LineSegments(plateEdgeGeom, baseEdgeMat));
    baseLayer.add(basePlate);
    rig.add(baseLayer);

    // Middle layer: structured grid extraction matrix
    const middleLayer = new THREE.Group();
    const gridHelper = new THREE.GridHelper(2.4, 8, initialTokens.primary, initialTokens.borderStrong);
    middleLayer.add(gridHelper);

    const scanBeamGeom = new THREE.BoxGeometry(2.5, 0.035, 0.06);
    const scanBeamMat = new THREE.MeshBasicMaterial({
      color: new THREE.Color(initialTokens.accent),
      transparent: true,
      opacity: 0.9,
    });
    const scanBeam = new THREE.Mesh(scanBeamGeom, scanBeamMat);
    middleLayer.add(scanBeam);
    rig.add(middleLayer);

    // Top layer: AI Rectified Crown + 5 CSE convergence pillars
    const topLayer = new THREE.Group();
    const topFillMat = new THREE.MeshPhysicalMaterial({
      color: new THREE.Color(initialTokens.accent),
      transparent: true,
      opacity: 0.25,
      roughness: 0.2,
      metalness: 0.18,
    });
    const topEdgeMat = new THREE.LineBasicMaterial({
      color: new THREE.Color(initialTokens.accent),
      transparent: true,
      opacity: 0.95,
    });
    const topPlate = new THREE.Mesh(plateGeom, topFillMat);
    topPlate.add(new THREE.LineSegments(plateEdgeGeom, topEdgeMat));
    topLayer.add(topPlate);

    const pillarGeom = new THREE.CylinderGeometry(0.055, 0.055, 0.34, 8);
    const pillarMat = new THREE.MeshStandardMaterial({
      color: new THREE.Color(initialTokens.primary),
      emissive: new THREE.Color(initialTokens.primary),
      emissiveIntensity: 0.25,
      roughness: 0.3,
    });
    const pillars: THREE.Mesh[] = [];
    for (let i = 0; i < 5; i++) {
      const p = new THREE.Mesh(pillarGeom, pillarMat);
      p.position.set((i - 2) * 0.44, 0.22, 0);
      topLayer.add(p);
      pillars.push(p);
    }
    rig.add(topLayer);

    // Outer calibrated framing wires
    const guideBoxGeom = new THREE.BoxGeometry(2.9, 2.5, 2.25);
    const guideEdgeGeom = new THREE.EdgesGeometry(guideBoxGeom);
    const guideMat = new THREE.LineBasicMaterial({
      color: new THREE.Color(initialTokens.borderStrong),
      transparent: true,
      opacity: 0.28,
    });
    const guideFrame = new THREE.LineSegments(guideEdgeGeom, guideMat);
    rig.add(guideFrame);

    const syncTheme = () => {
      const next = readPaletteTokens();
      keyLight.color.set(next.primary);
      accentLight.color.set(next.accent);
      ambientLight.intensity = next.isDark ? 0.9 : 1.25;
      baseFillMat.color.set(next.surface);
      baseFillMat.opacity = next.isDark ? 0.34 : 0.82;
      baseEdgeMat.color.set(next.primary);
      scanBeamMat.color.set(next.accent);
      topFillMat.color.set(next.accent);
      topEdgeMat.color.set(next.accent);
      pillarMat.color.set(next.primary);
      pillarMat.emissive.set(next.primary);
      guideMat.color.set(next.borderStrong);
    };

    const themeObserver = new MutationObserver(syncTheme);
    themeObserver.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ["class"],
    });

    const handleResize = () => {
      const width = container.clientWidth || 1;
      const height = container.clientHeight || 1;
      camera.aspect = width / height;
      camera.updateProjectionMatrix();
      renderer.setSize(width, height, false);
    };

    const resizeObserver = new ResizeObserver(handleResize);
    resizeObserver.observe(container);
    handleResize();

    let elapsed = 0;
    let lastTimestamp = performance.now();

    const updatePose = (time: number, dt: number) => {
      // Combine real scroll progress with explicit stage anchor for keyboard/reduced-motion accessibility
      const rawScroll = scrollProgressRef.current;
      const stageTarget = stageRef.current / 2;
      const p = prefersReducedMotion ? stageTarget : rawScroll > 0.02 ? rawScroll : stageTarget * 0.35;

      const lerpAlpha = 1 - Math.exp(-6 * dt);

      // Explode distance widens smoothly in stage 2 (extraction/verification) then locks tight in stage 3
      const spreadFactor = p < 0.55 ? 0.65 + p * 1.15 : 1.28 - (p - 0.55) * 0.72;
      baseLayer.position.y += (-spreadFactor - baseLayer.position.y) * lerpAlpha;
      middleLayer.position.y += (0 - middleLayer.position.y) * lerpAlpha;
      topLayer.position.y += (spreadFactor - topLayer.position.y) * lerpAlpha;

      // Scan beam travels across extracted PDF token plane during stage 1..2
      const scanPos = Math.sin(time * 1.9 + p * 5.0) * 0.9;
      scanBeam.position.z = scanPos;
      scanBeam.position.y = 0.04;

      // Subtle pillars rise during stage 3 synthesis
      const synthesisWeight = Math.max(0, Math.min(1, (p - 0.5) * 2.2));
      for (let i = 0; i < 5; i++) {
        const targetScaleY = 0.35 + synthesisWeight * (0.75 + Math.sin(time * 2 + i * 0.7) * 0.2);
        pillars[i].scale.y += (targetScaleY - pillars[i].scale.y) * lerpAlpha;
      }

      const targetRigY = -0.52 + p * Math.PI * 0.65 + Math.sin(time * 0.25) * 0.08;
      const targetRigX = 0.36 - p * 0.1;
      rig.rotation.y += (targetRigY - rig.rotation.y) * lerpAlpha;
      rig.rotation.x += (targetRigX - rig.rotation.x) * lerpAlpha;
    };

    let isInViewport = true;
    let isTabVisible = !document.hidden;
    let fpsWindowStart = 0;
    let fpsFrames = 0;
    let lowFpsStrikes = 0;
    let warmupUntil = performance.now() + 3000;

    const resetFpsWatch = (now: number) => {
      fpsWindowStart = now;
      fpsFrames = 0;
      lowFpsStrikes = 0;
      warmupUntil = now + 3000;
    };

    const tick = (now: number) => {
      const dt = Math.min(0.05, Math.max(0.001, (now - lastTimestamp) / 1000));
      lastTimestamp = now;

      if (now >= warmupUntil) {
        if (fpsWindowStart === 0) fpsWindowStart = now;
        fpsFrames += 1;
        const windowMs = now - fpsWindowStart;
        if (windowMs >= 2000) {
          const avgFps = (fpsFrames * 1000) / windowMs;
          if (avgFps < 15) {
            lowFpsStrikes += 1;
            if (lowFpsStrikes >= 2) {
              renderer.setAnimationLoop(null);
              setWebglFailed(true);
              return;
            }
          } else {
            lowFpsStrikes = 0;
          }
          fpsWindowStart = now;
          fpsFrames = 0;
        }
      }

      elapsed += dt;
      updatePose(elapsed, dt);
      renderer.render(scene, camera);
    };

    const syncLoop = () => {
      if (prefersReducedMotion) return;
      if (isInViewport && isTabVisible) {
        const now = performance.now();
        lastTimestamp = now;
        resetFpsWatch(now);
        renderer.setAnimationLoop(tick);
      } else {
        renderer.setAnimationLoop(null);
      }
    };

    const intersectionObserver = new IntersectionObserver(
      (entries) => {
        isInViewport = entries.some((entry) => entry.isIntersecting);
        syncLoop();
      },
      { threshold: 0.01 },
    );
    intersectionObserver.observe(container);

    const onVisibilityChange = () => {
      isTabVisible = !document.hidden;
      syncLoop();
    };
    document.addEventListener("visibilitychange", onVisibilityChange);

    if (prefersReducedMotion) {
      updatePose(0, 1);
      renderer.render(scene, camera);
    } else {
      syncLoop();
    }

    return () => {
      renderer.setAnimationLoop(null);
      intersectionObserver.disconnect();
      document.removeEventListener("visibilitychange", onVisibilityChange);
      themeObserver.disconnect();
      resizeObserver.disconnect();
      plateGeom.dispose();
      plateEdgeGeom.dispose();
      baseFillMat.dispose();
      baseEdgeMat.dispose();
      gridHelper.dispose();
      scanBeamGeom.dispose();
      scanBeamMat.dispose();
      topFillMat.dispose();
      topEdgeMat.dispose();
      pillarGeom.dispose();
      pillarMat.dispose();
      guideBoxGeom.dispose();
      guideEdgeGeom.dispose();
      guideMat.dispose();
      renderer.dispose();
    };
  }, []);

  if (webglFailed) {
    return (
      <div
        aria-hidden="true"
        className={`flex flex-col items-center justify-center gap-3 p-6 ${className}`}
      >
        <div className="w-48 rounded-lg border border-accent bg-surface px-4 py-2 text-center text-xs font-semibold text-fg">
          AI Verification Guide
        </div>
        <div className="w-48 rounded-lg border border-primary bg-surface px-4 py-2 text-center text-xs font-semibold text-fg-muted">
          PyMuPDF Text Layer
        </div>
        <div className="w-48 rounded-lg border border-border bg-surface px-4 py-2 text-center text-xs font-semibold text-fg-subtle">
          Preserved Source PDF
        </div>
      </div>
    );
  }

  return (
    <div
      ref={containerRef}
      role="img"
      aria-label="Scroll-driven 3D visualization of the three BatchNotes verification layers: preserved PDF base, PyMuPDF extracted token plane, and five-section AI synthesis crown"
      className={`relative select-none ${className}`}
    />
  );
}
