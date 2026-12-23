import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

// Route-level audit: every files handler, called the way Next calls it, with hostile paths.
const base = fs.mkdtempSync(path.join(os.tmpdir(), 'labpal-routes-'));
const root = path.join(base, 'root');
const SECRET = 'TOP-SECRET-OUTSIDE';
Object.assign(process.env, { DEMO_MODE: 'true', DATA_DIR: path.join(base, 'data'), STORAGE_ROOT: root, LABPAL_NO_BACKGROUND: '1' });

type Handler = (req: Request, ctx: { params: Promise<Record<string, string>> }) => Promise<Response>;
let raw: Handler, list: Handler, search: Handler, op: Handler, upInit: Handler, upPut: Handler, upDone: Handler;
const ctx = (params: Record<string, string> = {}) => ({ params: Promise.resolve(params) });
const get = (h: Handler, q: Record<string, string>) => h(new Request(`http://lab.local/api/x?${new URLSearchParams(q)}`), ctx());
const post = (h: Handler, body: unknown, params: Record<string, string> = {}) => h(new Request('http://lab.local/api/x', { method: 'POST', body: JSON.stringify(body), headers: { 'content-type': 'application/json' } }), ctx(params));

/** Hash of every file outside the storage root (and outside LabPal's own data dir). */
function outside(): Record<string, string> {
  const out: Record<string, string> = {};
  const walk = (dir: string) => {
    for (const d of fs.readdirSync(dir, { withFileTypes: true })) {
      const p = path.join(dir, d.name);
      if (p === root || p === path.join(base, 'data')) continue;
      if (d.isSymbolicLink()) out[p] = `link:${fs.readlinkSync(p)}`;
      else if (d.isDirectory()) walk(p);
      else out[p] = crypto.createHash('sha256').update(fs.readFileSync(p)).digest('hex');
    }
  };
  walk(base);
  return out;
}

const HOSTILE = [
  '../secret.txt', '..', '../', 'a/../../secret.txt', '..\\secret.txt', 'a\\..\\..\\secret.txt',
  '%2e%2e/secret.txt', '%252e%252e/secret.txt', '..%2fsecret.txt', '..%252fsecret.txt', '%2e%2e%5csecret.txt',
  'a/\0/x', '\0', 'secret.txt\0.png', 'escape-link', 'escape-dir', 'escape-dir/secret.txt', 'escape-dir/new',
  'dangle', 'dangle-dir', 'dangle-dir/x', 'loop-a', 'loop-b/x', '/etc/passwd', '//etc/passwd', '名前/../../secret.txt',
  'x'.repeat(300), ('d'.repeat(200) + '/').repeat(25),
];

beforeAll(async () => {
  fs.mkdirSync(path.join(root, 'a/b'), { recursive: true });
  fs.writeFileSync(path.join(root, 'a/b/file.txt'), 'inside');
  fs.writeFileSync(path.join(root, '名前.txt'), 'unicode');
  fs.writeFileSync(path.join(base, 'secret.txt'), SECRET);
  fs.mkdirSync(path.join(base, 'elsewhere'));
  fs.symlinkSync(path.join(base, 'secret.txt'), path.join(root, 'escape-link'));
  fs.symlinkSync(base, path.join(root, 'escape-dir'));
  fs.symlinkSync(path.join(base, 'elsewhere/created.txt'), path.join(root, 'dangle'));
  fs.symlinkSync(path.join(base, 'elsewhere/newdir'), path.join(root, 'dangle-dir'));
  fs.symlinkSync(path.join(root, 'loop-b'), path.join(root, 'loop-a'));
  fs.symlinkSync(path.join(root, 'loop-a'), path.join(root, 'loop-b'));
  for (const [n, c] of [['page.html', '<script>alert(1)</script>'], ['pic.svg', '<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>'], ['app.js', 'alert(1)'], ['feed.xml', '<x/>'], ['photo.png', 'png'], ['notes.txt', 'hello'], ['README', 'no extension'], ['movie.mp4', 'mp4']])
    fs.writeFileSync(path.join(root, n!), c!);
  raw = (await import('@/app/api/files/raw/route')).GET as unknown as Handler;
  list = (await import('@/app/api/files/list/route')).GET as unknown as Handler;
  search = (await import('@/app/api/files/search/route')).GET as unknown as Handler;
  op = (await import('@/app/api/files/op/route')).POST as unknown as Handler;
  upInit = (await import('@/app/api/files/upload/route')).POST as unknown as Handler;
  upPut = (await import('@/app/api/files/upload/[id]/route')).PUT as unknown as Handler;
  upDone = (await import('@/app/api/files/upload/[id]/complete/route')).POST as unknown as Handler;
});
afterAll(() => fs.rmSync(base, { recursive: true, force: true }));

