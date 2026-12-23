import fs from 'node:fs';
import path from 'node:path';
import { Readable } from 'node:stream';
import { api, HttpError } from '@/server/api';
import { resolveSafe } from '@/server/files/jail';
import { storageRoot } from '@/server/files/root';
import { fileKind, mimeFor } from '@/lib/filekind';

function disposition(type: 'inline' | 'attachment', name: string) {
  const ascii = name.replace(/[^\x20-\x7e]|["\\]/g, '_');
  return `${type}; filename="${ascii}"; filename*=UTF-8''${encodeURIComponent(name)}`;
}

/** Streams a file (Range supported for video seeking). Inline only for safe types. */
export const GET = api(async (req) => {
  const sp = new URL(req.url).searchParams;
  const abs = resolveSafe(storageRoot(), sp.get('path') ?? '');
  const st = await fs.promises.stat(abs).catch(() => null);
  if (!st || !st.isFile()) throw new HttpError(404, 'File not found');
  const name = path.basename(abs);
  const kind = fileKind(name);
  const download = sp.get('download') === '1';
  const mime = mimeFor(name);
  const headers: Record<string, string> = {
    'content-type': mime,
    'accept-ranges': 'bytes',
    'cache-control': 'private, no-cache',
    'x-content-type-options': 'nosniff',
    'content-disposition': disposition(download ? 'attachment' : 'inline', name),
  };
  // Script-capable formats (svg) may only run in a sandbox; pdf/media keep their native viewers.
  if (!download && !['pdf', 'video', 'audio'].includes(kind)) headers['content-security-policy'] = "sandbox; default-src 'none'; img-src 'self' data:; style-src 'unsafe-inline'";

  let start = 0;
  let end = st.size - 1;
  let status = 200;
  const range = req.headers.get('range');
  if (range && st.size > 0) {
    const m = /^bytes=(\d*)-(\d*)$/.exec(range);
    if (!m || (m[1] === '' && m[2] === '')) return new Response(null, { status: 416, headers: { 'content-range': `bytes */${st.size}` } });
    if (m[1] === '') start = Math.max(0, st.size - Number(m[2]));
    else {
      start = Number(m[1]);
      end = m[2] ? Math.min(Number(m[2]), st.size - 1) : st.size - 1;
    }
    if (start > end || start >= st.size) return new Response(null, { status: 416, headers: { 'content-range': `bytes */${st.size}` } });
    status = 206;
    headers['content-range'] = `bytes ${start}-${end}/${st.size}`;
  }
  headers['content-length'] = String(st.size === 0 ? 0 : end - start + 1);
  if (st.size === 0) return new Response(null, { status: 200, headers });
  const stream = fs.createReadStream(abs, { start, end });
  req.signal.addEventListener('abort', () => stream.destroy(), { once: true });
  return new Response(Readable.toWeb(stream) as ReadableStream, { status, headers });
});
