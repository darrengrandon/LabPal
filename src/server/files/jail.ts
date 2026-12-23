import fs from 'node:fs';
import path from 'node:path';

export class JailError extends Error {
  status = 400;
}

/** Normalizes a client path ("a/b", "/a/b", "") to a clean relative posix path. */
export function cleanRel(rel: string): string {
  if (typeof rel !== 'string') throw new JailError('Invalid path');
  if (rel.includes('\0')) throw new JailError('Invalid path');
  const parts = rel.replace(/\\/g, '/').split('/').filter((p) => p !== '' && p !== '.');
  if (parts.some((p) => p === '..')) throw new JailError('Path escapes storage root');
  return parts.join('/');
}

/** Valid single path segment for create/rename. */
export function cleanName(name: string): string {
  const n = typeof name === 'string' ? name.trim() : '';
  if (!n || n === '.' || n === '..' || /[/\\\0]/.test(n) || n.length > 255) throw new JailError('Invalid name');
  return n;
}

function isInside(root: string, p: string) {
  return p === root || p.startsWith(root.endsWith(path.sep) ? root : root + path.sep);
}

/** Deepest existing ancestor's realpath (so symlinks inside the path are resolved). */
function realOfExisting(p: string): string {
  let cur = p;
  const rest: string[] = [];
  for (;;) {
    try {
      return path.join(fs.realpathSync(cur), ...rest.reverse());
    } catch {
      const parent = path.dirname(cur);
      if (parent === cur) return p;
      rest.push(path.basename(cur));
      cur = parent;
    }
  }
}

/**
 * The only way to turn a client path into a filesystem path.
 * Rejects `..`, absolute escapes, NUL bytes, and symlinks resolving outside the root.
 */
export function resolveSafe(root: string, rel: string): string {
  const realRoot = fs.realpathSync(root);
  const clean = cleanRel(rel);
  const abs = path.resolve(realRoot, clean);
  if (!isInside(realRoot, abs)) throw new JailError('Path escapes storage root');
  const real = realOfExisting(abs);
  if (!isInside(realRoot, real)) throw new JailError('Path escapes storage root');
  return abs;
}

/** Absolute path → relative posix path for the client. */
export function toRel(root: string, abs: string): string {
  return path.relative(fs.realpathSync(root), abs).split(path.sep).join('/');
}
