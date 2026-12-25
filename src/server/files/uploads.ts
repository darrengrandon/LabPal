import 'server-only';
import fs from 'node:fs/promises';
import fsSync from 'node:fs';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { cleanName, resolveSafe, toRel } from './jail';
import { FileOpError } from './ops';
import { shared } from '../global';

export const CHUNK_SIZE = 4 * 1024 * 1024;
export const MAX_UPLOAD = 50 * 1024 * 1024 * 1024; // 50 GiB

type Meta = { id: string; rootId?: string; dirRel: string; name: string; size: number; createdAt: number };

export type UploadRootResolver = (rootId: string) => {
  absRoot: string;
  writable: boolean;
  mounted: boolean;
  reason: string | null;
};

/**
 * One operation at a time per upload id, across requests (each request builds its own
 * `Uploads`): a chunk retried while the first copy is still being written would otherwise be
 * appended twice, since both see the same received size.
 */
const queues = shared('uploadQueues', () => new Map<string, Promise<unknown>>());
function serial<T>(id: string, op: () => Promise<T>): Promise<T> {
  const prev = queues.get(id) ?? Promise.resolve();
  const run = prev.then(op, op);
  const tail = run.catch(() => undefined);
  queues.set(id, tail);
  void tail.then(() => {
    if (queues.get(id) === tail) queues.delete(id);
  });
  return run;
}

/**
 * Chunked upload: init → sequential PUT chunks at explicit offsets → complete.
 * Temp data lives in `<tmpDir>/<id>.part` (outside STORAGE_ROOT) until complete.
 */
export class Uploads {
  constructor(
    private root: string,
    private tmpDir: string,
    private resolveRoot?: UploadRootResolver,
  ) {}

  private targetRoot(rootId?: string): string {
    const id = !rootId || !rootId.trim() ? 'default' : rootId.trim();
    if (!this.resolveRoot) {
      if (id !== 'default') throw new FileOpError('Unknown storage destination', 400);
      return this.root;
    }
    const r = this.resolveRoot(id);
    if (!r.mounted) throw new FileOpError(r.reason || 'Storage destination is not mounted', 409);
    if (!r.writable) throw new FileOpError(r.reason || 'Storage destination is read-only', 403);
    return r.absRoot;
  }

  private metaPath(id: string) {
    if (!/^[0-9a-f-]{36}$/.test(id)) throw new FileOpError('Unknown upload', 404);
    // Runtime folder: turbopackIgnore stops file tracing from shipping every project .json file.
    return path.join(/*turbopackIgnore: true*/ this.tmpDir, `${id}.json`);
  }
  private partPath(id: string) {
    return path.join(/*turbopackIgnore: true*/ this.tmpDir, `${id}.part`);
  }

  private async meta(id: string): Promise<Meta> {
    try {
      return JSON.parse(await fs.readFile(this.metaPath(id), 'utf8')) as Meta;
    } catch {
      throw new FileOpError('Unknown upload', 404);
    }
  }

  async init(dirRel: string, name: string, size: number, overwrite = false, ensureDirs = false, rootId = 'default') {
    const cleanRootId = !rootId || !rootId.trim() ? 'default' : rootId.trim();
    const root = this.targetRoot(cleanRootId);
    const clean = cleanName(name);
    if (!Number.isInteger(size) || size < 0 || size > MAX_UPLOAD) throw new FileOpError('Invalid size');
    if (ensureDirs && dirRel.trim()) {
      let cur = resolveSafe(root, '');
      const parts = dirRel.replace(/\\/g, '/').split('/').filter((p) => p !== '' && p !== '.');
      for (const seg of parts) {
        const safeSeg = cleanName(seg);
        const relStep = toRel(root, path.join(cur, safeSeg));
        const absStep = resolveSafe(root, relStep);
        await fs.mkdir(absStep, { recursive: true });
        cur = absStep;
      }
    }
    const dir = resolveSafe(root, dirRel);
    const st = await fs.stat(dir).catch(() => null);
    if (!st?.isDirectory()) throw new FileOpError('Folder not found', 404);
    const target = resolveSafe(root, path.posix.join(toRel(root, dir), clean));
    if (!overwrite && fsSync.existsSync(target)) throw new FileOpError('A file with that name exists', 409);
    await fs.mkdir(this.tmpDir, { recursive: true });
    const id = randomUUID();
    const meta: Meta = { id, rootId: cleanRootId, dirRel: toRel(root, dir), name: clean, size, createdAt: Date.now() };
    await fs.writeFile(this.metaPath(id), JSON.stringify(meta));
    await fs.writeFile(this.partPath(id), '');
    return { id, chunkSize: CHUNK_SIZE, rootId: cleanRootId };
  }

