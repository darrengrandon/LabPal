import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { cleanName, cleanRel, resolveSafe } from '@/server/files/jail';
import { listDir, move, remove, rename, mkdir, search } from '@/server/files/ops';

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

  it('mkdir, rename, move, search, delete inside the root', async () => {
    await mkdir(root, '', 'new');
    expect(await rename(root, 'a/b/file.txt', 'renamed.txt')).toBe('a/b/renamed.txt');
    expect(await move(root, 'a/b/renamed.txt', 'new')).toBe('new/renamed.txt');
    expect((await search(root, '', 'RENAMED')).map((e) => e.path)).toEqual(['new/renamed.txt']);
    await remove(root, 'new');
    expect(fs.existsSync(path.join(root, 'new'))).toBe(false);
  });
});
