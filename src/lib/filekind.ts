import type { FileKind } from './types';

const ext = (n: string) => (n.includes('.') ? n.slice(n.lastIndexOf('.') + 1).toLowerCase() : '');

const KIND: Record<string, FileKind> = {};
for (const e of ['png', 'jpg', 'jpeg', 'gif', 'webp', 'avif', 'bmp', 'svg', 'ico']) KIND[e] = 'image';
for (const e of ['mp4', 'webm', 'mov', 'm4v', 'mkv', 'ogv']) KIND[e] = 'video';
for (const e of ['mp3', 'flac', 'wav', 'ogg', 'm4a', 'opus']) KIND[e] = 'audio';
KIND.pdf = 'pdf';
for (const e of ['ts', 'tsx', 'js', 'jsx', 'mjs', 'cjs', 'json', 'yml', 'yaml', 'toml', 'sh', 'bash', 'py', 'go', 'rs', 'c', 'h', 'cpp', 'java', 'rb', 'php', 'css', 'html', 'xml', 'sql', 'ini', 'conf', 'env', 'dockerfile', 'nix', 'lua'])
  KIND[e] = 'code';
for (const e of ['txt', 'md', 'log', 'csv', 'nfo']) KIND[e] = 'text';
for (const e of ['zip', 'tar', 'gz', 'tgz', 'xz', '7z', 'rar', 'zst', 'bz2', 'iso']) KIND[e] = 'archive';

export function fileKind(name: string): FileKind {
  const lower = name.toLowerCase();
  if (lower === 'dockerfile' || lower === 'makefile' || lower.startsWith('.env')) return 'code';
  return KIND[ext(name)] ?? 'other';
}

const MIME: Record<string, string> = {
  png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', webp: 'image/webp', avif: 'image/avif',
  bmp: 'image/bmp', ico: 'image/x-icon', svg: 'image/svg+xml',
  mp4: 'video/mp4', webm: 'video/webm', mov: 'video/quicktime', m4v: 'video/mp4', ogv: 'video/ogg', mkv: 'video/x-matroska',
  mp3: 'audio/mpeg', flac: 'audio/flac', wav: 'audio/wav', ogg: 'audio/ogg', m4a: 'audio/mp4', opus: 'audio/opus',
  pdf: 'application/pdf', json: 'application/json', zip: 'application/zip',
};

/** Mime for serving. Anything script-capable (html, js, svg) is served as text or sandboxed by the route. */
export function mimeFor(name: string): string {
  const k = fileKind(name);
  const m = MIME[ext(name)];
  if (m) return m;
  if (k === 'code' || k === 'text') return 'text/plain; charset=utf-8';
  return 'application/octet-stream';
}

/** Types a browser could run as a page or script if it rendered them in LabPal's origin. */
const SCRIPT_CAPABLE = new Set(['html', 'htm', 'xhtml', 'xht', 'shtml', 'mht', 'mhtml', 'hta', 'svg', 'svgz', 'xml', 'xsl', 'xslt', 'rdf', 'js', 'mjs', 'cjs', 'jsx', 'wasm', 'swf']);
export const isScriptCapable = (name: string) => SCRIPT_CAPABLE.has(ext(name));

/**
 * How the file route sends a file. Inline only where the browser shows it safely: images
 * (not SVG), media, PDF and plain text. Script-capable and unknown types always download.
 */
export function servePolicy(name: string): 'inline' | 'attachment' {
  if (isScriptCapable(name)) return 'attachment';
  const k = fileKind(name);
  return k === 'image' || k === 'video' || k === 'audio' || k === 'pdf' || k === 'text' || k === 'code' ? 'inline' : 'attachment';
}
