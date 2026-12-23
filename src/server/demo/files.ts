import 'server-only';
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';

/** Minimal PNG writer (RGB, no filter) for demo images. */
export function makePng(w: number, h: number, pixel: (x: number, y: number) => [number, number, number]): Buffer {
  const raw = Buffer.alloc((w * 3 + 1) * h);
  for (let y = 0; y < h; y++) {
    raw[y * (w * 3 + 1)] = 0;
    for (let x = 0; x < w; x++) {
      const [r, g, b] = pixel(x, y);
      const o = y * (w * 3 + 1) + 1 + x * 3;
      raw[o] = r;
      raw[o + 1] = g;
      raw[o + 2] = b;
    }
  }
  const chunk = (type: string, data: Buffer) => {
    const len = Buffer.alloc(4);
    len.writeUInt32BE(data.length);
    const td = Buffer.concat([Buffer.from(type), data]);
    const crc = Buffer.alloc(4);
    crc.writeUInt32BE(zlib.crc32(td) >>> 0);
    return Buffer.concat([len, td, crc]);
  };
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(w, 0);
  ihdr.writeUInt32BE(h, 4);
  ihdr[8] = 8;
  ihdr[9] = 2;
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr), chunk('IDAT', zlib.deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]);
}

/** Minimal single-page PDF with text lines. */
export function makePdf(lines: string[]): Buffer {
  const esc = (s: string) => s.replace(/[\\()]/g, (c) => `\\${c}`);
  const text = lines.map((l, i) => `BT /F1 ${i === 0 ? 16 : 11} Tf 56 ${770 - i * 22} Td (${esc(l)}) Tj ET`).join('\n');
  const objs = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 842] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>',
    `<< /Length ${Buffer.byteLength(text)} >>\nstream\n${text}\nendstream`,
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
  ];
  let out = '%PDF-1.4\n';
  const offsets: number[] = [];
  objs.forEach((o, i) => {
    offsets.push(Buffer.byteLength(out));
    out += `${i + 1} 0 obj\n${o}\nendobj\n`;
  });
  const xref = Buffer.byteLength(out);
  out += `xref\n0 ${objs.length + 1}\n0000000000 65535 f \n${offsets.map((o) => `${String(o).padStart(10, '0')} 00000 n \n`).join('')}`;
  out += `trailer\n<< /Size ${objs.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return Buffer.from(out);
}

function rackPng() {
  return makePng(480, 300, (x, y) => {
    const bg: [number, number, number] = [30, 33, 32];
    if (x < 140 || x > 340 || y < 20 || y > 280) return bg;
    if (x < 150 || x > 330) return [70, 76, 72];
    const u = Math.floor((y - 20) / 26);
    const inU = (y - 20) % 26;
    if (inU < 2) return [20, 22, 21];
    if (x > 160 && x < 170 && inU > 9 && inU < 15) return u === 4 ? [216, 168, 74] : [95, 191, 128];
    return u % 3 === 0 ? [60, 66, 63] : [52, 57, 55];
  });
}

const FILES: Record<string, string | (() => Buffer)> = {
  'Documents/network-plan.md': `# Network plan\n\n| VLAN | Subnet | Purpose |\n|---|---|---|\n| 10 | 10.0.0.0/24 | Servers |\n| 20 | 10.0.20.0/24 | IoT |\n| 30 | 10.0.30.0/24 | Guests |\n\nGateway 10.0.0.1. DNS 10.0.0.21 (pi-witness).\n`,
  'Documents/backup-policy.txt': 'Nightly: vault snapshots 02:00, retained 14 days.\nWeekly: offsite copy Sunday 04:00.\nMonthly: restore test of one share.\n',
  'Configs/docker-compose.yml': `services:\n  jellyfin:\n    image: jellyfin/jellyfin:10.10\n    ports: ["8096:8096"]\n    volumes:\n      - /srv/media:/media:ro\n    restart: unless-stopped\n`,
  'Configs/Caddyfile': 'jellyfin.lab.home {\n\treverse_proxy 10.0.0.10:8096\n}\n\ncloud.lab.home {\n\treverse_proxy 10.0.0.30:8080\n}\n',
  'Scripts/backup.sh': '#!/usr/bin/env bash\nset -euo pipefail\nrsync -a --delete /srv/appdata/ vault:/volume1/backup/appdata/\necho "backup done $(date -Is)"\n',
  'Scripts/healthcheck.ts': "const res = await fetch('http://localhost:8096/health');\nif (!res.ok) process.exit(1);\nconsole.log('ok', res.status);\n",
  'Media/topology.svg': '<svg xmlns="http://www.w3.org/2000/svg" width="360" height="200" viewBox="0 0 360 200"><rect width="360" height="200" fill="#1b1f1d"/><g fill="none" stroke="#8a908c" stroke-width="2"><rect x="150" y="20" width="60" height="30"/><rect x="30" y="140" width="60" height="30"/><rect x="150" y="140" width="60" height="30"/><rect x="270" y="140" width="60" height="30"/><path d="M180 50v90M180 95H60v45M180 95h120v45"/></g></svg>\n',
  'Media/rack-front.png': rackPng,
  'Manuals/ups-runbook.pdf': () =>
    makePdf(['UPS runbook', 'Model: 1500 VA line-interactive', '1. On battery: NUT notifies all hosts.', '2. At 40% battery: shut down atlas and edge-01.', '3. At 20% battery: shut down vault, then the switch.', '4. On mains restore: power vault first, wait 2 min.']),
  'Downloads/.keep': '',
};

export function writeSampleFiles(root: string) {
  for (const [rel, content] of Object.entries(FILES)) {
    const p = path.join(root, rel);
    if (fs.existsSync(p)) continue;
    fs.mkdirSync(path.dirname(p), { recursive: true });
    fs.writeFileSync(p, typeof content === 'function' ? content() : content);
  }
}
