import { describe, expect, it } from 'vitest';
import { encodeQr, qrSvgPath, type QrMatrix } from '@/lib/qr';

// Independent GF(256) decoder & RS syndrome verifier to prove the QR matrix is spec-valid.
const GF_EXP = new Uint8Array(512);
const GF_LOG = new Uint8Array(256);
(() => {
  let x = 1;
  for (let i = 0; i < 255; i++) {
    GF_EXP[i] = x;
    GF_LOG[x] = i;
    x <<= 1;
    if (x & 0x100) x ^= 0x11d;
  }
  for (let i = 255; i < 512; i++) GF_EXP[i] = GF_EXP[i - 255]!;
})();
const gfMul = (a: number, b: number) => (a === 0 || b === 0 ? 0 : GF_EXP[GF_LOG[a]! + GF_LOG[b]!]!);

const EC_M_TABLE = [
  { data: 16, ec: 10, g1b: 1, g1d: 16, g2b: 0, g2d: 0 },
  { data: 28, ec: 16, g1b: 1, g1d: 28, g2b: 0, g2d: 0 },
  { data: 44, ec: 26, g1b: 1, g1d: 44, g2b: 0, g2d: 0 },
  { data: 64, ec: 18, g1b: 2, g1d: 32, g2b: 0, g2d: 0 },
  { data: 86, ec: 24, g1b: 2, g1d: 43, g2b: 0, g2d: 0 },
  { data: 108, ec: 16, g1b: 4, g1d: 27, g2b: 0, g2d: 0 },
  { data: 124, ec: 18, g1b: 4, g1d: 31, g2b: 0, g2d: 0 },
  { data: 154, ec: 22, g1b: 2, g1d: 38, g2b: 2, g2d: 39 },
  { data: 182, ec: 22, g1b: 3, g1d: 36, g2b: 2, g2d: 37 },
  { data: 216, ec: 26, g1b: 4, g1d: 43, g2b: 1, g2d: 44 },
];

const ALIGN_CENTERS = [[], [6, 18], [6, 22], [6, 26], [6, 30], [6, 34], [6, 22, 38], [6, 24, 42], [6, 26, 46], [6, 28, 50]];

function unmask(mask: number, r: number, c: number): boolean {
  switch (mask) {
    case 0: return (r + c) % 2 === 0;
    case 1: return r % 2 === 0;
    case 2: return c % 3 === 0;
    case 3: return (r + c) % 3 === 0;
    case 4: return (Math.floor(r / 2) + Math.floor(c / 3)) % 2 === 0;
    case 5: return ((r * c) % 2) + ((r * c) % 3) === 0;
    case 6: return (((r * c) % 2) + ((r * c) % 3)) % 2 === 0;
    default: return (((r + c) % 2) + ((r * c) % 3)) % 2 === 0;
  }
}

function functionMask(version: number, size: number): Uint8Array {
  const fn = new Uint8Array(size * size);
  const mark = (r: number, c: number) => {
    if (r >= 0 && c >= 0 && r < size && c < size) fn[r * size + c] = 1;
  };
  for (const [or, oc] of [[0, 0], [0, size - 7], [size - 7, 0]]) {
    for (let dr = -1; dr <= 7; dr++) for (let dc = -1; dc <= 7; dc++) mark(or! + dr, oc! + dc);
  }
  for (let i = 8; i < size - 8; i++) {
    mark(6, i);
    mark(i, 6);
  }
  const centers = ALIGN_CENTERS[version - 1]!;
  for (const cr of centers) {
    for (const cc of centers) {
      if (fn[cr * size + cc]) continue;
      for (let dr = -2; dr <= 2; dr++) for (let dc = -2; dc <= 2; dc++) mark(cr + dr, cc + dc);
    }
  }
  for (let i = 0; i <= 8; i++) {
    mark(8, i);
    mark(i, 8);
  }
  for (let i = 0; i < 8; i++) {
    mark(8, size - 1 - i);
    mark(size - 1 - i, 8);
  }
  if (version >= 7) {
    for (let i = 0; i < 18; i++) {
      const a = size - 11 + (i % 3);
      const b = Math.floor(i / 3);
      mark(a, b);
      mark(b, a);
    }
  }
  return fn;
}

function readFormatCopies(qr: QrMatrix): [number, number] {
  let c1 = 0;
  for (let i = 0; i <= 5; i++) c1 |= (qr.get(8, i) ? 1 : 0) << i;
  c1 |= (qr.get(8, 7) ? 1 : 0) << 6;
  c1 |= (qr.get(8, 8) ? 1 : 0) << 7;
  c1 |= (qr.get(7, 8) ? 1 : 0) << 8;
  for (let i = 9; i < 15; i++) c1 |= (qr.get(14 - i, 8) ? 1 : 0) << i;

  let c2 = 0;
  for (let i = 0; i <= 6; i++) c2 |= (qr.get(qr.size - 1 - i, 8) ? 1 : 0) << i;
  for (let i = 7; i < 15; i++) c2 |= (qr.get(8, qr.size - 15 + i) ? 1 : 0) << i;
  return [c1, c2];
}

function syndromesZero(block: number[], ecLen: number): boolean {
  for (let i = 0; i < ecLen; i++) {
    const root = GF_EXP[i]!;
    let acc = 0;
    for (const coef of block) acc = gfMul(acc, root) ^ coef;
    if (acc !== 0) return false;
  }
  return true;
}