  /** Returns current upload offset for resumable retries. */
  async status(id: string) {
    const meta = await this.meta(id);
    const part = this.partPath(id);
    const st = await fs.stat(part).catch(() => null);
    return {
      id: meta.id,
      size: meta.size,
      received: st?.size ?? 0,
      chunkSize: CHUNK_SIZE,
      dirRel: meta.dirRel,
      name: meta.name,
      rootId: meta.rootId ?? 'default',
    };
  }

  /** Appends a chunk. Offset must equal bytes received so far (idempotent retry of the last chunk is allowed). */
  write(id: string, offset: number, data: Uint8Array) {
    return serial(id, () => this.writeNow(id, offset, data));
  }

  private async writeNow(id: string, offset: number, data: Uint8Array) {
    const meta = await this.meta(id);
    const part = this.partPath(id);
    const have = (await fs.stat(part)).size;
    if (data.byteLength > CHUNK_SIZE) throw new FileOpError('Chunk too large', 413);
    if (offset + data.byteLength > meta.size) throw new FileOpError('Chunk exceeds declared size');
    if (offset < have && offset + data.byteLength <= have) return { received: have }; // retry of an already-written chunk
    if (offset !== have) throw new FileOpError(`Expected offset ${have}`, 409);
    await fs.appendFile(part, data);
    return { received: have + data.byteLength };
  }

  complete(id: string, overwrite = false) {
    return serial(id, () => this.completeNow(id, overwrite));
  }

  private async completeNow(id: string, overwrite: boolean) {
    const meta = await this.meta(id);
    const rootId = meta.rootId ?? 'default';
    const root = this.targetRoot(rootId);
    const part = this.partPath(id);
    const have = (await fs.stat(part)).size;
    if (have !== meta.size) throw new FileOpError(`Incomplete upload: ${have} of ${meta.size} bytes`, 409);
    const target = resolveSafe(root, path.posix.join(meta.dirRel, meta.name));
    const existing = fsSync.lstatSync(target, { throwIfNoEntry: false });
    if (existing?.isDirectory()) throw new FileOpError('A folder with that name exists', 409);
    if (!overwrite && existing) throw new FileOpError('A file with that name exists', 409);
    const exists = () => new FileOpError('A file with that name exists', 409);
    const code = (e: unknown) => (e as NodeJS.ErrnoException).code;
    try {
      // No-clobber is atomic: link() fails if the name appeared meanwhile; rename() replaces
      // the entry itself (a symlink there is replaced, never written through).
      if (overwrite) await fs.rename(part, target);
      else {
        await fs.link(part, target);
        await fs.rm(part);
      }
    } catch (e) {
      if (code(e) === 'EEXIST') throw exists();
      if (code(e) !== 'EXDEV') throw e;
      // Temp dir on another filesystem: copy, never through an existing entry.
      if (overwrite) await fs.rm(target, { force: true });
      try {
        await fs.copyFile(part, target, fsSync.constants.COPYFILE_EXCL);
      } catch (e2) {
        if (code(e2) === 'EEXIST') throw exists();
        throw e2;
      }
      await fs.rm(part);
    }
    await fs.rm(this.metaPath(id), { force: true });
    return { path: toRel(root, target), size: have };
  }

  cancel(id: string) {
    return serial(id, () => this.cancelNow(id));
  }

  private async cancelNow(id: string) {
    this.metaPath(id);
    await fs.rm(this.partPath(id), { force: true });
    await fs.rm(this.metaPath(id), { force: true });
  }

  /** Removes uploads idle for longer than maxAgeMs. */
  async sweep(maxAgeMs = 24 * 3600_000) {
    const names = await fs.readdir(this.tmpDir).catch(() => [] as string[]);
    const now = Date.now();
    for (const n of names) {
      const p = path.join(this.tmpDir, n);
      const st = await fs.stat(p).catch(() => null);
      if (st && now - st.mtimeMs > maxAgeMs) await fs.rm(p, { force: true });
    }
  }
}
