/**
 * Pure TypeScript QR Code encoder (ISO/IEC 18004, Byte mode, Error Correction Level M).
 * Supports Versions 1 through 10 (up to 213 UTF-8 bytes) with zero dependencies.
 */

export type QrMatrix = {
  version: number;
  size: number;
  modules: Uint8Array;
  get: (r: number, c: number) => boolean;
};

type BlockSpec = {
  /** Total data codewords for this version at EC level M. */
  dataCodewords: number;
  /** Error correction codewords per block. */
  ecPerBlock: number;
  /** Group 1 block count. */
  g1Blocks: number;
  /** Group 1 data codewords per block. */
  g1Data: number;
  /** Group 2 block count. */
  g2Blocks: number;
  /** Group 2 data codewords per block. */
  g2Data: number;
};

/**
 * ISO/IEC 18004 Table 9 — Error correction characteristics for Versions 1–10 at Level M.
 */
const EC_M_SPECS: readonly BlockSpec[] = [
  // v1: 1 block of (16 data, 10 ec)
  { dataCodewords: 16, ecPerBlock: 10, g1Blocks: 1, g1Data: 16, g2Blocks: 0, g2Data: 0 },
  // v2: 1 block of (28 data, 16 ec)
  { dataCodewords: 28, ecPerBlock: 16, g1Blocks: 1, g1Data: 28, g2Blocks: 0, g2Data: 0 },
  // v3: 1 block of (44 data, 26 ec)
  { dataCodewords: 44, ecPerBlock: 26, g1Blocks: 1, g1Data: 44, g2Blocks: 0, g2Data: 0 },
  // v4: 2 blocks of (32 data, 18 ec)
  { dataCodewords: 64, ecPerBlock: 18, g1Blocks: 2, g1Data: 32, g2Blocks: 0, g2Data: 0 },
  // v5: 2 blocks of (43 data, 24 ec)
  { dataCodewords: 86, ecPerBlock: 24, g1Blocks: 2, g1Data: 43, g2Blocks: 0, g2Data: 0 },
  // v6: 4 blocks of (27 data, 16 ec)
  { dataCodewords: 108, ecPerBlock: 16, g1Blocks: 4, g1Data: 27, g2Blocks: 0, g2Data: 0 },
  // v7: 4 blocks of (31 data, 18 ec)
  { dataCodewords: 124, ecPerBlock: 18, g1Blocks: 4, g1Data: 31, g2Blocks: 0, g2Data: 0 },
  // v8: 2 blocks of (38 data, 22 ec) + 2 blocks of (39 data, 22 ec)
  { dataCodewords: 154, ecPerBlock: 22, g1Blocks: 2, g1Data: 38, g2Blocks: 2, g2Data: 39 },
  // v9: 3 blocks of (36 data, 22 ec) + 2 blocks of (37 data, 22 ec)
  { dataCodewords: 182, ecPerBlock: 22, g1Blocks: 3, g1Data: 36, g2Blocks: 2, g2Data: 37 },
  // v10: 4 blocks of (43 data, 26 ec) + 1 block of (44 data, 26 ec)
  { dataCodewords: 216, ecPerBlock: 26, g1Blocks: 4, g1Data: 43, g2Blocks: 1, g2Data: 44 },
];

/** ISO/IEC 18004 Table E.1 — Alignment pattern center coordinates for Versions 1–10. */
const ALIGNMENT_CENTERS: readonly (readonly number[])[] = [
  [], // v1
  [6, 18], // v2
  [6, 22], // v3
  [6, 26], // v4
  [6, 30], // v5
  [6, 34], // v6
  [6, 22, 38], // v7
  [6, 24, 42], // v8
  [6, 26, 46], // v9
  [6, 28, 50], // v10
];

// GF(256) with primitive polynomial x^8 + x^4 + x^3 + x^2 + 1 (0x11d).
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
  for (let i = 255; i < 512; i++) {
    GF_EXP[i] = GF_EXP[i - 255]!;
  }
})();

