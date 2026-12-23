import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { cleanName, cleanRel, openInside, resolveSafe } from '@/server/files/jail';
import { listDir, move, remove, rename, mkdir, search } from '@/server/files/ops';
import { Uploads } from '@/server/files/uploads';

let base: string;
let root: string;

beforeAll(() => {
  base = fs.mkdtempSync(path.join(os.tmpdir(), 'labpal-jail-'));
  root = path.join(base, 'root');
  fs.mkdirSync(path.join(root, 'a/b'), { recursive: true });
  fs.writeFileSync(path.join(root, 'a/b/file.txt'), 'hi');
  fs.writeFileSync(path.join(base, 'secret.txt'), 'nope');
  fs.symlinkSync(path.join(base, 'secret.txt'), path.join(root, 'escape-link'));
  fs.symlinkSync(base, path.join(root, 'escape-dir'));
  fs.symlinkSync(path.join(root, 'a'), path.join(root, 'inside-link'));
  // Dangling links: the target does not exist (yet). Writing through one creates it outside.
  fs.symlinkSync(path.join(base, 'not-yet.txt'), path.join(root, 'dangle'));
  fs.symlinkSync(path.join(base, 'no-such-dir'), path.join(root, 'dangle-dir'));
  fs.symlinkSync(path.join(root, 'loop-b'), path.join(root, 'loop-a'));
  fs.symlinkSync(path.join(root, 'loop-a'), path.join(root, 'loop-b'));
});
afterAll(() => fs.rmSync(base, { recursive: true, force: true }));

