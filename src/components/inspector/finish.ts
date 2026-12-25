'use client';
import * as THREE from 'three';
import type { Mat } from '@/lib/hardware/shapes';
import type { SceneColors } from '../rack/colors';

/**
 * Physically based finishes for the Inspector's and Rack Overview's materials: metalness and
 * roughness per material key, plus procedural surface maps (high-res PCB albedo/roughness/bump
 * with copper traces, fiberglass weave, vias, and silkscreen ticks; brushed aluminium;
 * bead-blasted metal; fine grain). All colours come strictly from CSS design tokens via
 * `SceneColors` — zero hard-coded colour literals. Maps are projected in millimetres (or rack
 * units via `projectUv`), so every instance shows consistent grain regardless of scale.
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
  /** Bump height. Kept subtle: texture is felt, not noisy. */
  bump: number;
};

const F = (
  metalness: number,
  roughness: number,
  env: number,
  grain: Grain = 'none',
  tileMm = 20,
  bump = 0,
): Finish => ({ metalness, roughness, env, grain, tileMm, bump });

export const FINISH: Record<Mat, Finish> = {
  pcb: F(0.08, 0.62, 0.65, 'traces', 40, 0.12),
  pcbBlue: F(0.08, 0.6, 0.68, 'traces', 56, 0.1),
  board: F(0.08, 0.64, 0.55, 'traces', 64, 0.11),
  silk: F(0, 0.9, 0.2),
  gold: F(0.98, 0.22, 1.15, 'grain', 6, 0.02),
  package: F(0.06, 0.46, 0.45, 'grain', 8, 0.045),
  metal: F(0.94, 0.34, 0.95, 'brushed', 30, 0.03),
  metalDark: F(0.85, 0.38, 0.85, 'brushed', 30, 0.03),
  plastic: F(0, 0.72, 0.3, 'grain', 10, 0.04),
  plasticLight: F(0, 0.66, 0.3, 'grain', 10, 0.04),
  usb3: F(0, 0.58, 0.32),
  chassis: F(0.52, 0.54, 0.62, 'bead', 40, 0.05),
  chassisLight: F(0.54, 0.48, 0.65, 'bead', 40, 0.05),
  slot: F(0, 0.96, 0.08),
  fan: F(0.04, 0.56, 0.38, 'grain', 12, 0.03),
  label: F(0, 0.8, 0.25),
  labelDark: F(0, 0.8, 0.25),
  labelRed: F(0, 0.8, 0.25),
  labelBlue: F(0, 0.8, 0.25),
  labelSilver: F(0.62, 0.42, 0.68),
  cable: F(0, 0.82, 0.2),
  copper: F(0.96, 0.24, 1.15, 'brushed', 16, 0.035),
  steel: F(0.95, 0.28, 0.95, 'grain', 8, 0.015),
  anodized: F(0.72, 0.36, 0.85, 'bead', 24, 0.05),
  dock: F(0, 0.88, 0.2, 'grain', 14, 0.02),
};

const SIZE = 512;
const GRAIN_SIZE = 256;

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
  const w = (i: number, j: number) =>
    hash(((xi + i) % period + period) % period, ((yi + j) % period + period) % period, seed);
  const sx = fx * fx * (3 - 2 * fx);
  const sy = fy * fy * (3 - 2 * fy);
  return (w(0, 0) * (1 - sx) + w(1, 0) * sx) * (1 - sy) + (w(0, 1) * (1 - sx) + w(1, 1) * sx) * sy;
}

/** Height field 0..1 for a non-PCB grain, GRAIN_SIZE × GRAIN_SIZE, tiling seamlessly. */
export function grainHeights(g: Exclude<Grain, 'none'>): Float32Array {
  const out = new Float32Array(GRAIN_SIZE * GRAIN_SIZE);
  for (let y = 0; y < GRAIN_SIZE; y++)
    for (let x = 0; x < GRAIN_SIZE; x++) {
      let v: number;
      if (g === 'brushed') {
        v =
          0.55 * noise(x / 64, y / 1.2, Math.max(2, Math.floor(GRAIN_SIZE / 64)), 3) +
          0.3 * noise(x / 16, y / 0.6, Math.max(2, Math.floor(GRAIN_SIZE / 16)), 5) +
          0.15 * hash(0, y, 7);
      } else if (g === 'bead') {
        v = 0.6 * noise(x / 2, y / 2, Math.floor(GRAIN_SIZE / 2), 11) + 0.4 * hash(x, y, 13);
      } else if (g === 'grain') {
        v = 0.7 * noise(x / 4, y / 4, Math.floor(GRAIN_SIZE / 4), 17) + 0.3 * hash(x, y, 19);
      } else {
        const weave = (Math.sin((x * Math.PI) / 4) * Math.sin((y * Math.PI) / 4) + 1) * 0.5;
        v = 0.08 * noise(x / 6, y / 6, Math.floor(GRAIN_SIZE / 6), 23) + 0.06 * weave;
      }
      out[y * GRAIN_SIZE + x] = v;
    }
  if (g === 'traces') traces(out);
  return out;
}

