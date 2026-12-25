'use client';
import { useEffect, useLayoutEffect, useMemo, useRef } from 'react';
import { useThree } from '@react-three/fiber';
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import type { Bounds, V3 } from '@/lib/hardware/shapes';
import type { SceneColors } from './colors';

/**
 * Shared WebGL renderer settings for both the Rack Overview and Hardware X-Ray Inspector.
 * Uses ACES Filmic tone mapping with calibrated exposure so brushed metals and anodized shells
 * roll off highlights smoothly while matte neutrals stay faithful to the CSS design tokens.
 * Shadow filtering uses R3F's `shadows="percentage"` (PCFShadowMap + shadow.radius) to avoid
 * Three r182's deprecated PCFSoftShadowMap console warning.
 */
export const STUDIO_GL_OPTIONS = {
  antialias: true,
  powerPreference: 'default' as const,
  failIfMajorPerformanceCaveat: false,
  toneMapping: THREE.ACESFilmicToneMapping,
  toneMappingExposure: 1.04,
};

/** Bounded cache of RoundedBoxGeometry instances, disposing evicted entries to prevent GPU leaks. */
const bevelGeos = new Map<string, THREE.BufferGeometry>();
export function bevelGeometry(w: number, h: number, d: number, radius: number, segments = 3): THREE.BufferGeometry {
  const r = Math.max(0.001, Math.min(radius, Math.min(w, h, d) / 2 - 0.001));
  const key = `${w.toFixed(4)}|${h.toFixed(4)}|${d.toFixed(4)}|${r.toFixed(4)}|${segments}`;
  const hit = bevelGeos.get(key);
  if (hit) {
    // Refresh insertion order for lightweight LRU eviction.
    bevelGeos.delete(key);
    bevelGeos.set(key, hit);
    return hit;
  }
  if (bevelGeos.size >= 512) {
    const oldestKey = bevelGeos.keys().next().value;
    if (oldestKey !== undefined) {
      bevelGeos.get(oldestKey)?.dispose();
      bevelGeos.delete(oldestKey);
    }
  }
  const g = new RoundedBoxGeometry(w, h, d, segments, r);
  bevelGeos.set(key, g);
  return g;
}

/**
 * Builds a lightweight procedural studio softbox scene using cheap `MeshBasicMaterial` panels
 * (zero hex/rgb literals — linear numeric `THREE.Color` only) so brushed metals, copper
 * heatpipes, and stainless port shields catch crisp studio strip reflections while baking
 * dramatically faster than `RoomEnvironment` on software WebGL and mobile GPUs.
 */
function buildStudioSoftbox(): THREE.Scene {
  const s = new THREE.Scene();
  const addBox = (pos: V3, scale: V3, r: number, g: number, b: number, side: THREE.Side = THREE.FrontSide) => {
    const geo = new THREE.BoxGeometry(scale[0], scale[1], scale[2]);
    const mat = new THREE.MeshBasicMaterial({ color: new THREE.Color(r, g, b), side });
    const mesh = new THREE.Mesh(geo, mat);
    mesh.position.set(pos[0], pos[1], pos[2]);
    s.add(mesh);
  };
  // Dark studio enclosure shell.
  addBox([0, 0, 0], [16, 12, 16], 0.08, 0.09, 0.09, THREE.BackSide);
  // Overhead neutral-warm key softbox strip.
  addBox([0.5, 4.8, 0.6], [8.5, 0.1, 4.2], 2.2, 2.15, 2.05);
  // Front-right softbox fill panel.
  addBox([5.6, 1.8, 5.2], [5.5, 3.8, 0.1], 1.4, 1.38, 1.32);
  // Rear-left cool rim softbox strip (separates dark matte enclosures from dark backgrounds).
  addBox([-5.8, 2.6, -5.2], [6.5, 3.0, 0.1], 1.2, 1.38, 1.85);
  // Subtle neutral side bounce panel.
  addBox([-6.0, 0.4, 3.2], [0.1, 4.2, 6.0], 0.35, 0.37, 0.39);
  // Subtle floor bounce plane.
  addBox([0, -4.2, 0], [12, 0.1, 12], 0.18, 0.19, 0.2);
  return s;
}

/** Shared singleton unit geometries reused across instanced meshes (never disposed on unmount). */
export const UNIT_BOX_GEO = new THREE.BoxGeometry(1, 1, 1);
export const UNIT_CYL_16_GEO = new THREE.CylinderGeometry(1, 1, 1, 16);
export const UNIT_CYL_28_GEO = new THREE.CylinderGeometry(1, 1, 1, 28);

/** Per-renderer PMREM cache so switching Rack <-> Inspector never re-bakes the studio softbox. */
const pmremCache = new WeakMap<THREE.WebGLRenderer, { target: THREE.WebGLRenderTarget; texture: THREE.Texture }>();

