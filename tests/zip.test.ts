import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { inflateRawSync } from 'node:zlib';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { collectZipEntries, crc32Update, streamZip } from '@/server/files/zip';

let base: string;
let root: string;
let outside: string;

beforeEach(() => {
  base = fs.mkdtempSync(path.join(os.tmpdir(), 'labpal-zip-'));
  root = path.join(base, 'root');
  outside = path.join(base, 'outside');
  fs.mkdirSync(path.join(root, 'docs/sub'), { recursive: true });
  fs.mkdirSync(outside, { recursive: true });
  fs.writeFileSync(path.join(root, 'docs/hello.txt'), 'Hello LabPal ZIP!');
  fs.writeFileSync(path.join(root, 'docs/sub/café.md'), 'UTF-8 content — ok\n'.repeat(100));
  fs.writeFileSync(path.join(outside, 'secret.txt'), 'TOP SECRET');
});

afterEach(() => fs.rmSync(base, { recursive: true, force: true }));

async function readStream(stream: ReadableStream<Uint8Array>): Promise<Buffer> {
  const reader = stream.getReader();
  const chunks: Buffer[] = [];
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    chunks.push(Buffer.from(value));
  }
  return Buffer.concat(chunks);
}

/** Minimal ZIP reader verifying local headers, data descriptors, central directory, and EOCD. */
function parseZip(buf: Buffer): Record<string, string> {
  // Locate EOCD
  const eocdOff = buf.lastIndexOf(Buffer.from([0x50, 0x4b, 0x05, 0x06]));
  expect(eocdOff).toBeGreaterThanOrEqual(0);
  const totalEntries = buf.readUInt16LE(eocdOff + 10);
  const cdOffset = buf.readUInt32LE(eocdOff + 16);

  const files: Record<string, string> = {};
  let pos = cdOffset;
  for (let i = 0; i < totalEntries; i++) {
    expect(buf.readUInt32LE(pos)).toBe(0x02014b50);
    const crc = buf.readUInt32LE(pos + 16);
    const compSize = buf.readUInt32LE(pos + 20);
    const uncompSize = buf.readUInt32LE(pos + 24);
    const nameLen = buf.readUInt16LE(pos + 28);
    const extraLen = buf.readUInt16LE(pos + 30);
    const commentLen = buf.readUInt16LE(pos + 32);
    const localOff = buf.readUInt32LE(pos + 42);
    const name = buf.subarray(pos + 46, pos + 46 + nameLen).toString('utf8');
    pos += 46 + nameLen + extraLen + commentLen;

    // Verify local file header + compressed payload + data descriptor
    expect(buf.readUInt32LE(localOff)).toBe(0x04034b50);
    const lNameLen = buf.readUInt16LE(localOff + 26);
    const lExtraLen = buf.readUInt16LE(localOff + 28);
    const dataStart = localOff + 30 + lNameLen + lExtraLen;
    const compData = buf.subarray(dataStart, dataStart + compSize);
    const ddOff = dataStart + compSize;
    expect(buf.readUInt32LE(ddOff)).toBe(0x08074b50);
    expect(buf.readUInt32LE(ddOff + 4)).toBe(crc);
    expect(buf.readUInt32LE(ddOff + 8)).toBe(compSize);
    expect(buf.readUInt32LE(ddOff + 12)).toBe(uncompSize);

    const inflated = inflateRawSync(compData);
    expect(inflated.length).toBe(uncompSize);
    expect(crc32Update(0, inflated)).toBe(crc);
    files[name] = inflated.toString('utf8');
  }
  return files;
}

describe('streaming ZIP archiver', () => {
  it('computes standard IEEE CRC-32', () => {
    expect(crc32Update(0, Buffer.from('123456789'))).toBe(0xcbf43926);
  });

  it('streams folders and UTF-8 files into a valid PKWARE ZIP archive', async () => {
    const entries = await collectZipEntries(root, ['docs']);
    expect(entries.map((e) => e.name).sort()).toEqual(['docs/hello.txt', 'docs/sub/café.md']);
    const zipBuf = await readStream(streamZip(root, entries));
    const parsed = parseZip(zipBuf);
    expect(parsed['docs/hello.txt']).toBe('Hello LabPal ZIP!');
    expect(parsed['docs/sub/café.md']).toBe('UTF-8 content — ok\n'.repeat(100));
  });

  it('refuses path traversal and skips/rejects symlinks escaping STORAGE_ROOT', async () => {
    await expect(collectZipEntries(root, ['../outside/secret.txt'])).rejects.toThrow(/escapes/i);
    fs.symlinkSync(path.join(outside, 'secret.txt'), path.join(root, 'escape-link.txt'));
    fs.symlinkSync(path.join(outside, 'secret.txt'), path.join(root, 'docs/nested-link.txt'));

    // Direct selection of escaping symlink is refused.
    await expect(collectZipEntries(root, ['escape-link.txt'])).rejects.toThrow(/escapes|symlink/i);

    // Folder traversal silently skips nested symlinks so outside secrets never enter the ZIP.
    const entries = await collectZipEntries(root, ['docs']);
    expect(entries.map((e) => e.name)).not.toContain('docs/nested-link.txt');
    expect(entries.map((e) => e.name).sort()).toEqual(['docs/hello.txt', 'docs/sub/café.md']);
  });
});