function decodeQr(qr: QrMatrix): string {
  const [f1, f2] = readFormatCopies(qr);
  expect(f1).toBe(f2);
  const rawFormat = f1 ^ 0x5412;
  const ecBits = (rawFormat >>> 13) & 0b11;
  const mask = (rawFormat >>> 10) & 0b111;
  expect(ecBits).toBe(0b00); // Level M

  const fn = functionMask(qr.version, qr.size);
  const bits: number[] = [];
  let upward = true;
  for (let rightCol = qr.size - 1; rightCol >= 1; rightCol -= 2) {
    if (rightCol === 6) rightCol = 5;
    for (let step = 0; step < qr.size; step++) {
      const r = upward ? qr.size - 1 - step : step;
      for (let j = 0; j < 2; j++) {
        const c = rightCol - j;
        if (fn[r * qr.size + c]) continue;
        const v = qr.get(r, c) ? 1 : 0;
        bits.push(unmask(mask, r, c) ? v ^ 1 : v);
      }
    }
    upward = !upward;
  }

  const spec = EC_M_TABLE[qr.version - 1]!;
  const totalBlocks = spec.g1b + spec.g2b;
  const totalCodewords = spec.data + totalBlocks * spec.ec;
  const codewords: number[] = [];
  for (let i = 0; i < totalCodewords; i++) {
    let val = 0;
    for (let b = 0; b < 8; b++) val = (val << 1) | bits[i * 8 + b]!;
    codewords.push(val);
  }

  // De-interleave data + EC blocks and assert every RS syndrome is zero.
  const dataLens = [...Array<number>(spec.g1b).fill(spec.g1d), ...Array<number>(spec.g2b).fill(spec.g2d)];
  const dataBlocks: number[][] = dataLens.map(() => []);
  const ecBlocks: number[][] = dataLens.map(() => []);
  let idx = 0;
  const maxData = Math.max(spec.g1d, spec.g2d);
  for (let i = 0; i < maxData; i++) {
    for (let b = 0; b < totalBlocks; b++) {
      if (i < dataLens[b]!) dataBlocks[b]!.push(codewords[idx++]!);
    }
  }
  for (let i = 0; i < spec.ec; i++) {
    for (let b = 0; b < totalBlocks; b++) ecBlocks[b]!.push(codewords[idx++]!);
  }
  for (let b = 0; b < totalBlocks; b++) {
    expect(syndromesZero([...dataBlocks[b]!, ...ecBlocks[b]!], spec.ec), `RS syndrome block ${b} v${qr.version}`).toBe(true);
  }

  // Reconstruct bitstream from data blocks and decode Byte mode.
  const stream = dataBlocks.flat();
  const dataBits: number[] = [];
  for (const byte of stream) for (let i = 7; i >= 0; i--) dataBits.push((byte >>> i) & 1);
  let pos = 0;
  const readBits = (n: number) => {
    let v = 0;
    for (let i = 0; i < n; i++) v = (v << 1) | dataBits[pos++]!;
    return v;
  };
  expect(readBits(4)).toBe(0b0100); // Byte mode
  const len = readBits(qr.version <= 9 ? 8 : 16);
  const out = new Uint8Array(len);
  for (let i = 0; i < len; i++) out[i] = readBits(8);
  return new TextDecoder().decode(out);
}

describe('pure-TS QR encoder', () => {
  it('encodes finder patterns, timing patterns, dark module, and SVG quiet zone', () => {
    const qr = encodeQr('http://192.168.1.42:3000/join/A7K9M2');
    expect(qr.version).toBe(3);
    expect(qr.size).toBe(29);
    // Dark module always set
    expect(qr.get(qr.size - 8, 8)).toBe(true);
    // Top-left finder corners and center
    expect(qr.get(0, 0)).toBe(true);
    expect(qr.get(1, 1)).toBe(false);
    expect(qr.get(3, 3)).toBe(true);
    expect(qr.get(7, 7)).toBe(false);
    // Timing pattern alternating along row 6
    expect(qr.get(6, 8)).toBe(true);
    expect(qr.get(6, 9)).toBe(false);
    expect(qr.get(6, 10)).toBe(true);

    const svg = qrSvgPath(qr, 4);
    expect(svg.viewBoxSize).toBe(qr.size + 8);
    expect(svg.path.startsWith('M')).toBe(true);
  });

  it('round-trips URLs and UTF-8 strings across Versions 1, 2, 3, 4, 5, 7, 8, and 10 with zero RS syndromes', () => {
    const cases: { text: string; version: number }[] = [
      { text: 'LABPAL:A7K9M2', version: 1 },
      { text: 'http://10.0.0.1/join/A7K', version: 2 },
      { text: 'http://192.168.1.42:3000/join/A7K9M2', version: 3 },
      { text: 'https://labpal.home.example.ts.net/join/A7K9M2?src=qr', version: 4 },
      { text: 'https://labpal.very-long-homelab-tailnet.example.ts.net:8443/join/A7K9M2', version: 5 },
      { text: `https://labpal.example/join/A7K9M2?pad=${'x'.repeat(70)}`, version: 7 },
      { text: `https://labpal.example/join/A7K9M2?pad=${'y'.repeat(95)}`, version: 8 },
      { text: `https://labpal.example/join/A7K9M2?pad=${'z'.repeat(160)}`, version: 10 },
      { text: 'http://lab.local/join/A7K9M2?n=café', version: 3 },
    ];
    for (const c of cases) {
      const qr = encodeQr(c.text);
      expect(qr.version, c.text).toBe(c.version);
      expect(decodeQr(qr), c.text).toBe(c.text);
    }
  });

  it('throws on input exceeding Version 10 Level M capacity (213 bytes)', () => {
    expect(() => encodeQr('a'.repeat(214))).toThrow(/too long/i);
  });
});