function gfMul(a: number, b: number): number {
  if (a === 0 || b === 0) return 0;
  return GF_EXP[GF_LOG[a]! + GF_LOG[b]!]!;
}

/** Generator polynomial for Reed-Solomon degree `ecLen` over GF(256). */
function rsGenerator(ecLen: number): Uint8Array {
  let poly = new Uint8Array([1]);
  for (let i = 0; i < ecLen; i++) {
    const next = new Uint8Array(poly.length + 1);
    const root = GF_EXP[i]!;
    for (let j = 0; j < poly.length; j++) {
      next[j] = (next[j] ?? 0) ^ poly[j]!;
      next[j + 1] = (next[j + 1] ?? 0) ^ gfMul(poly[j]!, root);
    }
    poly = next;
  }
  return poly;
}

/** Computes `ecLen` Reed-Solomon error correction bytes for `data`. */
function rsRemainder(data: Uint8Array, ecLen: number): Uint8Array {
  const gen = rsGenerator(ecLen);
  const rem = new Uint8Array(ecLen);
  for (let i = 0; i < data.length; i++) {
    const factor = data[i]! ^ rem[0]!;
    rem.copyWithin(0, 1);
    rem[ecLen - 1] = 0;
    if (factor !== 0) {
      for (let j = 0; j < ecLen; j++) {
        rem[j] = (rem[j] ?? 0) ^ gfMul(gen[j + 1]!, factor);
      }
    }
  }
  return rem;
}

function chooseVersion(byteLen: number): number {
  for (let v = 1; v <= 10; v++) {
    const countBits = v <= 9 ? 8 : 16;
    const capacityBits = EC_M_SPECS[v - 1]!.dataCodewords * 8;
    const neededBits = 4 + countBits + byteLen * 8;
    if (neededBits <= capacityBits) return v;
  }
  throw new Error(`QR input too long (${byteLen} bytes; max 213 bytes for Version 10 Level M)`);
}

function pushBits(bits: number[], value: number, count: number) {
  for (let i = count - 1; i >= 0; i--) {
    bits.push((value >>> i) & 1);
  }
}

function buildDataCodewords(bytes: Uint8Array, version: number): Uint8Array {
  const spec = EC_M_SPECS[version - 1]!;
  const maxBits = spec.dataCodewords * 8;
  const bits: number[] = [];
  // Byte mode indicator: 0100
  pushBits(bits, 0b0100, 4);
  // Character count indicator: 8 bits for v1–9, 16 bits for v10.
  pushBits(bits, bytes.length, version <= 9 ? 8 : 16);
  for (const b of bytes) pushBits(bits, b, 8);
  // Terminator (up to 4 zero bits).
  const terminator = Math.min(4, maxBits - bits.length);
  pushBits(bits, 0, terminator);
  // Byte alignment.
  while (bits.length % 8 !== 0) bits.push(0);
  const out = new Uint8Array(spec.dataCodewords);
  const dataLen = bits.length / 8;
  for (let i = 0; i < dataLen; i++) {
    let val = 0;
    for (let b = 0; b < 8; b++) val = (val << 1) | bits[i * 8 + b]!;
    out[i] = val;
  }
  // Alternate pad codewords 0xEC, 0x11.
  for (let i = dataLen; i < spec.dataCodewords; i++) {
    out[i] = (i - dataLen) % 2 === 0 ? 0xec : 0x11;
  }
  return out;
}

