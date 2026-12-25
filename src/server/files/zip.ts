import 'server-only';
import fs from 'node:fs/promises';
import fsSync from 'node:fs';
import path from 'node:path';
import { createDeflateRaw } from 'node:zlib';
import { openInside, resolveSafe, toRel } from './jail';
import { FileOpError } from './ops';

export const MAX_ZIP_ENTRIES = 5000;

export type ZipEntry = {
  /** POSIX path inside STORAGE_ROOT. */
  rel: string;
  /** POSIX path inside the ZIP archive. */
  name: string;
  size: number;
  mtimeMs: number;
};

// Standard IEEE 802.3 CRC-32 lookup table.
const CRC_TABLE = new Uint32Array(256);
(() => {
  for (let i = 0; i < 256; i++) {
    let c = i;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    CRC_TABLE[i] = c >>> 0;
  }
})();

export function crc32Update(crc: number, chunk: Uint8Array): number {
  let c = (crc ^ 0xffffffff) >>> 0;
  for (let i = 0; i < chunk.length; i++) {
    c = CRC_TABLE[(c ^ chunk[i]!) & 0xff]! ^ (c >>> 8);
  }
  return (c ^ 0xffffffff) >>> 0;
}

function dosDateTime(ms: number): { dosTime: number; dosDate: number } {
  const d = new Date(Number.isFinite(ms) ? ms : Date.now());
  const year = Math.max(1980, Math.min(2107, d.getUTCFullYear()));
  const month = d.getUTCMonth() + 1;
  const day = d.getUTCDate();
  const hours = d.getUTCHours();
  const mins = d.getUTCMinutes();
  const secs = Math.floor(d.getUTCSeconds() / 2);
  return {
    dosTime: ((hours & 0x1f) << 11) | ((mins & 0x3f) << 5) | (secs & 0x1f),
    dosDate: (((year - 1980) & 0x7f) << 9) | ((month & 0x0f) << 5) | (day & 0x1f),
  };
}

/** Ensures archive entry names are clean relative POSIX paths without traversal. */
function safeArchiveName(raw: string): string {
  const parts = raw.replace(/\\/g, '/').split('/').filter((p) => p !== '' && p !== '.' && p !== '..');
  return parts.join('/') || 'file';
}

/**
 * Collects regular files to stream into a ZIP archive.
 * Every requested path is validated with `resolveSafe` + `fs.realpathSync`.
 * Symlinks encountered during folder traversal are skipped so archives can never escape `STORAGE_ROOT`.
 */
export async function collectZipEntries(root: string, relPaths: string[], maxEntries = MAX_ZIP_ENTRIES): Promise<ZipEntry[]> {
  if (!relPaths.length) throw new FileOpError('No paths selected', 400);
  const realRoot = fsSync.realpathSync(root);
  const out: ZipEntry[] = [];
  const seen = new Set<string>();

  const addFile = (rel: string, archiveName: string, st: fsSync.Stats) => {
    if (out.length >= maxEntries) throw new FileOpError(`Selection exceeds ${maxEntries} files`, 413);
    const key = safeArchiveName(archiveName);
    if (seen.has(rel)) return;
    seen.add(rel);
    out.push({ rel, name: key, size: st.size, mtimeMs: st.mtimeMs });
  };

  for (const rawRel of relPaths) {
    const abs = resolveSafe(root, rawRel);
    const lstat = await fs.lstat(abs).catch(() => null);
    if (!lstat) throw new FileOpError(`Not found: ${rawRel}`, 404);
    if (lstat.isSymbolicLink()) {
      const target = fsSync.realpathSync(abs);
      if (target !== realRoot && !target.startsWith(realRoot + path.sep)) {
        throw new FileOpError('Refusing symlink outside storage root', 400);
      }
      throw new FileOpError('Symlinks cannot be archived', 400);
    }

    const cleanRel = toRel(root, abs);
    if (lstat.isFile()) {
      addFile(cleanRel, path.posix.basename(cleanRel), lstat);
      continue;
    }
    if (!lstat.isDirectory()) continue;

    const basePrefix = cleanRel ? path.posix.basename(cleanRel) : '';
    const stack: { dir: string; prefix: string }[] = [{ dir: abs, prefix: basePrefix }];
    while (stack.length) {
      const cur = stack.pop()!;
      const dirents = await fs.readdir(cur.dir, { withFileTypes: true }).catch(() => [] as fsSync.Dirent[]);
      dirents.sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }));
      for (const d of dirents) {
        if (d.isSymbolicLink()) continue; // never follow symlinks inside folders
        const childAbs = path.join(cur.dir, d.name);
        const childRel = toRel(root, childAbs);
        let safeChild: string;
        try {
          safeChild = resolveSafe(root, childRel);
        } catch {
          continue;
        }
        const entryName = cur.prefix ? `${cur.prefix}/${d.name}` : d.name;
        if (d.isDirectory()) {
          stack.push({ dir: safeChild, prefix: entryName });
        } else if (d.isFile()) {
          const st = await fs.lstat(safeChild).catch(() => null);
          if (st?.isFile()) addFile(childRel, entryName, st);
        }
      }
    }
  }

  if (out.length === 0) throw new FileOpError('No files found to archive', 404);
  return out;
}

type CentralEntry = {
  nameBuf: Buffer;
  crc: number;
  compSize: number;
  uncompSize: number;
  localOffset: number;
  dosTime: number;
  dosDate: number;
};

/**
 * Streams a PKWARE APPNOTE 6.3.3 ZIP archive directly into a Web `ReadableStream`.
 * Uses DEFLATE + streaming data descriptor (`0x08074b50`) + UTF-8 flag (`0x0800`).
 * Reads one file at a time through `openInside` (`O_NOFOLLOW` + inode check) with bounded memory.
 */
