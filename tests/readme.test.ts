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
  it('carries the nominative-use note for hardware product names', () => {
    expect(readme).toMatch(/Hardware product names belong to their respective owners and are used only to identify the\s+devices a host reports/);
  });
  // Spec change (Phase 5): the SVG placeholders became real PNG captures of the same names and
  // sizes, so the size is read from the PNG header instead of the SVG's width / height.
  it('every image has alt text, and the screenshots keep their page sizes', () => {
    for (const m of readme.matchAll(/!\[([^\]]*)\]\(/g)) expect(m[1]!.length).toBeGreaterThan(10);
    for (const m of readme.matchAll(/<img([^>]*)>/g)) expect(m[1]).toMatch(/\salt="[^"]{10,}"/);
    const size = (f: string) => {
      const b = fs.readFileSync(path.join(root, 'docs/screenshots', f));
      expect(b.subarray(1, 4).toString('latin1'), `${f} is a PNG`).toBe('PNG');
      return [b.readUInt32BE(16), b.readUInt32BE(20)];
    };
    expect(size('desktop.png')).toEqual([1280, 800]);
    expect(size('mobile.png')).toEqual([390, 844]);
    expect(size('raspberry-pi-5.png')).toEqual([1280, 800]);
    expect(size('rtx-4070-super-xray.png')).toEqual([1280, 800]);
    expect(size('peripherals.png')).toEqual([1280, 800]);
    expect(size('desktop-wide.png')).toEqual([1920, 1080]);
  });
});
