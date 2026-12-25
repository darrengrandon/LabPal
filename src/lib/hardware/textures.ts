import type { FontRole } from './shapes';

/**
 * Printed lettering for the 3D Inspector: a label (and optional sublabel under a hairline rule)
 * drawn into a canvas and used as a texture. Layout is pure; fonts are loaded with the FontFace
 * API and `document.fonts.load` before anything is drawn; textures are cached per lettering and
 * reference-counted, so a texture is disposed when the last mesh using it unmounts.
 *
 * Brand lettering uses vendored OFL fonts (see `public/fonts/README.md`). Text only: no logos.
 */

export type FaceSpec = { family: string; weight: number; file?: string; upper: boolean; tracking: number };

/** Lettering per role. Families are prefixed so they cannot clash with anything else on the page. */
export const FONT_FACES: Record<FontRole, FaceSpec> = {
  // Tight, bold, geometric uppercase.
  nvidia: { family: 'LabPal Lettering Chakra Petch', weight: 700, file: '/fonts/chakra-petch-latin-700.woff2', upper: true, tracking: 0.02 },
  // Wide, squared, industrial.
  amd: { family: 'LabPal Lettering Michroma', weight: 400, file: '/fonts/michroma-latin-400.woff2', upper: true, tracking: 0.06 },
  // Clean, rounded geometric, mixed case.
  intel: { family: 'LabPal Lettering Nunito', weight: 700, file: '/fonts/nunito-latin-700.woff2', upper: false, tracking: 0 },
  // The app's mono (already loaded by the interface): PCB silkscreen, chips, drives.
  mono: { family: 'IBM Plex Mono', weight: 500, upper: false, tracking: 0 },
  // Rackmount bezels: hairline uppercase grotesque, widely spaced.
  hairline: { family: 'LabPal Lettering Plex Hairline', weight: 200, file: '/fonts/ibm-plex-sans-latin-200.woff2', upper: true, tracking: 0.16 },
};

export type LabelSpec = {
  role: FontRole;
  label: string;
  sub?: string | undefined;
  /** Plane size in mm, and the label's cap size in mm. */
  w: number;
  d: number;
  size: number;
  color: string;
};

/** Cache key: the lettering (role, label, sublabel) plus what changes its pixels. */
export const labelKey = (s: LabelSpec) => [s.role, s.label, s.sub ?? '', s.w, s.d, s.size, s.color].join('\u0001');

export const fontString = (role: FontRole, px: number) => {
  const f = FONT_FACES[role];
  return `${f.weight} ${Math.max(1, Math.round(px))}px "${f.family}", ${role === 'mono' ? 'monospace' : 'sans-serif'}`;
};

export type Line = { text: string; font: string; x: number; y: number; maxWidth: number; letterSpacing: number };
export type Layout = { width: number; height: number; lines: Line[]; rule: { x0: number; x1: number; y: number; thickness: number } | null };

/** Canvas resolution: enough for crisp edges when the part fills the stage, capped for memory. */
export const PX_PER_MM = 24;
const MAX_PX = 2048;

/**
 * Where everything goes on the canvas. A label alone is centred; with a sublabel, the label sits
 * above a hairline rule and the sublabel (at 62 % size) below it. Text never exceeds the plane.
 */
export function layoutLabel(s: LabelSpec, pxPerMm = PX_PER_MM): Layout {
  const scale = Math.min(pxPerMm, MAX_PX / Math.max(s.w, s.d, 1));
  const width = Math.max(8, Math.round(s.w * scale));
  const height = Math.max(8, Math.round(s.d * scale));
  const f = FONT_FACES[s.role];
  const cased = (t: string) => (f.upper ? t.toUpperCase() : t);
  const pad = Math.round(width * 0.04);
  const maxWidth = width - pad * 2;
  const main = Math.min(s.size * scale, s.sub ? height * 0.46 : height * 0.82);
  const line = (text: string, px: number, y: number): Line => ({ text: cased(text), font: fontString(s.role, px), x: width / 2, y, maxWidth, letterSpacing: Math.round(f.tracking * px * 10) / 10 });
  if (!s.sub) return { width, height, lines: [line(s.label, main, height / 2)], rule: null };
  const sub = main * 0.62;
  const gap = Math.max(2, main * 0.28);
  const block = main + gap * 2 + sub;
  const top = (height - block) / 2;
  const ruleY = top + main + gap;
  return {
    width,
    height,
    lines: [line(s.label, main, top + main / 2), line(s.sub, sub, ruleY + gap + sub / 2)],
    rule: { x0: pad, x1: width - pad, y: Math.round(ruleY) + 0.5, thickness: Math.max(1, Math.round(main * 0.06)) },
  };
}

// ---- Fonts ----