function interleaveBlocks(data: Uint8Array, version: number): Uint8Array {
  const spec = EC_M_SPECS[version - 1]!;
  const dataBlocks: Uint8Array[] = [];
  const ecBlocks: Uint8Array[] = [];
  let offset = 0;
  for (let i = 0; i < spec.g1Blocks; i++) {
    const blk = data.subarray(offset, offset + spec.g1Data);
    offset += spec.g1Data;
    dataBlocks.push(blk);
    ecBlocks.push(rsRemainder(blk, spec.ecPerBlock));
  }
  for (let i = 0; i < spec.g2Blocks; i++) {
    const blk = data.subarray(offset, offset + spec.g2Data);
    offset += spec.g2Data;
    dataBlocks.push(blk);
    ecBlocks.push(rsRemainder(blk, spec.ecPerBlock));
  }
  const totalBlocks = dataBlocks.length;
  const maxData = Math.max(spec.g1Data, spec.g2Data);
  const out: number[] = [];
  for (let i = 0; i < maxData; i++) {
    for (let b = 0; b < totalBlocks; b++) {
      if (i < dataBlocks[b]!.length) out.push(dataBlocks[b]![i]!);
    }
  }
  for (let i = 0; i < spec.ecPerBlock; i++) {
    for (let b = 0; b < totalBlocks; b++) {
      out.push(ecBlocks[b]![i]!);
    }
  }
  return Uint8Array.from(out);
}

function bchFormatBits(ecLevelBits: number, mask: number): number {
  const data = (ecLevelBits << 3) | mask;
  let rem = data << 10;
  for (let i = 14; i >= 10; i--) {
    if ((rem >>> i) & 1) rem ^= 0x537 << (i - 10);
  }
  return ((data << 10) | rem) ^ 0x5412;
}

function bchVersionBits(version: number): number {
  let rem = version << 12;
  for (let i = 17; i >= 12; i--) {
    if ((rem >>> i) & 1) rem ^= 0x1f25 << (i - 12);
  }
  return (version << 12) | rem;
}

function maskBit(mask: number, r: number, c: number): boolean {
  switch (mask) {
    case 0:
      return (r + c) % 2 === 0;
    case 1:
      return r % 2 === 0;
    case 2:
      return c % 3 === 0;
    case 3:
      return (r + c) % 3 === 0;
    case 4:
      return (Math.floor(r / 2) + Math.floor(c / 3)) % 2 === 0;
    case 5:
      return ((r * c) % 2) + ((r * c) % 3) === 0;
    case 6:
      return (((r * c) % 2) + ((r * c) % 3)) % 2 === 0;
    default:
      return (((r + c) % 2) + ((r * c) % 3)) % 2 === 0;
  }
}

function createBaseMatrix(version: number): { size: number; modules: Uint8Array; isFunction: Uint8Array } {
  const size = 17 + version * 4;
  const modules = new Uint8Array(size * size);
  const isFunction = new Uint8Array(size * size);

  const setFn = (r: number, c: number, dark: boolean) => {
    if (r < 0 || c < 0 || r >= size || c >= size) return;
    modules[r * size + c] = dark ? 1 : 0;
    isFunction[r * size + c] = 1;
  };

  // Three finder patterns with 1-module white separators.
  const finderOrigins: [number, number][] = [
    [0, 0],
    [0, size - 7],
    [size - 7, 0],
  ];
  for (const [or, oc] of finderOrigins) {
    for (let dr = -1; dr <= 7; dr++) {
      for (let dc = -1; dc <= 7; dc++) {
        const inside = dr >= 0 && dr <= 6 && dc >= 0 && dc <= 6;
        const border = dr === 0 || dr === 6 || dc === 0 || dc === 6;
        const center = dr >= 2 && dr <= 4 && dc >= 2 && dc <= 4;
        setFn(or + dr, oc + dc, inside && (border || center));
      }
    }
  }

  // Timing patterns (row 6 and col 6).
  for (let i = 8; i < size - 8; i++) {
    const dark = i % 2 === 0;
    setFn(6, i, dark);
    setFn(i, 6, dark);
  }

  // Alignment patterns (skip corners overlapping finder patterns).
  const centers = ALIGNMENT_CENTERS[version - 1]!;
  for (let i = 0; i < centers.length; i++) {
    for (let j = 0; j < centers.length; j++) {
      const cr = centers[i]!;
      const cc = centers[j]!;
      if (isFunction[cr * size + cc]) continue;
      for (let dr = -2; dr <= 2; dr++) {
        for (let dc = -2; dc <= 2; dc++) {
          const dist = Math.max(Math.abs(dr), Math.abs(dc));
          setFn(cr + dr, cc + dc, dist === 2 || dist === 0);
        }
      }
    }
  }

  // Reserve format info strips.
  for (let i = 0; i <= 8; i++) {
    if (!isFunction[8 * size + i]) setFn(8, i, false);
    if (!isFunction[i * size + 8]) setFn(i, 8, false);
  }
  for (let i = 0; i < 8; i++) {
    setFn(8, size - 1 - i, false);
    setFn(size - 1 - i, 8, false);
  }

  // Always-dark module.
  setFn(size - 8, 8, true);

  // Version info blocks (v7–v10).
  if (version >= 7) {
    const vBits = bchVersionBits(version);
    for (let i = 0; i < 18; i++) {
      const dark = ((vBits >>> i) & 1) === 1;
      const a = size - 11 + (i % 3);
      const b = Math.floor(i / 3);
      setFn(a, b, dark);
      setFn(b, a, dark);
    }
  }

  return { size, modules, isFunction };
}

