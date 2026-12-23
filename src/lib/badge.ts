import { BADGE_COLORS } from './theme-meta';

/**
 * Shields-style two-part SVG badge: label on the left, value on the right, matte, no gradient.
 * Pure: text is escaped and clipped here, widths come from a per-character estimate (the
 * viewer's font is unknown, so the layout leaves slack rather than measuring).
 */

export type BadgeTone = keyof typeof BADGE_COLORS;

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);

/** Strip control characters and clip by code point, so a long or odd name cannot break the badge. */
export function clipText(s: string, max = 40): string {
  const clean = s.replace(/[\u0000-\u001f\u007f]/g, '').trim();
  const cps = [...clean];
  return cps.length > max ? `${cps.slice(0, max - 1).join('')}…` : clean;
}

/** Approximate advance width at 11 px: narrow letters, wide letters, digits. */
export function textWidth(s: string): number {
  let w = 0;
  for (const ch of s) w += /[iljtf.,:;'|!]/.test(ch) ? 3.4 : /[mwMW@]/.test(ch) ? 9.6 : /[A-Z0-9%]/.test(ch) ? 7.4 : /[\u0000-\u00ff]/.test(ch) ? 6.4 : 11;
  return Math.ceil(w);
}

export function badgeSvg(label: string, value: string, tone: BadgeTone): string {
  const l = clipText(label);
  const v = clipText(value, 24);
  const pad = 7;
  const lw = textWidth(l) + pad * 2;
  const vw = textWidth(v) + pad * 2;
  const W = lw + vw;
  const H = 20;
  const c = BADGE_COLORS;
  const font = "'IBM Plex Sans', Verdana, 'DejaVu Sans', sans-serif";
  return [
    `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" role="img" aria-label="${esc(`${l}: ${v}`)}">`,
    `<title>${esc(`${l}: ${v}`)}</title>`,
    `<rect width="${W}" height="${H}" rx="3" fill="${c.label}"/>`,
    `<rect x="${lw}" width="${vw}" height="${H}" fill="${c[tone]}"/>`,
    `<rect x="${lw}" width="3" height="${H}" fill="${c[tone]}"/>`,
    `<g fill="${c.text}" font-family="${font}" font-size="11" text-anchor="middle">`,
    `<text x="${lw / 2}" y="14">${esc(l)}</text>`,
    `<text x="${lw + vw / 2}" y="14">${esc(v)}</text>`,
    `</g></svg>`,
  ].join('');
}

/** Tone for a 30-day uptime percentage. */
export const uptimeTone = (p: number | null): BadgeTone => (p === null ? 'none' : p >= 99 ? 'up' : p >= 95 ? 'degraded' : 'down');