/** Copper trace height field used by fallback bump/roughness maps. */
function traces(out: Float32Array) {
  const put = (x: number, y: number, v: number) => {
    const i = (((y % GRAIN_SIZE) + GRAIN_SIZE) % GRAIN_SIZE) * GRAIN_SIZE + (((x % GRAIN_SIZE) + GRAIN_SIZE) % GRAIN_SIZE);
    out[i] = Math.max(out[i]!, v);
  };
  for (let t = 0; t < 70; t++) {
    let x = Math.floor(hash(t, 1, 29) * GRAIN_SIZE);
    let y = Math.floor(hash(t, 2, 29) * GRAIN_SIZE);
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
      dir = (dir + (hash(t, 20 + s, 37) < 0.5 ? 1 : 7)) % 8;
    }
    for (let a = -2; a <= 2; a++)
      for (let b = -2; b <= 2; b++)
        if (a * a + b * b <= 5) put(x + a, y + b, a * a + b * b <= 1 ? 0.15 : 1);
  }
}

/** Grey RGBA data texture from a height field. */
function dataTexture(h: Float32Array, lo: number, hi: number) {
  const px = new Uint8Array(GRAIN_SIZE * GRAIN_SIZE * 4);
  for (let i = 0; i < h.length; i++) {
    const v = Math.round((lo + (hi - lo) * h[i]!) * 255);
    px[i * 4] = v;
    px[i * 4 + 1] = v;
    px[i * 4 + 2] = v;
    px[i * 4 + 3] = 255;
  }
  const t = new THREE.DataTexture(px, GRAIN_SIZE, GRAIN_SIZE, THREE.RGBAFormat);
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

/** Cached greyscale bump and roughness maps for a grain. */
export function grainMaps(g: Exclude<Grain, 'none'>): Maps {
  const hit = maps.get(g);
  if (hit) return hit;
  const h = grainHeights(g);
  const made = { bump: dataTexture(h, 0, 1), rough: dataTexture(h, 0.84, 1) };
  maps.set(g, made);
  return made;
}

type PcbMapSet = { map: THREE.CanvasTexture; bump: THREE.CanvasTexture; rough: THREE.CanvasTexture };
const pcbCache = new Map<string, PcbMapSet>();

function hexStyle(c: THREE.Color): string {
  return `#${c.getHexString()}`;
}

/**
 * Generates high-resolution (512×512) synchronized PCB albedo + bump + roughness maps:
 * - Matte solder mask base with subtle FR-4 fiberglass cross-hatch weave
 * - Parallel differential copper trace buses routed at 0° / 45° / 90°
 * - Ground-plane copper pour islands (slightly raised + glossier under the mask)
 * - Plated gold/copper via rings with dark drill holes & rectangular SMD footprint pads
 * - Subtle silkscreen alignment ticks & reference outlines
 */
function pcbTextures(
  baseColor: string,
  traceColor: string,
  padColor: string,
  slotColor: string,
  silkColor: string,
): PcbMapSet {
  const key = `${baseColor}|${traceColor}|${padColor}|${slotColor}|${silkColor}`;
  const hit = pcbCache.get(key);
  if (hit) return hit;

  if (pcbCache.size >= 16) {
    const oldest = pcbCache.keys().next().value;
    if (oldest !== undefined) {
      const old = pcbCache.get(oldest);
      old?.map.dispose();
      old?.bump.dispose();
      old?.rough.dispose();
      pcbCache.delete(oldest);
    }
  }

  const mk = () => {
    const c = document.createElement('canvas');
    c.width = SIZE;
    c.height = SIZE;
    return { c, ctx: c.getContext('2d')! };
  };
  const col = mk();
  const bmp = mk();
  const rgh = mk();

  const base = new THREE.Color(baseColor);
  const traceMix = base.clone().lerp(new THREE.Color(traceColor), 0.17);
  const islandMix = base.clone().lerp(new THREE.Color(traceColor), 0.06);
  const padHex = hexStyle(new THREE.Color(padColor));
  const holeHex = hexStyle(new THREE.Color(slotColor));
  const silk = new THREE.Color(silkColor);
  const weaveLight = base.clone().lerp(silk, 0.025);
  const weaveDark = base.clone().multiplyScalar(0.95);

  // Neutral greyscale tokens for roughness & bump channels (computed via THREE.Color, no literals).
  const grey = (v: number) => {
    const n = Math.max(0, Math.min(1, v));
    return hexStyle(new THREE.Color(n, n, n));
  };

  // Base solder mask fill.
  col.ctx.fillStyle = hexStyle(base);
  col.ctx.fillRect(0, 0, SIZE, SIZE);
  bmp.ctx.fillStyle = grey(0.18);
  bmp.ctx.fillRect(0, 0, SIZE, SIZE);
  rgh.ctx.fillStyle = grey(0.76);
  rgh.ctx.fillRect(0, 0, SIZE, SIZE);

  // Subtle FR-4 fiberglass weave across the entire laminate.
  for (let y = 0; y < SIZE; y += 8) {
    col.ctx.fillStyle = hexStyle(y % 16 === 0 ? weaveLight : weaveDark);
    col.ctx.globalAlpha = 0.35;
    col.ctx.fillRect(0, y, SIZE, 3);
    bmp.ctx.fillStyle = grey(y % 16 === 0 ? 0.24 : 0.15);
    bmp.ctx.fillRect(0, y, SIZE, 3);
  }
  for (let x = 0; x < SIZE; x += 8) {
    col.ctx.fillStyle = hexStyle(x % 16 === 0 ? weaveLight : weaveDark);
    col.ctx.globalAlpha = 0.28;
    col.ctx.fillRect(x, 0, 3, SIZE);
  }
  col.ctx.globalAlpha = 1;

  // Ground-plane copper pour islands under the solder mask.
  for (let i = 0; i < 6; i++) {
    const ix = Math.floor(hash(i, 1, 101) * (SIZE - 120));
    const iy = Math.floor(hash(i, 2, 101) * (SIZE - 120));
    const iw = 70 + Math.floor(hash(i, 3, 101) * 110);
    const ih = 50 + Math.floor(hash(i, 4, 101) * 90);
    col.ctx.fillStyle = hexStyle(islandMix);
    col.ctx.fillRect(ix, iy, iw, ih);
    bmp.ctx.fillStyle = grey(0.32);
    bmp.ctx.fillRect(ix, iy, iw, ih);
    rgh.ctx.fillStyle = grey(0.58);
    rgh.ctx.fillRect(ix, iy, iw, ih);
  }

  // Routed 0°/45°/90° copper trace buses (single traces and parallel pairs).
  const dirs: [number, number][] = [
    [1, 0],
    [1, 1],
    [0, 1],
    [-1, 1],
    [-1, 0],
    [-1, -1],
    [0, -1],
    [1, -1],
  ];
  const strokeSeg = (ctx: CanvasRenderingContext2D, x0: number, y0: number, x1: number, y1: number, w: number, style: string) => {
    ctx.strokeStyle = style;
    ctx.lineWidth = w;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(x0, y0);
    ctx.lineTo(x1, y1);
    ctx.stroke();
  };
  const traceHex = hexStyle(traceMix);
  for (let t = 0; t < 44; t++) {
    let x = Math.floor(hash(t, 1, 41) * SIZE);
    let y = Math.floor(hash(t, 2, 41) * SIZE);
    let dir = Math.floor(hash(t, 3, 41) * 8);
    const pair = hash(t, 4, 41) > 0.55;
    const width = pair ? 1.8 : 1.5 + hash(t, 5, 41) * 2.2;
    const segs = 3 + Math.floor(hash(t, 6, 41) * 3);
    for (let s = 0; s < segs; s++) {
      const len = 26 + Math.floor(hash(t, 10 + s, 43) * 86);
      const [dx, dy] = dirs[dir]!;
      const nx = x + dx * len;
      const ny = y + dy * len;
      const offsets = pair ? [-3, 3] : [0];
      for (const off of offsets) {
        const px = -dy * off;
        const py = dx * off;
        strokeSeg(col.ctx, x + px, y + py, nx + px, ny + py, width, traceHex);
        strokeSeg(bmp.ctx, x + px, y + py, nx + px, ny + py, width, grey(0.84));
        strokeSeg(rgh.ctx, x + px, y + py, nx + px, ny + py, width, grey(0.38));
      }
      x = ((nx % SIZE) + SIZE) % SIZE;
      y = ((ny % SIZE) + SIZE) % SIZE;
      dir = (dir + (hash(t, 20 + s, 47) < 0.5 ? 1 : 7)) % 8;
    }

    // Via ring + dark drill center at trace endpoint.
    const vr = 3.2;
    col.ctx.fillStyle = padHex;
    col.ctx.beginPath();
    col.ctx.arc(x, y, vr, 0, Math.PI * 2);
    col.ctx.fill();
    col.ctx.fillStyle = holeHex;
    col.ctx.beginPath();
    col.ctx.arc(x, y, 1.35, 0, Math.PI * 2);
    col.ctx.fill();

    bmp.ctx.fillStyle = grey(0.95);
    bmp.ctx.beginPath();
    bmp.ctx.arc(x, y, vr, 0, Math.PI * 2);
    bmp.ctx.fill();
    bmp.ctx.fillStyle = grey(0.05);
    bmp.ctx.beginPath();
    bmp.ctx.arc(x, y, 1.35, 0, Math.PI * 2);
    bmp.ctx.fill();

    rgh.ctx.fillStyle = grey(0.26);
    rgh.ctx.beginPath();
    rgh.ctx.arc(x, y, vr, 0, Math.PI * 2);
    rgh.ctx.fill();
  }

  // Scattered rectangular SMD footprint pads and subtle silkscreen outlines.
  col.ctx.strokeStyle = hexStyle(silk);
  for (let p = 0; p < 16; p++) {
    const px = 16 + Math.floor(hash(p, 1, 71) * (SIZE - 48));
    const py = 16 + Math.floor(hash(p, 2, 71) * (SIZE - 48));
    const horiz = hash(p, 3, 71) > 0.5;
    const dx = horiz ? 7 : 0;
    const dy = horiz ? 0 : 7;
    col.ctx.fillStyle = padHex;
    col.ctx.fillRect(px - 2, py - 2, 4, 4);
    col.ctx.fillRect(px + dx - 2, py + dy - 2, 4, 4);
    bmp.ctx.fillStyle = grey(0.92);
    bmp.ctx.fillRect(px - 2, py - 2, 4, 4);
    bmp.ctx.fillRect(px + dx - 2, py + dy - 2, 4, 4);
    rgh.ctx.fillStyle = grey(0.24);
    rgh.ctx.fillRect(px - 2, py - 2, 4, 4);
    rgh.ctx.fillRect(px + dx - 2, py + dy - 2, 4, 4);
    col.ctx.globalAlpha = 0.22;
    col.ctx.lineWidth = 1;
    col.ctx.strokeRect(px - 4, py - 4, dx + 8, dy + 8);
    col.ctx.globalAlpha = 1;
  }

  // Crisp subtle silkscreen alignment ticks & reference grid lines.
  col.ctx.globalAlpha = 0.14;
  col.ctx.fillStyle = hexStyle(silk);
  for (let i = 0; i < 8; i++) {
    const pos = Math.floor((i * SIZE) / 8);
    col.ctx.fillRect(pos, 0, 1, 10);
    col.ctx.fillRect(0, pos, 10, 1);
  }
  col.ctx.globalAlpha = 1;

  const finalize = (canvas: HTMLCanvasElement, srgb: boolean) => {
    const t = new THREE.CanvasTexture(canvas);
    t.wrapS = THREE.RepeatWrapping;
    t.wrapT = THREE.RepeatWrapping;
    t.magFilter = THREE.LinearFilter;
    t.minFilter = THREE.LinearMipmapLinearFilter;
    t.generateMipmaps = true;
    t.anisotropy = 4;
    if (srgb) t.colorSpace = THREE.SRGBColorSpace;
    t.needsUpdate = true;
    return t;
  };
  const made: PcbMapSet = {
    map: finalize(col.c, true),
    bump: finalize(bmp.c, false),
    rough: finalize(rgh.c, false),
  };
  pcbCache.set(key, made);
  return made;
}

/**
 * Shader patch: grain & PCB maps use box-projected UVs in model millimetres (or rack units),
 * instance transform applied, picking the plane from the dominant normal axis so albedo, bump,
 * and roughness maps stay pixel-aligned on every face.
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
        #ifdef USE_MAP
          vMapUv = puv;
        #endif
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

/** A physically based material for one finish and colour (with optional token-driven PCB maps). */
export function finishMaterial(mat: Mat, color: string, colors?: SceneColors): THREE.MeshStandardMaterial {
  const f = FINISH[mat];
  const isPcb = (mat === 'pcb' || mat === 'board' || mat === 'pcbBlue') && !!colors && typeof document !== 'undefined';
  const m = new THREE.MeshStandardMaterial({
    color: isPcb ? new THREE.Color(1, 1, 1) : color,
    metalness: f.metalness,
    roughness: f.roughness,
    envMapIntensity: f.env,
  });
  if (isPcb && colors) {
    const traceTok = mat === 'pcb' ? colors['scene-hw-copper'] : mat === 'pcbBlue' ? colors['scene-hw-steel'] : colors['scene-hw-metal-dark'];
    const padTok = mat === 'board' ? colors['scene-hw-steel'] : colors['scene-hw-gold'];
    const p = pcbTextures(color, traceTok, padTok, colors['scene-hw-slot'], colors['scene-hw-silk']);
    m.map = p.map;
    m.bumpMap = p.bump;
    m.bumpScale = f.bump;
    m.roughnessMap = p.rough;
    m.onBeforeCompile = projectUv(f.tileMm);
    m.customProgramCacheKey = () => `pcb-${f.tileMm}`;
    return m;
  }
  if (f.grain !== 'none') {
    const { bump, rough } = grainMaps(f.grain);
    m.bumpMap = bump;
    m.bumpScale = f.bump;
    m.roughnessMap = rough;
    m.onBeforeCompile = projectUv(f.tileMm);
    m.customProgramCacheKey = () => `grain-${f.grain}-${f.tileMm}`;
  }
  return m;
}

const MAT_CACHE_MAX = 256;
const finishCache = new Map<string, THREE.MeshStandardMaterial>();
const frostedCache = new Map<string, THREE.MeshStandardMaterial>();

function lruGet<T>(cache: Map<string, T>, key: string): T | undefined {
  const hit = cache.get(key);
  if (!hit) return undefined;
  cache.delete(key);
  cache.set(key, hit);
  return hit;
}

function lruSet(cache: Map<string, THREE.MeshStandardMaterial>, key: string, mat: THREE.MeshStandardMaterial) {
  cache.set(key, mat);
  while (cache.size > MAT_CACHE_MAX) {
    const oldest = cache.keys().next().value;
    if (oldest === undefined) break;
    cache.get(oldest)?.dispose();
    cache.delete(oldest);
  }
}

/** Bounded LRU-cached physically based material (disposed only on eviction). */
export function cachedFinishMaterial(mat: Mat, color: string, colors?: SceneColors): THREE.MeshStandardMaterial {
  const isPcb = (mat === 'pcb' || mat === 'board' || mat === 'pcbBlue') && !!colors && typeof document !== 'undefined';
  const key = isPcb && colors
    ? `${mat}|${color}|${colors['scene-hw-copper']}|${colors['scene-hw-steel']}|${colors['scene-hw-metal-dark']}|${colors['scene-hw-gold']}|${colors['scene-hw-slot']}|${colors['scene-hw-silk']}`
    : `${mat}|${color}`;
  const hit = lruGet(finishCache, key);
  if (hit) return hit;
  const made = finishMaterial(mat, color, colors);
  lruSet(finishCache, key, made);
  return made;
}

/** Bounded LRU-cached frosted X-Ray shell material (disposed only on eviction). */
export function cachedFrostedMaterial(color: string): THREE.MeshStandardMaterial {
  const hit = lruGet(frostedCache, color);
  if (hit) return hit;
  const made = new THREE.MeshStandardMaterial({
    color,
    transparent: true,
    opacity: 0.14,
    roughness: 0.28,
    metalness: 0.12,
    depthWrite: false,
    side: THREE.DoubleSide,
    envMapIntensity: 0.85,
  });
  lruSet(frostedCache, color, made);
  return made;
}