describe('path jail', () => {
  it.each(['../secret.txt', 'a/../../secret.txt', '..', 'a/b/../../..', '..\\secret.txt', 'a/\0b'])('rejects %j', (p) => {
    expect(() => resolveSafe(root, p)).toThrow();
  });

  it('treats absolute paths as relative to the root', () => {
    expect(resolveSafe(root, '/etc/passwd')).toBe(path.join(fs.realpathSync(root), 'etc/passwd'));
  });

  it('resolves normal paths', () => {
    expect(resolveSafe(root, 'a/b/file.txt')).toBe(path.join(fs.realpathSync(root), 'a/b/file.txt'));
    expect(resolveSafe(root, '')).toBe(fs.realpathSync(root));
    expect(cleanRel('/a//b/./c/')).toBe('a/b/c');
  });

  it('refuses symlinks that point outside the root', () => {
    expect(() => resolveSafe(root, 'escape-link')).toThrow(/escapes/);
    expect(() => resolveSafe(root, 'escape-dir/secret.txt')).toThrow(/escapes/);
    expect(() => resolveSafe(root, 'escape-dir/new-file')).toThrow(/escapes/);
  });

  it('refuses dangling and looping symlinks (their target cannot be checked)', () => {
    for (const p of ['dangle', 'dangle-dir', 'dangle-dir/x.txt', 'loop-a', 'loop-b/x', 'a/../dangle']) expect(() => resolveSafe(root, p), p).toThrow(/symlink|escapes/);
    expect(fs.existsSync(path.join(base, 'not-yet.txt'))).toBe(false);
  });

  it('a missing path below a real folder is still fine (new files, uploads)', () => {
    expect(resolveSafe(root, 'a/b/new/deeper.txt')).toBe(path.join(fs.realpathSync(root), 'a/b/new/deeper.txt'));
  });

  it('percent-encoded dot segments are literal names, never parent references', () => {
    // Routes get query strings decoded once; whatever is left is a literal name.
    for (const p of ['%2e%2e/secret.txt', '%252e%252e/secret.txt', '..%2fsecret.txt', '%2e%2e%5csecret.txt', '.../secret.txt', '..../x']) {
      const abs = resolveSafe(root, p);
      expect(abs.startsWith(fs.realpathSync(root) + path.sep), p).toBe(true);
    }
  });

  it('limits names and paths by bytes, as the filesystem does', () => {
    expect(() => cleanName('a'.repeat(255))).not.toThrow();
    expect(() => cleanName('a'.repeat(256))).toThrow();
    // 128 × 2-byte characters = 256 bytes: too long for ext4 even though .length is 128.
    expect(() => cleanName('é'.repeat(128))).toThrow();
    expect(() => cleanName('名'.repeat(86))).toThrow(); // 258 bytes
    expect(cleanName('名'.repeat(85))).toBe('名'.repeat(85)); // 255 bytes
    expect(() => cleanRel(('d'.repeat(200) + '/').repeat(25))).toThrow(); // > 4096 bytes
    expect(() => cleanRel('a/' + 'b'.repeat(256))).toThrow(); // one segment too long
  });

  it('fuzz: no combination of tricky segments resolves outside the root', () => {
    const realRoot = fs.realpathSync(root);
    const pieces = ['..', '.', '', 'a', 'b', '/', '\\', '%2e%2e', '..\\', 'escape-link', 'escape-dir', 'inside-link', 'dangle', 'dangle-dir', 'loop-a', '\0', 'secret.txt', '名前', ' ', '~'];
    let seed = 0x5eed;
    const rand = () => ((seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff);
    let accepted = 0;
    for (let i = 0; i < 3000; i++) {
      const n = 1 + Math.floor(rand() * 7);
      const p = Array.from({ length: n }, () => pieces[Math.floor(rand() * pieces.length)]).join(rand() < 0.7 ? '/' : '');
      let abs: string;
      try {
        abs = resolveSafe(root, p);
      } catch {
        continue;
      }
      accepted++;
      expect(abs === realRoot || abs.startsWith(realRoot + path.sep), p).toBe(true);
      // Whatever exists along the way really is inside.
      let cur = abs;
      while (!fs.existsSync(cur)) cur = path.dirname(cur);
      const real = fs.realpathSync(cur);
      expect(real === realRoot || real.startsWith(realRoot + path.sep), p).toBe(true);
    }
    expect(accepted).toBeGreaterThan(300); // the fuzz really exercises accepted paths too
  });

  it('openInside opens the real file and refuses escapes, dangling links and folders-as-links', async () => {
    const o = await openInside(root, 'inside-link/b/file.txt');
    expect(o.real).toBe(path.join(fs.realpathSync(root), 'a/b/file.txt'));
    expect((await o.handle.readFile()).toString()).toBe('hi');
    await o.handle.close();
    for (const p of ['escape-link', 'escape-dir/secret.txt', 'dangle', 'loop-a', '../secret.txt']) await expect(openInside(root, p), p).rejects.toThrow();
  });

  it('allows symlinks that stay inside', () => {
    expect(() => resolveSafe(root, 'inside-link/b/file.txt')).not.toThrow();
  });

  it('validates names', () => {
    for (const bad of ['', '.', '..', 'a/b', 'a\\b', 'x\0']) expect(() => cleanName(bad)).toThrow();
    expect(cleanName(' ok.txt ')).toBe('ok.txt');
  });

  it('listing hides escaping symlinks', async () => {
    const names = (await listDir(root, '')).map((e) => e.name);
    expect(names).toContain('a');
    expect(names).not.toContain('escape-link');
    expect(names).not.toContain('escape-dir');
  });

  it('file ops cannot target outside or the root itself', async () => {
    await expect(remove(root, '')).rejects.toThrow();
    await expect(remove(root, '../secret.txt')).rejects.toThrow();
    await expect(rename(root, 'a/b/file.txt', '../x')).rejects.toThrow();
    await expect(move(root, 'a', 'a/b')).rejects.toThrow(/itself/);
    await expect(mkdir(root, '..', 'x')).rejects.toThrow();
    expect(fs.existsSync(path.join(base, 'secret.txt'))).toBe(true);
  });

  it('no operation writes through a dangling symlink', async () => {
    await expect(mkdir(root, 'dangle-dir', 'x')).rejects.toThrow();
    fs.writeFileSync(path.join(root, 'top.txt'), 'x');
    await expect(rename(root, 'top.txt', 'dangle')).rejects.toThrow(/symlink/);
    fs.rmSync(path.join(root, 'top.txt'));
    const up = new Uploads(root, path.join(base, 'tmp'));
    await expect(up.init('', 'dangle', 2, true)).rejects.toThrow(/symlink/);
    await expect(up.init('dangle-dir', 'x.txt', 2)).rejects.toThrow(/symlink/);
    expect(fs.existsSync(path.join(base, 'not-yet.txt'))).toBe(false);
    expect(fs.existsSync(path.join(base, 'no-such-dir'))).toBe(false);
  });

  it('mkdir, rename, move, search, delete inside the root', async () => {
    await mkdir(root, '', 'new');
    expect(await rename(root, 'a/b/file.txt', 'renamed.txt')).toBe('a/b/renamed.txt');
    expect(await move(root, 'a/b/renamed.txt', 'new')).toBe('new/renamed.txt');
    expect((await search(root, '', 'RENAMED')).map((e) => e.path)).toEqual(['new/renamed.txt']);
    await remove(root, 'new');
    expect(fs.existsSync(path.join(root, 'new'))).toBe(false);
  });
});