/** What `ensureFont` needs from the browser (injectable for tests). */
export type FontEnv = {
  fonts: { add: (f: FontFace) => void; load: (font: string, text?: string) => Promise<unknown> };
  makeFace: (family: string, url: string, weight: number) => FontFace;
};

const browserEnv = (): FontEnv | null =>
  typeof document === 'undefined' || !document.fonts || typeof FontFace === 'undefined'
    ? null
    : { fonts: document.fonts, makeFace: (family, url, weight) => new FontFace(family, `url(${url}) format("woff2")`, { weight: String(weight), style: 'normal', display: 'block' }) };

const registered = new WeakMap<FontEnv['fonts'], Map<FontRole, Promise<boolean>>>();

/**
 * Register the role's face (once per document) and wait for `document.fonts.load`. Resolves
 * false if the font could not load: the canvas then draws in the fallback family.
 */
export function ensureFont(role: FontRole, env: FontEnv | null = browserEnv()): Promise<boolean> {
  if (!env) return Promise.resolve(false);
  let byRole = registered.get(env.fonts);
  if (!byRole) registered.set(env.fonts, (byRole = new Map()));
  const hit = byRole.get(role);
  if (hit) return hit;
  const f = FONT_FACES[role];
  const p = (async () => {
    try {
      if (f.file) env.fonts.add(env.makeFace(f.family, f.file, f.weight));
      await env.fonts.load(fontString(role, 32));
      return true;
    } catch {
      return false;
    }
  })();
  byRole.set(role, p);
  return p;
}

// ---- Drawing and the texture cache ----

type Ctx = Pick<CanvasRenderingContext2D, 'clearRect' | 'fillText' | 'fillRect'> & { fillStyle: unknown; font: string; textAlign: CanvasTextAlign; textBaseline: CanvasTextBaseline; letterSpacing: string };

/** Paint a layout: monochrome, the text and a crisp, pixel-aligned rule. */
export function paintLabel(ctx: Ctx, layout: Layout, color: string) {
  ctx.clearRect(0, 0, layout.width, layout.height);
  ctx.fillStyle = color;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  for (const l of layout.lines) {
    ctx.font = l.font;
    ctx.letterSpacing = `${l.letterSpacing}px`;
    ctx.fillText(l.text, l.x, l.y, l.maxWidth);
  }
  const r = layout.rule;
  if (r) ctx.fillRect(Math.round(r.x0), Math.round(r.y - r.thickness / 2), Math.round(r.x1 - r.x0), r.thickness);
}

type Entry<T> = {
  refs: number;
  value: Promise<T>;
  done?: T;
  dropped?: boolean;
  timer?: ReturnType<typeof setTimeout>;
};

/**
 * Reference-counted cache: `acquire` makes (once) and shares; `release` disposes the value when
 * the last user lets go (immediately by default, or after `graceMs` so switching views keeps
 * hot textures warm), including one that was still being made.
 */
export function createTextureCache<T>(
  make: (s: LabelSpec) => Promise<T>,
  dispose: (t: T) => void,
  opts?: { graceMs?: number },
) {
  const graceMs = opts?.graceMs ?? 0;
  const entries = new Map<string, Entry<T>>();
  const dropNow = (key: string, e: Entry<T>) => {
    if (e.refs > 0) return;
    entries.delete(key);
    e.dropped = true;
    if (e.done !== undefined) dispose(e.done);
  };
  return {
    acquire(s: LabelSpec): Promise<T> {
      const key = labelKey(s);
      const hit = entries.get(key);
      if (hit) {
        if (hit.timer !== undefined) {
          clearTimeout(hit.timer);
          hit.timer = undefined;
        }
        hit.refs++;
        return hit.value;
      }
      const e: Entry<T> = { refs: 1, value: make(s) };
      e.value.then(
        (t) => {
          e.done = t;
          if (e.dropped) dispose(t);
        },
        () => entries.delete(key),
      );
      entries.set(key, e);
      return e.value;
    },
    release(s: LabelSpec) {
      const key = labelKey(s);
      const e = entries.get(key);
      if (!e || --e.refs > 0) return;
      if (graceMs > 0) {
        if (e.timer !== undefined) clearTimeout(e.timer);
        e.timer = setTimeout(() => {
          e.timer = undefined;
          dropNow(key, e);
        }, graceMs);
      } else {
        dropNow(key, e);
      }
    },
    get size() {
      return entries.size;
    },
  };
}

/** Load the role's font, then draw the label into a fresh canvas (browser only). */
export async function drawLabelCanvas(s: LabelSpec): Promise<HTMLCanvasElement> {
  await ensureFont(s.role);
  const layout = layoutLabel(s);
  const canvas = document.createElement('canvas');
  canvas.width = layout.width;
  canvas.height = layout.height;
  const ctx = canvas.getContext('2d');
  if (ctx) paintLabel(ctx, layout, s.color);
  return canvas;
}
