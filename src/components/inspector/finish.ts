'use client';
import * as THREE from 'three';
import type { Mat } from '@/lib/hardware/shapes';

/**
 * Physically based finishes for the Inspector's materials: metalness / roughness per material
 * key, plus small procedural surface maps (solder-mask traces, brushed aluminium, bead-blasted
 * metal, fine grain). Maps are greyscale height / roughness data generated here from a seeded
 * hash, never images or colours, and are projected in millimetres (see `projectUv`), so every
 * instance of a part shows the same grain however it is scaled.
 */

export type Grain = 'traces' | 'brushed' | 'bead' | 'grain' | 'none';

export type Finish = {
  metalness: number;
  roughness: number;
  /** Reflection strength of the studio environment on this finish. */
  env: number;
  grain: Grain;
  /** Millimetres one tile of the grain covers. */
  tileMm: number;
  /** Bump height. Kept low: texture is felt, not seen as a pattern. */
  bump: number;
};

const F = (metalness: number, roughness: number, env: number, grain: Grain = 'none', tileMm = 20, bump = 0): Finish => ({ metalness, roughness, env, grain, tileMm, bump });

export const FINISH: Record<Mat, Finish> = {
  pcb: F(0.05, 0.5, 0.55, 'traces', 32, 0.1),
  board: F(0.05, 0.55, 0.45, 'traces', 48, 0.1),
  silk: F(0, 0.9, 0.2),
  gold: F(1, 0.28, 1.0, 'grain', 6, 0.02),
  package: F(0, 0.62, 0.35, 'grain', 8, 0.05),
  metal: F(1, 0.42, 0.65, 'brushed', 30, 0.025),
  metalDark: F(0.85, 0.46, 0.7, 'brushed', 30, 0.025),
  plastic: F(0, 0.72, 0.3, 'grain', 10, 0.04),
  plasticLight: F(0, 0.66, 0.3, 'grain', 10, 0.04),
  usb3: F(0, 0.6, 0.3),
  chassis: F(0.55, 0.55, 0.6, 'bead', 40, 0.05),
  chassisLight: F(0.55, 0.5, 0.6, 'bead', 40, 0.05),
  slot: F(0, 0.95, 0.1),
  fan: F(0, 0.62, 0.35, 'grain', 12, 0.03),
  label: F(0, 0.8, 0.25),
  labelDark: F(0, 0.8, 0.25),
  labelRed: F(0, 0.8, 0.25),
  labelBlue: F(0, 0.8, 0.25),
  labelSilver: F(0.6, 0.45, 0.6),
  cable: F(0, 0.8, 0.2),
  copper: F(1, 0.3, 1.0, 'brushed', 16, 0.03),
  steel: F(1, 0.4, 0.5, 'grain', 8, 0.01),
  anodized: F(0.7, 0.42, 0.7, 'bead', 24, 0.05),
  dock: F(0, 0.88, 0.2, 'grain', 14, 0.02),
};

const SIZE = 256;

