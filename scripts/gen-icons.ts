// Generates PWA PNG icons (flat, matches public/icon.svg). Node here lacks type stripping, so:
//   tsc --ignoreConfig scripts/gen-icons.ts --rewriteRelativeImportExtensions --module nodenext --outDir /tmp/gen && node /tmp/gen/scripts/gen-icons.js
import fs from 'node:fs';
import { makePng } from '../src/server/demo/files.ts';

const BG: [number, number, number] = [24, 27, 26];
const FG: [number, number, number] = [228, 231, 228];
const UP: [number, number, number] = [95, 191, 128];
const AMBER: [number, number, number] = [216, 168, 74];

function icon(size: number, safe: number) {
  const s = size / 64;
  const inset = (64 - 64 * safe) / 2;
  const tx = (v: number) => inset + v * safe;
  const box = { x0: tx(17), x1: tx(47), y0: tx(12), y1: tx(52) };
  const line = 3 * safe;
  const rows = [tx(26), tx(39)];
  const leds: [number, number, [number, number, number]][] = [
    [tx(24), tx(19), UP],
    [tx(24), tx(32.5), UP],
    [tx(24), tx(45.5), AMBER],
  ];
  return makePng(size, size, (px, py) => {
    const x = px / s;
    const y = py / s;
    for (const [cx, cy, c] of leds) if ((x - cx) ** 2 + (y - cy) ** 2 <= (2 * safe) ** 2) return c;
    const inX = x >= box.x0 - line / 2 && x <= box.x1 + line / 2;
    const inY = y >= box.y0 - line / 2 && y <= box.y1 + line / 2;
    const onEdge = inX && inY && (Math.abs(x - box.x0) <= line / 2 || Math.abs(x - box.x1) <= line / 2 || Math.abs(y - box.y0) <= line / 2 || Math.abs(y - box.y1) <= line / 2);
    const onRow = x >= box.x0 && x <= box.x1 && rows.some((r) => Math.abs(y - r) <= line / 2);
    return onEdge || onRow ? FG : BG;
  });
}

fs.writeFileSync('public/icon-192.png', icon(192, 1));
fs.writeFileSync('public/icon-512.png', icon(512, 0.8)); // maskable safe zone
fs.writeFileSync('src/app/apple-icon.png', icon(180, 0.9));
console.log('icons written');
