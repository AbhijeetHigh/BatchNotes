"use client";

import type { MotionValue } from "motion/react";
import { useEffect, useRef, useState } from "react";
import * as THREE from "three";

interface HeroSceneProps {
  /** Index of the active engineering programme, or null for the default orbit. */
  activeProgrammeIndex?: number | null;
  /** Optional scroll progress (0..1) to gently expand folio elevation and camera parallax on scroll. */
  scrollProgress?: MotionValue<number>;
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

function createRoundedSlabGeometry(width: number, height: number, depth: number, radius: number) {
  const shape = new THREE.Shape();
  const hw = width / 2;
  const hh = height / 2;
  shape.moveTo(-hw + radius, -hh);
  shape.lineTo(hw - radius, -hh);
  shape.quadraticCurveTo(hw, -hh, hw, -hh + radius);
  shape.lineTo(hw, hh - radius);
  shape.quadraticCurveTo(hw, hh, hw - radius, hh);
  shape.lineTo(-hw + radius, hh);
  shape.quadraticCurveTo(-hw, hh, -hw, hh - radius);
  shape.lineTo(-hw, -hh + radius);
  shape.quadraticCurveTo(-hw, -hh, -hw + radius, -hh);

  const geom = new THREE.ExtrudeGeometry(shape, {
    depth,
    bevelEnabled: true,
    bevelThickness: 0.018,
    bevelSize: 0.018,
    bevelSegments: 2,
    curveSegments: 8,
  });
  geom.rotateX(Math.PI / 2);
  geom.center();
  return geom;
}

/** Flagship 3D academic lattice showcasing 4 MAKAUT syllabus folios, a calibrated wireframe core, and 10 orbital programme beacons. */
export function HeroScene({
  activeProgrammeIndex = null,
  scrollProgress,
  className = "",
}: HeroSceneProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const activeProgrammeRef = useRef<number | null>(activeProgrammeIndex);
  const scrollRef = useRef(0);
  const [webglFailed, setWebglFailed] = useState(false);
  const [ready, setReady] = useState(false);

  useEffect(() => {
    activeProgrammeRef.current = activeProgrammeIndex;
  }, [activeProgrammeIndex]);

  useEffect(() => {
    if (!scrollProgress) return;
    scrollRef.current = scrollProgress.get();
    return scrollProgress.on("change", (latest) => {
      scrollRef.current = latest;
    });
  }, [scrollProgress]);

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
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = initialTokens.isDark ? 1.15 : 1.05;
    renderer.domElement.style.display = "block";
    renderer.domElement.style.width = "100%";
    renderer.domElement.style.height = "100%";
    renderer.domElement.setAttribute("aria-hidden", "true");
    container.replaceChildren(renderer.domElement);

    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(36, 1, 0.1, 50);
    camera.position.set(0, 0.65, 8.2);
    camera.lookAt(0, 0, 0);

    const rootGroup = new THREE.Group();
    rootGroup.rotation.set(0.32, -0.45, 0.04);
    scene.add(rootGroup);

    // Three-point architectural lighting
    const ambientLight = new THREE.AmbientLight(0xffffff, initialTokens.isDark ? 0.95 : 1.35);
    scene.add(ambientLight);

    const keyLight = new THREE.DirectionalLight(initialTokens.primary, 1.85);
    keyLight.position.set(5, 7, 6);
    scene.add(keyLight);

    const brassRimLight = new THREE.DirectionalLight(initialTokens.accent, 1.35);
    brassRimLight.position.set(-6, -2, 5);
    scene.add(brassRimLight);

    const topFillLight = new THREE.PointLight(0xffffff, 0.85, 18);
    topFillLight.position.set(0, 4.5, 2.5);
    scene.add(topFillLight);

    // 1. Four beveled translucent MAKAUT syllabus folios
    const folioGroup = new THREE.Group();
    rootGroup.add(folioGroup);

    const folioGeom = createRoundedSlabGeometry(2.8, 2.05, 0.055, 0.14);
    const folioEdgeGeom = new THREE.EdgesGeometry(folioGeom);
    const folioFillMaterials: THREE.MeshPhysicalMaterial[] = [];
    const folioEdgeMaterials: THREE.LineBasicMaterial[] = [];
    const folioMeshes: THREE.Mesh[] = [];

    for (let i = 0; i < 4; i++) {
      const isLead = i === 0;
      const fillMat = new THREE.MeshPhysicalMaterial({
        color: new THREE.Color(isLead ? initialTokens.accent : initialTokens.surface),
        transparent: true,
        opacity: isLead ? 0.24 : initialTokens.isDark ? 0.26 : 0.72,
        roughness: 0.22,
        metalness: 0.08,
        clearcoat: 0.45,
        clearcoatRoughness: 0.25,
      });
      const edgeMat = new THREE.LineBasicMaterial({
        color: new THREE.Color(isLead ? initialTokens.accent : initialTokens.primary),
        transparent: true,
        opacity: isLead ? 0.95 : 0.68,
      });

      const sheet = new THREE.Mesh(folioGeom, fillMat);
      sheet.position.y = (i - 1.5) * 0.48;
      sheet.rotation.y = (i - 1.5) * 0.08;

      const edges = new THREE.LineSegments(folioEdgeGeom, edgeMat);
      sheet.add(edges);

      folioFillMaterials.push(fillMat);
      folioEdgeMaterials.push(edgeMat);
      folioMeshes.push(sheet);
      folioGroup.add(sheet);
    }

    // 2. Central calibrated wireframe icosahedron indexing core
    const coreGeom = new THREE.IcosahedronGeometry(0.42, 1);
    const coreWireGeom = new THREE.EdgesGeometry(coreGeom);
    const coreMat = new THREE.MeshStandardMaterial({
      color: new THREE.Color(initialTokens.accent),
      emissive: new THREE.Color(initialTokens.accent),
      emissiveIntensity: 0.35,
      roughness: 0.2,
      metalness: 0.65,
      transparent: true,
      opacity: 0.78,
    });
    const coreWireMat = new THREE.LineBasicMaterial({
      color: new THREE.Color(initialTokens.primary),
      transparent: true,
      opacity: 0.5,
    });
    const coreMesh = new THREE.Mesh(coreGeom, coreMat);
    const coreWire = new THREE.LineSegments(coreWireGeom, coreWireMat);
    coreMesh.add(coreWire);
    rootGroup.add(coreMesh);

    // 3. Dual tilted brass + slate architectural gyroscope rings
    const outerRingGeom = new THREE.TorusGeometry(2.85, 0.014, 10, 112);
    const outerRingMat = new THREE.MeshBasicMaterial({
      color: new THREE.Color(initialTokens.borderStrong),
      transparent: true,
      opacity: 0.55,
    });
    const outerRing = new THREE.Mesh(outerRingGeom, outerRingMat);
    outerRing.rotation.x = Math.PI / 2.22;
    rootGroup.add(outerRing);

    const innerRingGeom = new THREE.TorusGeometry(2.26, 0.011, 10, 96);
    const innerRingMat = new THREE.MeshBasicMaterial({
      color: new THREE.Color(initialTokens.accent),
      transparent: true,
      opacity: 0.48,
    });
    const innerRing = new THREE.Mesh(innerRingGeom, innerRingMat);
    innerRing.rotation.set(Math.PI / 2.65, 0.38, 0.14);
    rootGroup.add(innerRing);

    // 4. Ten interactive orbital engineering programme nodes + dynamic vector links
    const orbitGroup = new THREE.Group();
    rootGroup.add(orbitGroup);

    const nodeGeom = new THREE.OctahedronGeometry(0.18, 0);
    const nodeEdgeGeom = new THREE.EdgesGeometry(nodeGeom);
    const nodeMeshes: THREE.Mesh[] = [];
    const nodeMaterials: THREE.MeshStandardMaterial[] = [];
    const nodeBaseAngles = Array.from({ length: 10 }, (_, idx) => (idx * Math.PI * 2) / 10);

    const rayPositions = new Float32Array(10 * 2 * 3);
    const rayGeom = new THREE.BufferGeometry();
    const rayAttr = new THREE.BufferAttribute(rayPositions, 3);
    rayGeom.setAttribute("position", rayAttr);
    const rayMat = new THREE.LineBasicMaterial({
      color: new THREE.Color(initialTokens.primary),
      transparent: true,
      opacity: 0.28,
    });
    const rayLines = new THREE.LineSegments(rayGeom, rayMat);
    orbitGroup.add(rayLines);

    for (let i = 0; i < 10; i++) {
      const mat = new THREE.MeshStandardMaterial({
        color: new THREE.Color(initialTokens.primary),
        emissive: new THREE.Color(initialTokens.primary),
        emissiveIntensity: 0.18,
        roughness: 0.25,
        metalness: 0.35,
      });
      const node = new THREE.Mesh(nodeGeom, mat);
      const nodeWire = new THREE.LineSegments(nodeEdgeGeom, folioEdgeMaterials[0]);
      node.add(nodeWire);

      const angle = nodeBaseAngles[i];
      const rx = 2.85;
      const nx = Math.cos(angle) * rx;
      const ny = Math.sin(angle * 2) * 0.45;
      const nz = Math.sin(angle) * rx * 0.72;
      node.position.set(nx, ny, nz);

      rayPositions[i * 6 + 3] = nx;
      rayPositions[i * 6 + 4] = ny;
      rayPositions[i * 6 + 5] = nz;

      nodeMaterials.push(mat);
      nodeMeshes.push(node);
      orbitGroup.add(node);
    }
    rayAttr.needsUpdate = true;

    // 5. Subtle ambient field calibration points
    const particleCount = 48;
    const particlePositions = new Float32Array(particleCount * 3);
    for (let i = 0; i < particleCount; i++) {
      const phi = (i / particleCount) * Math.PI * 2;
      const r = 3.2 + (i % 5) * 0.36;
      particlePositions[i * 3 + 0] = Math.cos(phi * 1.7) * r;
      particlePositions[i * 3 + 1] = ((i % 7) - 3) * 0.55;
      particlePositions[i * 3 + 2] = Math.sin(phi * 1.3) * r * 0.75;
    }
    const particleGeom = new THREE.BufferGeometry();
    particleGeom.setAttribute("position", new THREE.BufferAttribute(particlePositions, 3));
    const particleMat = new THREE.PointsMaterial({
      color: new THREE.Color(initialTokens.borderStrong),
      size: 0.045,
      transparent: true,
      opacity: 0.48,
    });
    const particles = new THREE.Points(particleGeom, particleMat);
    rootGroup.add(particles);

    const currentAccent = new THREE.Color(initialTokens.accent);
    const currentPrimary = new THREE.Color(initialTokens.primary);
    const currentSurface = new THREE.Color(initialTokens.surface);

    const syncThemeColors = () => {
      const next = readPaletteTokens();
      currentAccent.set(next.accent);
      currentPrimary.set(next.primary);
      currentSurface.set(next.surface);

      renderer.toneMappingExposure = next.isDark ? 1.15 : 1.05;
      ambientLight.intensity = next.isDark ? 0.95 : 1.35;
      keyLight.color.copy(currentPrimary);
      brassRimLight.color.copy(currentAccent);
      outerRingMat.color.set(next.borderStrong);
      innerRingMat.color.copy(currentAccent);
      coreMat.color.copy(currentAccent);
      coreMat.emissive.copy(currentAccent);
      coreWireMat.color.copy(currentPrimary);
      rayMat.color.copy(currentPrimary);
      particleMat.color.set(next.borderStrong);

      for (let idx = 0; idx < folioFillMaterials.length; idx++) {
        const isLead = idx === 0;
        folioFillMaterials[idx].color.copy(isLead ? currentAccent : currentSurface);
        folioFillMaterials[idx].opacity = isLead ? 0.24 : next.isDark ? 0.26 : 0.72;
        folioEdgeMaterials[idx].color.copy(isLead ? currentAccent : currentPrimary);
      }
    };

    const themeObserver = new MutationObserver(syncThemeColors);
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

    let pointerX = 0;
    let pointerY = 0;
    const onPointerMove = (e: PointerEvent) => {
      const rect = container.getBoundingClientRect();
      if (!rect.width || !rect.height) return;
      pointerX = ((e.clientX - rect.left) / rect.width - 0.5) * 2;
      pointerY = ((e.clientY - rect.top) / rect.height - 0.5) * 2;
    };
    const onPointerLeave = () => {
      pointerX = 0;
      pointerY = 0;
    };
    container.addEventListener("pointermove", onPointerMove, { passive: true });
    container.addEventListener("pointerleave", onPointerLeave, { passive: true });

    let elapsed = 0;
    let lastTimestamp = performance.now();

    const applyVisualState = (time: number, dt: number) => {
      const activeIdx = activeProgrammeRef.current;
      const scrollBoost = scrollRef.current;
      const lerpAlpha = 1 - Math.exp(-5.5 * dt);

      const targetRotY = -0.45 + pointerX * 0.24 + scrollBoost * 0.65 + Math.sin(time * 0.3) * 0.14;
      const targetRotX = 0.32 + pointerY * 0.15 - scrollBoost * 0.14;

      rootGroup.rotation.y += (targetRotY - rootGroup.rotation.y) * lerpAlpha;
      rootGroup.rotation.x += (targetRotX - rootGroup.rotation.x) * lerpAlpha;

      orbitGroup.rotation.y = time * 0.18 + scrollBoost * 0.45;
      innerRing.rotation.z = time * 0.12;
      outerRing.rotation.z = -time * 0.08;
      coreMesh.rotation.y = -time * 0.45;
      coreMesh.rotation.x = time * 0.28;
      particles.rotation.y = time * 0.04;

      const folioSpread = 0.48 + scrollBoost * 0.42;
      for (let i = 0; i < 4; i++) {
        const sheet = folioMeshes[i];
        const targetY = (i - 1.5) * folioSpread + Math.sin(time * 1.05 + i * 0.9) * 0.035;
        sheet.position.y += (targetY - sheet.position.y) * Math.min(1, lerpAlpha * 1.4);
      }

      for (let i = 0; i < 10; i++) {
        const node = nodeMeshes[i];
        const mat = nodeMaterials[i];
        const isSelected = activeIdx === i;
        const targetScale = isSelected ? 1.52 : activeIdx === null ? 1 : 0.84;
        const nextScale =
          node.scale.x + (targetScale - node.scale.x) * Math.min(1, lerpAlpha * 1.6);
        node.scale.setScalar(nextScale);
        node.rotation.y = time * 0.65 + i;
        node.rotation.x = time * 0.35;

        mat.color.copy(isSelected ? currentAccent : currentPrimary);
        mat.emissive.copy(isSelected ? currentAccent : currentPrimary);
        mat.emissiveIntensity = isSelected ? 0.65 : 0.16;
      }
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
      applyVisualState(elapsed, dt);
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
      applyVisualState(0.5, 1);
      renderer.render(scene, camera);
      setReady(true);
    } else {
      applyVisualState(0, 0.016);
      renderer.render(scene, camera);
      setReady(true);
      syncLoop();
    }

    return () => {
      renderer.setAnimationLoop(null);
      intersectionObserver.disconnect();
      document.removeEventListener("visibilitychange", onVisibilityChange);
      themeObserver.disconnect();
      resizeObserver.disconnect();
      container.removeEventListener("pointermove", onPointerMove);
      container.removeEventListener("pointerleave", onPointerLeave);

      folioGeom.dispose();
      folioEdgeGeom.dispose();
      folioFillMaterials.forEach((m) => m.dispose());
      folioEdgeMaterials.forEach((m) => m.dispose());
      coreGeom.dispose();
      coreWireGeom.dispose();
      coreMat.dispose();
      coreWireMat.dispose();
      outerRingGeom.dispose();
      outerRingMat.dispose();
      innerRingGeom.dispose();
      innerRingMat.dispose();
      nodeGeom.dispose();
      nodeEdgeGeom.dispose();
      nodeMaterials.forEach((m) => m.dispose());
      rayGeom.dispose();
      rayMat.dispose();
      particleGeom.dispose();
      particleMat.dispose();
      renderer.dispose();
    };
  }, []);

  if (webglFailed) {
    return (
      <div
        aria-hidden="true"
        className={`relative flex items-center justify-center overflow-hidden ${className}`}
      >
        <div className="grid grid-cols-2 gap-3 opacity-80">
          {["Theory", "Practical / Lab", "Mandatory", "Sessional"].map((cat) => (
            <div
              key={cat}
              className="rounded-xl border border-border bg-surface px-4 py-3 font-mono text-xs text-fg-muted"
            >
              {cat}
            </div>
          ))}
        </div>
      </div>
    );
  }

  return (
    <div
      ref={containerRef}
      role="img"
      aria-label="Interactive 3D architectural model depicting four MAKAUT course folios centered around a calibrated indexing prism and ten orbital programme nodes"
      className={`relative select-none transition-opacity duration-300 ${ready ? "opacity-100" : "opacity-0"} ${className}`}
    />
  );
}