describe('files routes refuse every escape', () => {
  it('reads: raw, list and search never reveal anything outside the root', async () => {
    const before = outside();
    for (const p of HOSTILE) {
      for (const dl of ['0', '1']) {
        const r = await get(raw, { path: p, download: dl });
        expect([400, 404], `raw ${JSON.stringify(p)} → ${r.status}`).toContain(r.status);
        expect(await r.text()).not.toContain(SECRET);
      }
      const l = await get(list, { path: p });
      expect(l.status, `list ${JSON.stringify(p)}`).toBeGreaterThanOrEqual(400);
      const s = await get(search, { path: p, q: 'secret' });
      if (s.status === 200) expect(((await s.json()) as { results: unknown[] }).results).toEqual([]);
    }
    const all = (await (await get(search, { path: '', q: 'e' })).json()) as { results: { path: string }[] };
    expect(all.results.map((r) => r.path)).not.toContain('escape-link');
    expect(outside()).toEqual(before);
  });

  it('writes: mkdir, rename, move, delete and uploads never touch anything outside', async () => {
    const before = outside();
    for (const p of HOSTILE) {
      for (const body of [
        { op: 'mkdir', path: p, name: 'x' },
        { op: 'mkdir', path: '', name: p },
        { op: 'rename', path: p, name: 'y' },
        { op: 'move', path: p, dest: '' },
        { op: 'move', path: 'a/b/file.txt', dest: p },
        { op: 'delete', path: p },
      ]) {
        const r = await post(op, body);
        // Literal names that stay inside (e.g. "%2e%2e") may succeed; escapes may not.
        if (r.status === 200) {
          const res = (await r.json()) as { path: string | null };
          if (res.path) expect(fs.realpathSync(path.join(root, res.path)).startsWith(fs.realpathSync(root) + path.sep), `${JSON.stringify(body)} → ${res.path}`).toBe(true);
        }
      }
      for (const init of [{ dir: p, name: 'u.txt', size: 3 }, { dir: '', name: p, size: 3, overwrite: true }]) {
        const r = await post(upInit, init);
        if (r.status !== 201) continue;
        const { id } = (await r.json()) as { id: string };
        await upPut(new Request(`http://lab.local/api/x?offset=0`, { method: 'PUT', body: 'abc' }), ctx({ id }));
        const done = await post(upDone, { overwrite: true }, { id });
        if (done.status === 200) {
          const res = (await done.json()) as { path: string };
          expect(fs.realpathSync(path.join(root, res.path)).startsWith(fs.realpathSync(root) + path.sep), `${JSON.stringify(init)} → ${res.path}`).toBe(true);
        }
      }
      // Restore the fixture a move may have relocated.
      if (!fs.existsSync(path.join(root, 'a/b/file.txt'))) {
        fs.mkdirSync(path.join(root, 'a/b'), { recursive: true });
        fs.writeFileSync(path.join(root, 'a/b/file.txt'), 'inside');
      }
    }
    expect(outside()).toEqual(before);
    expect(fs.existsSync(path.join(base, 'elsewhere/created.txt'))).toBe(false);
    expect(fs.existsSync(path.join(base, 'elsewhere/newdir'))).toBe(false);
  });

  it('a unicode name round-trips: listed, served, downloadable with an RFC 5987 filename', async () => {
    const l = (await (await get(list, { path: '' })).json()) as { entries: { name: string }[] };
    expect(l.entries.map((e) => e.name)).toContain('名前.txt');
    const r = await get(raw, { path: '名前.txt', download: '1' });
    expect(r.status).toBe(200);
    expect(await r.text()).toBe('unicode');
    expect(r.headers.get('content-disposition')).toBe(`attachment; filename="__.txt"; filename*=UTF-8''${encodeURIComponent('名前.txt')}`);
  });
});

describe('serving policy', () => {
  it.each(['page.html', 'pic.svg', 'app.js', 'feed.xml'])('%s is always an attachment in a sandbox, even when previewed', async (name) => {
    const r = await get(raw, { path: name });
    expect(r.status).toBe(200);
    expect(r.headers.get('content-disposition')).toMatch(/^attachment;/);
    expect(r.headers.get('content-security-policy')).toMatch(/^sandbox; default-src 'none'/);
    expect(r.headers.get('x-content-type-options')).toBe('nosniff');
    // Never a type a browser would run as a page or script. SVG keeps its image type so the
    // preview (<img>, where scripts never run) works; opened directly it downloads.
    expect(r.headers.get('content-type')).toMatch(name.endsWith('.svg') ? /^image\/svg\+xml$/ : /^text\/plain/);
  });

  it('plain text and images preview inline; text sandboxed; media keep their native players', async () => {
    const txt = await get(raw, { path: 'notes.txt' });
    expect(txt.headers.get('content-disposition')).toMatch(/^inline;/);
    expect(txt.headers.get('content-type')).toBe('text/plain; charset=utf-8');
    expect(txt.headers.get('content-security-policy')).toMatch(/^sandbox/);
    const png = await get(raw, { path: 'photo.png' });
    expect(png.headers.get('content-disposition')).toMatch(/^inline;/);
    expect(png.headers.get('content-type')).toBe('image/png');
    const mp4 = await get(raw, { path: 'movie.mp4' });
    expect(mp4.headers.get('content-disposition')).toMatch(/^inline;/);
    expect(mp4.headers.get('content-security-policy')).toBeNull();
    const bin = await get(raw, { path: 'README' });
    expect(bin.headers.get('content-disposition')).toMatch(/^attachment;/);
  });

  it('opens the file itself, not whatever a symlink is swapped to: inside links resolve to their real target', async () => {
    fs.symlinkSync(path.join(root, 'notes.txt'), path.join(root, 'notes-link.txt'));
    const r = await get(raw, { path: 'notes-link.txt' });
    expect(r.status).toBe(200);
    expect(await r.text()).toBe('hello');
  });
});
