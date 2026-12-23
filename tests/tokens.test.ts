import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { THEME_META } from '@/lib/theme-meta';

const root = path.resolve(__dirname, '..');
const css = fs.readFileSync(path.join(root, 'src/app/globals.css'), 'utf8');

function walk(dir: string): string[] {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(path.join(dir, e.name)) : [path.join(dir, e.name)]));
}

/** Token values from the first (dark) and the explicit light theme blocks. */
function token(name: string, theme: 'dark' | 'light') {
  const block = theme === 'dark' ? css.slice(css.indexOf(':root'), css.indexOf('}', css.indexOf(':root'))) : css.slice(css.indexOf("[data-theme='light']"), css.indexOf('}', css.indexOf("[data-theme='light']")));
  return new RegExp(`--${name}:\\s*(#[0-9a-fA-F]{3,8})`).exec(block)?.[1];
}

describe('design tokens are single-source', () => {
  it('meta/manifest colours mirror globals.css tokens', () => {
    expect(THEME_META.darkSurface).toBe(token('surface', 'dark'));
    expect(THEME_META.darkBg).toBe(token('bg', 'dark'));
    expect(THEME_META.lightSurface).toBe(token('surface', 'light'));
  });

  it('badge colours mirror the light theme tokens', async () => {
    const { BADGE_COLORS } = await import('@/lib/theme-meta');
    expect(BADGE_COLORS).toEqual({ up: token('up', 'light'), degraded: token('degraded', 'light'), down: token('down', 'light'), maintenance: token('maint', 'light'), none: token('text-muted', 'light'), label: token('text', 'light'), text: token('surface', 'light') });
  });

  it('components and pages contain no hard-coded colours', () => {
    const files = walk(path.join(root, 'src')).filter((f) => /\.(tsx|ts)$/.test(f) && !f.endsWith('theme-meta.ts') && !f.includes(`${path.sep}server${path.sep}`));
    const offenders: string[] = [];
    for (const f of files) {
      const src = fs.readFileSync(f, 'utf8');
      for (const m of src.matchAll(/(['"`])(#[0-9a-fA-F]{3}|#[0-9a-fA-F]{6}|rgba?\(|hsla?\()/g)) offenders.push(`${path.relative(root, f)}: ${m[2]}`);
    }
    expect(offenders).toEqual([]);
  });
});
