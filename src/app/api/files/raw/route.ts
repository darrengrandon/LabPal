import path from 'node:path';
import { Readable } from 'node:stream';
import { api, HttpError } from '@/server/api';
import { JailError, openInside, resolveSafe } from '@/server/files/jail';
import { resolveDestination } from '@/server/files/destinations';
import { fileKind, isScriptCapable, mimeFor, servePolicy } from '@/lib/filekind';

function disposition(type: 'inline' | 'attachment', name: string) {
  const ascii = name.replace(/[^\x20-\x7e]|["\\]/g, '_');
  return `${type}; filename="${ascii}"; filename*=UTF-8''${encodeURIComponent(name)}`;
}

/** Streams a file (Range supported for video seeking). Inline only for safe types. */
export const GET = api(async (req) => {
  const sp = new URL(req.url).searchParams;
  const { absRoot } = resolveDestination(sp.get('root'));
  const abs = resolveSafe(absRoot, sp.get('path') ?? '');
  const opened = await openInside(absRoot, sp.get('path') ?? '').catch((e: unknown) => {
    if (e instanceof JailError) throw e;
    return null;
  });
  if (!opened || !opened.stat.isFile()) {
    await opened?.handle.close();
    throw new HttpError(404, 'File not found');
  }
  const { handle, stat: st } = opened;
  const name = path.basename(abs);
  const kind = fileKind(name);
  const download = sp.get('download') === '1' || servePolicy(name) === 'attachment';
  const mime = mimeFor(name);
  const headers: Record<string, string> = {
    'content-type': mime,
    'accept-ranges': 'bytes',
    'cache-control': 'private, no-cache',
    'x-content-type-options': 'nosniff',
    'x-frame-options': 'SAMEORIGIN', // the PDF preview frames this route
    'referrer-policy': 'same-origin',
    'cross-origin-resource-policy': 'same-origin',
    'content-disposition': disposition(download ? 'attachment' : 'inline', name),
  };
  // Everything but pdf/media (which keep their native viewers) is sandboxed: no script, no
  // same-origin access, even if a browser ignored the attachment.
  if (!['pdf', 'video', 'audio'].includes(kind) || isScriptCapable(name)) headers['content-security-policy'] = "sandbox; default-src 'none'; img-src 'self' data:; style-src 'unsafe-inline'";

  let start = 0;
  let end = st.size - 1;
  let status = 200;
  const range = req.headers.get('range');
  if (range && st.size > 0) {
    const m = /^bytes=(\d*)-(\d*)$/.exec(range);
    if (!m || (m[1] === '' && m[2] === '')) {
      await handle.close();
      return new Response(null, { status: 416, headers: { 'content-range': `bytes */${st.size}` } });
    }
    if (m[1] === '') start = Math.max(0, st.size - Number(m[2]));
    else {
      start = Number(m[1]);
      end = m[2] ? Math.min(Number(m[2]), st.size - 1) : st.size - 1;
    }
    if (start > end || start >= st.size) {
      await handle.close();
      return new Response(null, { status: 416, headers: { 'content-range': `bytes */${st.size}` } });
    }
    status = 206;
    headers['content-range'] = `bytes ${start}-${end}/${st.size}`;
  }
  headers['content-length'] = String(st.size === 0 ? 0 : end - start + 1);
  if (st.size === 0) {
    await handle.close();
    return new Response(null, { status: 200, headers });
  }
  const stream = handle.createReadStream({ start, end }); // closes the handle when done
  req.signal.addEventListener('abort', () => stream.destroy(), { once: true });
  return new Response(Readable.toWeb(stream) as ReadableStream, { status, headers });
});
