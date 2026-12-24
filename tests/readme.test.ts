import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

const root = path.resolve(__dirname, '..');
const readme = fs.readFileSync(path.join(root, 'README.md'), 'utf8');

describe('README', () => {
  it('every local link and image exists', () => {
    const targets = [...readme.matchAll(/\]\(([^)\s]+)\)|<img[^>]*\ssrc="([^"]+)"/g)].map((m) => m[1] ?? m[2]!).filter((t) => !/^(https?:|mailto:|#)/.test(t));
    expect(targets.length).toBeGreaterThan(4);
    for (const t of targets) expect(fs.existsSync(path.join(root, t.split('#')[0]!)), t).toBe(true);
  });
  it('names files and commands that exist', () => {
    for (const f of ['install.sh', 'deploy/socket-proxy.yml', 'deploy/labpal.service', 'docker-compose.yml', 'check.sh']) {
      expect(readme).toContain(f.split('/').pop()!);
      expect(fs.existsSync(path.join(root, f)), f).toBe(true);
    }
    for (const opt of [...readme.matchAll(/`(--[a-z-]+)/g)].map((m) => m[1]!)) expect(fs.readFileSync(path.join(root, 'install.sh'), 'utf8'), opt).toContain(`${opt})`);
  });
  it('every image has alt text, and the screenshot placeholders keep their page sizes', () => {
    for (const m of readme.matchAll(/!\[([^\]]*)\]\(/g)) expect(m[1]!.length).toBeGreaterThan(10);
    for (const m of readme.matchAll(/<img([^>]*)>/g)) expect(m[1]).toMatch(/\salt="[^"]{10,}"/);
    const size = (f: string) => /width="(\d+)" height="(\d+)"/.exec(fs.readFileSync(path.join(root, 'docs/screenshots', f), 'utf8'))!.slice(1).map(Number);
    expect(size('desktop.svg')).toEqual([1280, 800]);
    expect(size('mobile.svg')).toEqual([390, 844]);
    expect(size('raspberry-pi-5.svg')).toEqual([1280, 800]);
  });
});