function writeFormatInfo(modules: Uint8Array, size: number, mask: number) {
  // EC Level M indicator bits = 00
  const bits = bchFormatBits(0b00, mask);
  // Copy 1: around top-left finder
  for (let i = 0; i <= 5; i++) modules[8 * size + i] = (bits >>> i) & 1;
  modules[8 * size + 7] = (bits >>> 6) & 1;
  modules[8 * size + 8] = (bits >>> 7) & 1;
  modules[7 * size + 8] = (bits >>> 8) & 1;
  for (let i = 9; i < 15; i++) modules[(14 - i) * size + 8] = (bits >>> i) & 1;

  // Copy 2: bottom-left column and top-right row
  for (let i = 0; i <= 6; i++) modules[(size - 1 - i) * size + 8] = (bits >>> i) & 1;
  for (let i = 7; i < 15; i++) modules[8 * size + (size - 15 + i)] = (bits >>> i) & 1;
}

function placeDataModules(modules: Uint8Array, isFunction: Uint8Array, size: number, codewords: Uint8Array) {
  const totalBits = codewords.length * 8;
  let bitIdx = 0;
  let upward = true;
  for (let rightCol = size - 1; rightCol >= 1; rightCol -= 2) {
    if (rightCol === 6) rightCol = 5;
    for (let step = 0; step < size; step++) {
      const r = upward ? size - 1 - step : step;
      for (let j = 0; j < 2; j++) {
        const c = rightCol - j;
        const idx = r * size + c;
        if (isFunction[idx]) continue;
        let dark = 0;
        if (bitIdx < totalBits) {
          dark = (codewords[bitIdx >>> 3]! >>> (7 - (bitIdx & 7))) & 1;
          bitIdx++;
        }
        modules[idx] = dark;
      }
    }
    upward = !upward;
  }
}

function penaltyRun(line: Uint8Array): number {
  let score = 0;
  let runColor = line[0]!;
  let runLen = 1;
  for (let i = 1; i < line.length; i++) {
    const v = line[i]!;
    if (v === runColor) {
      runLen++;
    } else {
      if (runLen >= 5) score += 3 + (runLen - 5);
      runColor = v;
      runLen = 1;
    }
  }
  if (runLen >= 5) score += 3 + (runLen - 5);
  return score;
}

function penaltyFinderPattern(line: Uint8Array): number {
  // Matches 1:1:3:1:1 with 4 light modules on either side.
  let score = 0;
  const n = line.length;
  for (let i = 0; i <= n - 11; i++) {
    const a =
      line[i] === 1 &&
      line[i + 1] === 0 &&
      line[i + 2] === 1 &&
      line[i + 3] === 1 &&
      line[i + 4] === 1 &&
      line[i + 5] === 0 &&
      line[i + 6] === 1 &&
      line[i + 7] === 0 &&
      line[i + 8] === 0 &&
      line[i + 9] === 0 &&
      line[i + 10] === 0;
    const b =
      line[i] === 0 &&
      line[i + 1] === 0 &&
      line[i + 2] === 0 &&
      line[i + 3] === 0 &&
      line[i + 4] === 1 &&
      line[i + 5] === 0 &&
      line[i + 6] === 1 &&
      line[i + 7] === 1 &&
      line[i + 8] === 1 &&
      line[i + 9] === 0 &&
      line[i + 10] === 1;
    if (a || b) score += 40;
  }
  return score;
}

