import 'server-only';
import fs from 'node:fs/promises';
import path from 'node:path';
import type { FileEntry } from '@/lib/types';
import { fileKind } from '@/lib/filekind';
import { cleanName, JailError, resolveSafe, toRel } from './jail';

export class FileOpError extends Error {
  constructor(message: string, public status = 400) {
    super(message);
  }
}

async function entryFor(root: string, abs: string, name: string): Promise<FileEntry | null> {
  try {
    const st = await fs.stat(abs);
    const isDir = st.isDirectory();
    return { name, path: toRel(root, abs), type: isDir ? 'dir' : 'file', size: isDir ? 0 : st.size, mtime: st.mtimeMs, kind: isDir ? 'dir' : fileKind(name) };
  } catch {
    return null; // broken symlink etc.
  }
}

export async function listDir(root: string, rel: string): Promise<FileEntry[]> {
  const abs = resolveSafe(root, rel);
  let dirents;
  try {
    dirents = await fs.readdir(abs, { withFileTypes: true });
  } catch (e) {
    const code = (e as NodeJS.ErrnoException).code;
    if (code === 'ENOENT') throw new FileOpError('Folder not found', 404);
    if (code === 'ENOTDIR') throw new FileOpError('Not a folder', 400);
    throw e;
  }
  const out: FileEntry[] = [];
  const batchSize = 32;
  for (let i = 0; i < dirents.length; i += batchSize) {
    const chunk = dirents.slice(i, i + batchSize);
    const resolved = await Promise.all(
      chunk.map(async (d) => {
        const child = path.join(abs, d.name);
        if (d.isSymbolicLink()) {
          try {
            resolveSafe(root, toRel(root, child)); // drop symlinks that escape
          } catch {
            return null;
          }
        }
        return entryFor(root, child, d.name);
      }),
    );
    for (const e of resolved) if (e) out.push(e);
  }
  out.sort((a, b) => (a.type === b.type ? a.name.localeCompare(b.name, undefined, { numeric: true }) : a.type === 'dir' ? -1 : 1));
  return out;
}

/** Case-insensitive name search, breadth-first, bounded. */
export async function search(root: string, rel: string, q: string, limit = 200, maxDirs = 5000): Promise<FileEntry[]> {
  const needle = q.trim().toLowerCase();
  if (!needle) return [];
  const results: FileEntry[] = [];
  const queue = [resolveSafe(root, rel)];
  let seen = 0;
  while (queue.length && results.length < limit && seen < maxDirs) {
    const dir = queue.shift()!;
    seen++;
    let dirents;
    try {
      dirents = await fs.readdir(dir, { withFileTypes: true });
    } catch {
      continue;
    }
    for (const d of dirents) {
      const child = path.join(dir, d.name);
      if (d.isSymbolicLink()) continue; // never follow links during search
      if (d.isDirectory()) queue.push(child);
      if (d.name.toLowerCase().includes(needle)) {
        const e = await entryFor(root, child, d.name);
        if (e) results.push(e);
        if (results.length >= limit) break;
      }
    }
  }
  return results;
}

async function exists(p: string) {
  try {
    await fs.lstat(p);
    return true;
  } catch {
    return false;
  }
}

export async function mkdir(root: string, parentRel: string, name: string) {
  const target = resolveSafe(root, path.posix.join(parentRel, cleanName(name)));
  if (await exists(target)) throw new FileOpError('A file or folder with that name exists', 409);
  await fs.mkdir(target);
  return toRel(root, target);
}

export async function rename(root: string, rel: string, newName: string) {
  const src = resolveSafe(root, rel);
  if (src === resolveSafe(root, '')) throw new FileOpError('Cannot rename the root');
  const dst = resolveSafe(root, path.posix.join(path.posix.dirname(rel.replace(/^\/+/, '')), cleanName(newName)));
  if (await exists(dst)) throw new FileOpError('A file or folder with that name exists', 409);
  await fs.rename(src, dst);
  return toRel(root, dst);
}

export async function move(root: string, rel: string, destDirRel: string) {
  const src = resolveSafe(root, rel);
  const destDir = resolveSafe(root, destDirRel);
  if (src === resolveSafe(root, '')) throw new FileOpError('Cannot move the root');
  const st = await fs.stat(destDir).catch(() => null);
  if (!st?.isDirectory()) throw new FileOpError('Destination folder not found', 404);
  if (destDir === src || destDir.startsWith(src + path.sep)) throw new FileOpError('Cannot move a folder into itself');
  const dst = path.join(destDir, path.basename(src));
  resolveSafe(root, toRel(root, dst));
  if (await exists(dst)) throw new FileOpError('Destination already has an item with that name', 409);
  await fs.rename(src, dst);
  return toRel(root, dst);
}

export async function remove(root: string, rel: string) {
  const target = resolveSafe(root, rel);
  if (target === resolveSafe(root, '')) throw new FileOpError('Cannot delete the root');
  if (!(await exists(target))) throw new FileOpError('Not found', 404);
  await fs.rm(target, { recursive: true, force: false });
}

export function errorStatus(e: unknown): { status: number; message: string } {
  if (e instanceof JailError) return { status: 400, message: e.message };
  if (e instanceof FileOpError) return { status: e.status, message: e.message };
  const code = (e as NodeJS.ErrnoException).code;
  if (code === 'ENOENT') return { status: 404, message: 'Not found' };
  if (code === 'EROFS') return { status: 403, message: 'Destination is read-only' };
  if (code === 'EACCES' || code === 'EPERM') return { status: 403, message: 'Permission denied' };
  if (code === 'ENOTEMPTY') return { status: 409, message: 'Folder not empty' };
  return { status: 500, message: 'File operation failed' };
}