/** Disposes the cached PMREM environment when the WebGL renderer unmounts or loses context. */
export function disposeStudioEnv(gl: THREE.WebGLRenderer) {
  const hit = pmremCache.get(gl);
  if (!hit) return;
  pmremCache.delete(gl);
  hit.target.dispose();
  hit.texture.dispose();
}

/**
 * Procedural studio softbox PMREM environment baked from `buildStudioSoftbox()`.
 * Reuses the cached PMREM texture immediately when the same renderer switches between Rack and
 * Inspector. Deferred by 60 ms on cold bake so rapid 3D↔2D unmounts cancel without blocking.
 */
export function StudioEnvironment({ intensity = 0.5 }: { intensity?: number }) {
  const gl = useThree((s) => s.gl);
  const get = useThree((s) => s.get);
  const invalidate = useThree((s) => s.invalidate);

  useEffect(() => {
    const cached = pmremCache.get(gl);
    if (cached) {
      const scene = get().scene;
      scene.environment = cached.texture;
      scene.environmentIntensity = intensity;
      invalidate();
      return;
    }

    let disposed = false;
    const timer = window.setTimeout(() => {
      if (disposed) return;
      const scene = get().scene;
      const pmrem = new THREE.PMREMGenerator(gl);
      const softbox = buildStudioSoftbox();
      const target = pmrem.fromScene(softbox, 0.04);
      const texture = target.texture;
      pmrem.dispose();
      softbox.traverse((o) => {
        if (o instanceof THREE.Mesh) {
          o.geometry.dispose();
          const mat = o.material;
          if (Array.isArray(mat)) {
            for (const m of mat) m.dispose();
          } else {
            mat.dispose();
          }
        }
      });
      if (disposed) {
        target.dispose();
        texture.dispose();
        return;
      }
      pmremCache.set(gl, { target, texture });
      scene.environment = texture;
      scene.environmentIntensity = intensity;
      invalidate();
    }, 60);

    return () => {
      disposed = true;
      window.clearTimeout(timer);
    };
  }, [gl, get, invalidate, intensity]);

  return null;
}

/**
 * Balanced 3-point studio lighting rig shared between the Rack Overview and Hardware X-Ray
 * Inspector: low hemisphere fill, warm-neutral shadow-casting key light with a tight frustum
 * fitted to `bounds`, cool rear-left rim light separating dark matte enclosures from dark
 * backgrounds, and a soft front-left fill. No bloom, no post-processing.
 */
export function StudioLights({
  bounds,
  colors,
  studio,
  envIntensity = 0.5,
  shadowIntensity = 0.55,
  keyIntensity = 1.2,
  rimIntensity = 0.72,
  fillIntensity = 0.32,
  hemiIntensity = 0.48,
  shadowMapSize = 1024,
}: {
  bounds: Bounds;
  colors: SceneColors;
  studio: boolean;
  envIntensity?: number;
  shadowIntensity?: number;
  keyIntensity?: number;
  rimIntensity?: number;
  fillIntensity?: number;
  hemiIntensity?: number;
  shadowMapSize?: number;
}) {
  const keyRef = useRef<THREE.DirectionalLight>(null);
  const invalidate = useThree((s) => s.invalidate);
  const size = Math.max(
    1,
    bounds.max[0] - bounds.min[0],
    bounds.max[1] - bounds.min[1],
    bounds.max[2] - bounds.min[2],
  );
  const c = useMemo(
    () => bounds.min.map((v, i) => (v + bounds.max[i]!) / 2) as V3,
    [bounds],
  );
  const at = (dx: number, dy: number, dz: number): V3 => [
    c[0] + dx * size,
    c[1] + dy * size,
    c[2] + dz * size,
  ];

  useLayoutEffect(() => {
    const key = keyRef.current;
    if (!key) return;
    key.target.position.set(...c);
    key.target.updateMatrixWorld();
    const cam = key.shadow.camera;
    const half = size * 0.85;
    cam.left = -half;
    cam.right = half;
    cam.top = half;
    cam.bottom = -half;
    cam.near = size * 0.2;
    cam.far = size * 5;
    cam.updateProjectionMatrix();
    key.shadow.radius = 3.5;
    key.shadow.blurSamples = 6;
    key.shadow.bias = -0.0004;
    key.shadow.normalBias = size * 0.0012;
    key.shadow.intensity = shadowIntensity;
    key.shadow.needsUpdate = true;
    invalidate();
  }, [c, size, shadowIntensity, invalidate]);

  return (
    <>
      <StudioEnvironment intensity={envIntensity} />
      <hemisphereLight
        args={[
          colors['scene-light-sky'],
          colors[studio ? 'scene-studio-floor' : 'scene-floor'],
          hemiIntensity,
        ]}
      />
      <directionalLight
        ref={keyRef}
        position={at(1.1, 1.8, 1.4)}
        color={colors['scene-light-key']}
        intensity={keyIntensity}
        castShadow
        shadow-mapSize={[shadowMapSize, shadowMapSize]}
      />
      <directionalLight
        position={at(-1.5, 1.25, -1.35)}
        color={colors['scene-light-rim']}
        intensity={rimIntensity}
      />
      <directionalLight
        position={at(-1.4, 0.4, 1.2)}
        color={colors['scene-light-key']}
        intensity={fillIntensity}
      />
    </>
  );
}