export function streamZip(root: string, entries: ZipEntry[]): ReadableStream<Uint8Array> {
  let cancelled = false;
  return new ReadableStream<Uint8Array>({
    async start(controller) {
      const emit = (chunk: Uint8Array) => {
        if (!cancelled) controller.enqueue(chunk);
      };
      const central: CentralEntry[] = [];
      let offset = 0;

      try {
        for (const entry of entries) {
          if (cancelled) return;
          const nameBuf = Buffer.from(entry.name, 'utf8');
          const { dosTime, dosDate } = dosDateTime(entry.mtimeMs);
          const localOffset = offset;

          // Local file header (30 bytes + filename).
          // General purpose bit flags: bit 3 (0x0008) data descriptor, bit 11 (0x0800) UTF-8.
          const lfh = Buffer.alloc(30);
          lfh.writeUInt32LE(0x04034b50, 0); // signature
          lfh.writeUInt16LE(20, 4); // version needed: 2.0
          lfh.writeUInt16LE(0x0808, 6); // flags: UTF-8 + data descriptor
          lfh.writeUInt16LE(8, 8); // compression method: DEFLATE
          lfh.writeUInt16LE(dosTime, 10);
          lfh.writeUInt16LE(dosDate, 12);
          lfh.writeUInt32LE(0, 14); // crc32 in descriptor
          lfh.writeUInt32LE(0, 18); // comp size in descriptor
          lfh.writeUInt32LE(0, 22); // uncomp size in descriptor
          lfh.writeUInt16LE(nameBuf.length, 26);
          lfh.writeUInt16LE(0, 28); // extra len
          emit(lfh);
          emit(nameBuf);
          offset += lfh.length + nameBuf.length;

          // Stream file through DeflateRaw one 64 KiB chunk at a time.
          const { handle } = await openInside(root, entry.rel);
          let crc = 0;
          let uncompSize = 0;
          let compSize = 0;
          try {
            const deflater = createDeflateRaw({ level: 6 });
            await new Promise<void>((resolve, reject) => {
              deflater.on('data', (chunk: Buffer) => {
                compSize += chunk.length;
                offset += chunk.length;
                emit(chunk);
              });
              deflater.on('end', () => resolve());
              deflater.on('error', reject);

              const readStream = handle.createReadStream({ highWaterMark: 64 * 1024, autoClose: false });
              readStream.on('data', (chunk: string | Buffer) => {
                if (cancelled) {
                  readStream.destroy();
                  deflater.destroy();
                  resolve();
                  return;
                }
                const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
                crc = crc32Update(crc, buf);
                uncompSize += buf.length;
                if (!deflater.write(buf)) {
                  readStream.pause();
                  deflater.once('drain', () => readStream.resume());
                }
              });
              readStream.on('end', () => deflater.end());
              readStream.on('error', (err) => deflater.destroy(err));
            });
          } finally {
            await handle.close().catch(() => undefined);
          }

          if (cancelled) return;

          // Streaming data descriptor (16 bytes).
          const dd = Buffer.alloc(16);
          dd.writeUInt32LE(0x08074b50, 0);
          dd.writeUInt32LE(crc >>> 0, 4);
          dd.writeUInt32LE(compSize >>> 0, 8);
          dd.writeUInt32LE(uncompSize >>> 0, 12);
          emit(dd);
          offset += dd.length;

          central.push({ nameBuf, crc: crc >>> 0, compSize: compSize >>> 0, uncompSize: uncompSize >>> 0, localOffset, dosTime, dosDate });
        }

        const cdStart = offset;
        for (const c of central) {
          const cdh = Buffer.alloc(46);
          cdh.writeUInt32LE(0x02014b50, 0);
          cdh.writeUInt16LE(20, 4); // version made by
          cdh.writeUInt16LE(20, 6); // version needed
          cdh.writeUInt16LE(0x0808, 8); // flags: UTF-8 + data descriptor
          cdh.writeUInt16LE(8, 10); // method: DEFLATE
          cdh.writeUInt16LE(c.dosTime, 12);
          cdh.writeUInt16LE(c.dosDate, 14);
          cdh.writeUInt32LE(c.crc, 16);
          cdh.writeUInt32LE(c.compSize, 20);
          cdh.writeUInt32LE(c.uncompSize, 24);
          cdh.writeUInt16LE(c.nameBuf.length, 28);
          cdh.writeUInt16LE(0, 30); // extra len
          cdh.writeUInt16LE(0, 32); // comment len
          cdh.writeUInt16LE(0, 34); // disk start
          cdh.writeUInt16LE(0, 36); // internal attrs
          cdh.writeUInt32LE(0, 38); // external attrs
          cdh.writeUInt32LE(c.localOffset >>> 0, 42);
          emit(cdh);
          emit(c.nameBuf);
          offset += cdh.length + c.nameBuf.length;
        }
        const cdSize = offset - cdStart;

        // End of Central Directory (22 bytes).
        const eocd = Buffer.alloc(22);
        eocd.writeUInt32LE(0x06054b50, 0);
        eocd.writeUInt16LE(0, 4);
        eocd.writeUInt16LE(0, 6);
        eocd.writeUInt16LE(central.length, 8);
        eocd.writeUInt16LE(central.length, 10);
        eocd.writeUInt32LE(cdSize >>> 0, 12);
        eocd.writeUInt32LE(cdStart >>> 0, 16);
        eocd.writeUInt16LE(0, 20);
        emit(eocd);

        if (!cancelled) controller.close();
      } catch (err) {
        if (!cancelled) controller.error(err);
      }
    },
    cancel() {
      cancelled = true;
    },
  });
}