function computePenalty(modules: Uint8Array, size: number): number {
  let score = 0;
  const colBuf = new Uint8Array(size);
  let darkCount = 0;

  for (let r = 0; r < size; r++) {
    const row = modules.subarray(r * size, (r + 1) * size);
    score += penaltyRun(row);
    score += penaltyFinderPattern(row);
    for (let c = 0; c < size; c++) {
      if (row[c]) darkCount++;
    }
  }

  for (let c = 0; c < size; c++) {
    for (let r = 0; r < size; r++) colBuf[r] = modules[r * size + c]!;
    score += penaltyRun(colBuf);
    score += penaltyFinderPattern(colBuf);
  }

  // Rule N2: 2x2 blocks of identical color.
  for (let r = 0; r < size - 1; r++) {
    for (let c = 0; c < size - 1; c++) {
      const v = modules[r * size + c]!;
      if (v === modules[r * size + c + 1] && v === modules[(r + 1) * size + c] && v === modules[(r + 1) * size + c + 1]) {
        score += 3;
      }
    }
  }

  // Rule N4: dark module balance around 50%.
  const total = size * size;
  const pct = (darkCount * 100) / total;
  const steps = Math.floor(Math.abs(pct - 50) / 5);
  score += steps * 10;

  return score;
}

/** Encodes a UTF-8 string as a QR Code matrix (Versions 1–10, Error Correction Level M). */
export function encodeQr(text: string): QrMatrix {
  const bytes = new TextEncoder().encode(text);
  const version = chooseVersion(bytes.length);
  const data = buildDataCodewords(bytes, version);
  const codewords = interleaveBlocks(data, version);

  const base = createBaseMatrix(version);
  placeDataModules(base.modules, base.isFunction, base.size, codewords);

  let bestModules: Uint8Array | null = null;
  let bestScore = Infinity;

  for (let mask = 0; mask < 8; mask++) {
    const candidate = new Uint8Array(base.modules);
    for (let r = 0; r < base.size; r++) {
      for (let c = 0; c < base.size; c++) {
        const idx = r * base.size + c;
        if (!base.isFunction[idx] && maskBit(mask, r, c)) {
          candidate[idx] = (candidate[idx] ?? 0) ^ 1;
        }
      }
    }
    writeFormatInfo(candidate, base.size, mask);
    const score = computePenalty(candidate, base.size);
    if (score < bestScore) {
      bestScore = score;
      bestModules = candidate;
    }
  }

  const modules = bestModules!;
  const size = base.size;
  return {
    version,
    size,
    modules,
    get: (r: number, c: number) => r >= 0 && c >= 0 && r < size && c < size && modules[r * size + c] === 1,
  };
}

/** Converts a QR matrix into a single crisp SVG path with a quiet zone (default 4 modules). */
export function qrSvgPath(qr: QrMatrix, margin = 4): { viewBoxSize: number; path: string } {
  const viewBoxSize = qr.size + margin * 2;
  const parts: string[] = [];
  for (let r = 0; r < qr.size; r++) {
    let c = 0;
    while (c < qr.size) {
      if (!qr.get(r, c)) {
        c++;
        continue;
      }
      const start = c;
      while (c < qr.size && qr.get(r, c)) c++;
      const len = c - start;
      parts.push(`M${start + margin},${r + margin}h${len}v1h-${len}z`);
    }
  }
  return { viewBoxSize, path: parts.join('') };
}