/**
 * Soft contact shadow alpha map for one footprint (rounded rectangle falling off smoothly).
 * Bounded LRU cache that disposes evicted textures; pure greyscale data, no colour strings.
 */
const blobTextures = new Map<string, THREE.DataTexture>();
function blobTexture(fx: number, fz: number): THREE.DataTexture {
  const aspect = fx / Math.max(1e-6, fz);
  const key = `${Math.round(aspect * 20)}`;
  const hit = blobTextures.get(key);
  if (hit) {
    blobTextures.delete(key);
    blobTextures.set(key, hit);
    return hit;
  }
  if (blobTextures.size >= 64) {
    const oldest = blobTextures.keys().next().value;
    if (oldest !== undefined) {
      blobTextures.get(oldest)?.dispose();
      blobTextures.delete(oldest);
    }
  }
  const n = 128;
  const data = new Uint8Array(n * n * 4);
  const margin = 0.18;
  const hx = 0.5 / (1 + (2 * margin) / Math.min(1, aspect));
  const hz = 0.5 / (1 + (2 * margin) / Math.min(1, 1 / aspect));
  for (let j = 0; j < n; j++)
    for (let i = 0; i < n; i++) {
      const u = (i + 0.5) / n - 0.5;
      const v = (j + 0.5) / n - 0.5;
      const dx = Math.max(0, Math.abs(u) - hx) / (0.5 - hx);
      const dz = Math.max(0, Math.abs(v) - hz) / (0.5 - hz);
      const d = Math.min(1, Math.hypot(dx, dz));
      const a = Math.round(255 * (1 - d) ** 2.2);
      data.set([a, a, a, 255], (j * n + i) * 4);
    }
  const t = new THREE.DataTexture(data, n, n, THREE.RGBAFormat);
  t.magFilter = THREE.LinearFilter;
  t.minFilter = THREE.LinearFilter;
  t.needsUpdate = true;
  blobTextures.set(key, t);
  return t;
}

/** Soft rounded-rect contact shadow planes placed directly beneath device or rack footprints. */
export function ContactShadowPlanes({
  footprints,
  floorY,
  color,
  opacity,
  marginRatio = 0.18,
}: {
  footprints: Bounds[];
  floorY: number;
  color: string;
  opacity: number;
  marginRatio?: number;
}) {
  return (
    <group raycast={() => null}>
      {footprints.map((b, i) => {
        const fx = Math.max(0.05, b.max[0] - b.min[0]);
        const fz = Math.max(0.05, b.max[2] - b.min[2]);
        const m = Math.min(fx, fz) * marginRatio;
        return (
          <mesh
            key={i}
            rotation={[-Math.PI / 2, 0, 0]}
            position={[(b.min[0] + b.max[0]) / 2, floorY, (b.min[2] + b.max[2]) / 2]}
            raycast={() => null}
            renderOrder={-1}
          >
            <planeGeometry args={[fx + 2 * m, fz + 2 * m]} />
            <meshBasicMaterial
              color={color}
              alphaMap={blobTexture(fx, fz)}
              transparent
              opacity={opacity}
              depthWrite={false}
              toneMapped={false}
            />
          </mesh>
        );
      })}
    </group>
  );
}

/** Floor for the Inspector: directional shadow catcher plus contact shadows under each footprint. */
export function Ground({
  footprints,
  colors,
  studio,
}: {
  footprints: Bounds[];
  colors: SceneColors;
  studio: boolean;
}) {
  const all = useMemo(() => {
    const min = [0, 1, 2].map((k) => Math.min(...footprints.map((b) => b.min[k]!))) as V3;
    const max = [0, 1, 2].map((k) => Math.max(...footprints.map((b) => b.max[k]!))) as V3;
    return { min, max };
  }, [footprints]);
  const R = Math.max(all.max[0] - all.min[0], all.max[1] - all.min[1], all.max[2] - all.min[2]);
  const y = all.min[1];
  const cx = (all.min[0] + all.max[0]) / 2;
  const cz = (all.min[2] + all.max[2]) / 2;
  return (
    <group raycast={() => null}>
      <mesh
        rotation={[-Math.PI / 2, 0, 0]}
        position={[cx, y - R * 0.0006, cz]}
        receiveShadow
        raycast={() => null}
        renderOrder={-1}
      >
        <planeGeometry args={[R * 5, R * 5]} />
        <shadowMaterial color={colors['scene-shadow']} transparent opacity={studio ? 0.44 : 0.28} depthWrite={false} />
      </mesh>
      <ContactShadowPlanes
        footprints={footprints}
        floorY={y - R * 0.0003}
        color={colors['scene-shadow']}
        opacity={studio ? 0.62 : 0.44}
      />
    </group>
  );
}