/** Deterministic integer hash → [0, 1). */
function hash(x: number, y: number, seed: number) {
  let h = (x * 374761393 + y * 668265263 + seed * 2147483647) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

/** Smooth value noise, tiling at `period` cells. */
function noise(x: number, y: number, period: number, seed: number) {
  const xi = Math.floor(x);
  const yi = Math.floor(y);
  const fx = x - xi;
  const fy = y - yi;
  const w = (i: number, j: number) => hash(((xi + i) % period + period) % period, ((yi + j) % period + period) % period, seed);
  const sx = fx * fx * (3 - 2 * fx);
  const sy = fy * fy * (3 - 2 * fy);
  return (w(0, 0) * (1 - sx) + w(1, 0) * sx) * (1 - sy) + (w(0, 1) * (1 - sx) + w(1, 1) * sx) * sy;
}

/** Height field 0..1 for a grain, SIZE × SIZE, tiling. */
export function grainHeights(g: Exclude<Grain, 'none'>): Float32Array {
  const out = new Float32Array(SIZE * SIZE);
  for (let y = 0; y < SIZE; y++)
    for (let x = 0; x < SIZE; x++) {
      let v: number;
      if (g === 'brushed') {
        // Long streaks along u: noise stretched 64:1, plus fine hairlines.
        v = 0.55 * noise(x / 64, y / 1.2, SIZE / 64, 3) + 0.3 * noise(x / 16, y / 0.6, SIZE / 16, 5) + 0.15 * hash(0, y, 7);
      } else if (g === 'bead') {
        v = 0.6 * noise(x / 2, y / 2, SIZE / 2, 11) + 0.4 * hash(x, y, 13);
      } else if (g === 'grain') {
        v = 0.7 * noise(x / 4, y / 4, SIZE / 4, 17) + 0.3 * hash(x, y, 19);
      } else {
        v = 0.12 * noise(x / 6, y / 6, SIZE / 6, 23);
      }
      out[y * SIZE + x] = v;
    }
  if (g === 'traces') traces(out);
  return out;
}

/**
 * Copper traces under the solder mask: deterministic runs of 45° / straight segments of a few
 * widths, vias as small rings, raised a little above the bare laminate.
 */
function traces(out: Float32Array) {
  const put = (x: number, y: number, v: number) => {
    const i = (((y % SIZE) + SIZE) % SIZE) * SIZE + (((x % SIZE) + SIZE) % SIZE);
    out[i] = Math.max(out[i]!, v);
  };
  for (let t = 0; t < 70; t++) {
    let x = Math.floor(hash(t, 1, 29) * SIZE);
    let y = Math.floor(hash(t, 2, 29) * SIZE);
    const width = 1 + Math.floor(hash(t, 3, 29) * 3);
    let dir = Math.floor(hash(t, 4, 29) * 8);
    const segs = 2 + Math.floor(hash(t, 5, 29) * 4);
    for (let s = 0; s < segs; s++) {
      const len = 10 + Math.floor(hash(t, 10 + s, 31) * 50);
      const dx = [1, 1, 0, -1, -1, -1, 0, 1][dir]!;
      const dy = [0, 1, 1, 1, 0, -1, -1, -1][dir]!;
      for (let k = 0; k < len; k++) {
        for (let a = 0; a < width; a++) put(x + (dy ? a : 0), y + (dx ? a : 0), 0.85);
        x += dx;
        y += dy;
      }
      // Turn by ±45° (traces route at 0 / 45 / 90°).
      dir = (dir + (hash(t, 20 + s, 37) < 0.5 ? 1 : 7)) % 8;
    }
    // A via at the end of the run.
    for (let a = -2; a <= 2; a++) for (let b = -2; b <= 2; b++) if (a * a + b * b <= 5) put(x + a, y + b, a * a + b * b <= 1 ? 0.2 : 1);
  }
}

/** Grey RGBA data texture from a height field: `scale` maps 0..1 to the 0..255 range used. */
function dataTexture(h: Float32Array, lo: number, hi: number) {
  const px = new Uint8Array(SIZE * SIZE * 4);
  for (let i = 0; i < h.length; i++) {
    const v = Math.round((lo + (hi - lo) * h[i]!) * 255);
    px[i * 4] = v;
    px[i * 4 + 1] = v;
    px[i * 4 + 2] = v;
    px[i * 4 + 3] = 255;
  }
  const t = new THREE.DataTexture(px, SIZE, SIZE, THREE.RGBAFormat);
  t.wrapS = THREE.RepeatWrapping;
  t.wrapT = THREE.RepeatWrapping;
  t.magFilter = THREE.LinearFilter;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.generateMipmaps = true;
  t.anisotropy = 4;
  t.needsUpdate = true;
  return t;
}

type Maps = { bump: THREE.Texture; rough: THREE.Texture };
const maps = new Map<Grain, Maps>();

/**
 * Bump and roughness maps for a grain, made once per page. The roughness map varies ±0.12
 * around 1 (three multiplies it into the material's roughness).
 */
export function grainMaps(g: Exclude<Grain, 'none'>): Maps {
  const hit = maps.get(g);
  if (hit) return hit;
  const h = grainHeights(g);
  const made = { bump: dataTexture(h, 0, 1), rough: dataTexture(h, 0.86, 1) };
  maps.set(g, made);
  return made;
}

/**
 * Shader patch: grain maps use box-projected UVs in model millimetres (instance transform
 * applied), picking the plane from the dominant normal axis, divided by the finish's tile size.
 */
export function projectUv(tileMm: number) {
  return (shader: THREE.WebGLProgramParametersWithUniforms) => {
    shader.uniforms.uTileMm = { value: tileMm };
    shader.vertexShader = shader.vertexShader.replace('void main() {', 'uniform float uTileMm;\nvoid main() {').replace(
      '#include <project_vertex>',
      `#include <project_vertex>
      {
        vec3 lp = transformed;
        vec3 ln = objectNormal;
        #ifdef USE_INSTANCING
          lp = (instanceMatrix * vec4(lp, 1.0)).xyz;
          ln = mat3(instanceMatrix) * ln;
        #endif
        vec3 an = abs(normalize(ln));
        vec2 puv = (an.x > 0.5 ? lp.zy : (an.y > 0.5 ? lp.xz : lp.xy)) / uTileMm;
        #ifdef USE_BUMPMAP
          vBumpMapUv = puv;
        #endif
        #ifdef USE_ROUGHNESSMAP
          vRoughnessMapUv = puv;
        #endif
      }`,
    );
  };
}

/** A material for one finish and colour (shared settings for the instanced and bevelled meshes). */
export function finishMaterial(mat: Mat, color: string): THREE.MeshStandardMaterial {
  const f = FINISH[mat];
  const m = new THREE.MeshStandardMaterial({ color, metalness: f.metalness, roughness: f.roughness, envMapIntensity: f.env });
  if (f.grain !== 'none') {
    const { bump, rough } = grainMaps(f.grain);
    m.bumpMap = bump;
    m.bumpScale = f.bump;
    m.roughnessMap = rough;
    m.onBeforeCompile = projectUv(f.tileMm);
    m.customProgramCacheKey = () => `grain-${f.tileMm}`;
  }
  return m;
}
