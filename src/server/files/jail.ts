import 'server-only';
import fs from 'node:fs';
import path from 'node:path';

export class JailError extends Error {
  status = 400;
}

/** Linux limits, in bytes: NAME_MAX per segment, PATH_MAX for the whole path. */
const NAME_MAX = 255;
const PATH_MAX = 4096;
const bytes = (s: string) => Buffer.byteLength(s, 'utf8');

/** Normalizes a client path ("a/b", "/a/b", "") to a clean relative posix path. */
export function cleanRel(rel: string): string {
  if (typeof rel !== 'string') throw new JailError('Invalid path');
  if (rel.includes('\0') || bytes(rel) > PATH_MAX) throw new JailError('Invalid path');
  const parts = rel.replace(/\\/g, '/').split('/').filter((p) => p !== '' && p !== '.');
  if (parts.some((p) => p === '..')) throw new JailError('Path escapes storage root');
  if (parts.some((p) => bytes(p) > NAME_MAX)) throw new JailError('Name too long');
  return parts.join('/');
}

/** Valid single path segment for create/rename. */
export function cleanName(name: string): string {
  const n = typeof name === 'string' ? name.trim() : '';
  if (!n || n === '.' || n === '..' || /[/\\\0]/.test(n) || bytes(n) > NAME_MAX) throw new JailError('Invalid name');
  return n;
}

function isInside(root: string, p: string) {
  return p === root || p.startsWith(root.endsWith(path.sep) ? root : root + path.sep);
}

function isUnresolvableLink(p: string): boolean {
  try {
    return fs.lstatSync(p, { throwIfNoEntry: false }) !== undefined;
  } catch (e) {
    return (e as NodeJS.ErrnoException).code === 'ELOOP';
  }
}

/**
 * Deepest existing ancestor's realpath (so symlinks inside the path are resolved).
 * A path element that exists but cannot be resolved is a dangling or looping symlink: its
 * target cannot be checked, and writing through it would create that target wherever it
 * points, so it is refused.
 */
function realOfExisting(p: string): string {
  let cur = p;
  const rest: string[] = [];
  for (;;) {
    try {
      return path.join(fs.realpathSync(cur), ...rest.reverse());
    } catch {
      if (isUnresolvableLink(cur)) throw new JailError('Broken or looping symlink');
      const parent = path.dirname(cur);
      if (parent === cur) return p;
      rest.push(path.basename(cur));
      cur = parent;
    }
  }
}

/**
 * The only way to turn a client path into a filesystem path.
 * Rejects `..`, absolute escapes, NUL bytes, over-long names, symlinks resolving outside the
 * root, and dangling or looping symlinks.
 */
export function resolveSafe(root: string, rel: string): string {
  const realRoot = fs.realpathSync(root);
  const clean = cleanRel(rel);
  // turbopackIgnore: a runtime path; without it, file tracing ships this module's own folder.
  const abs = path.resolve(/*turbopackIgnore: true*/ realRoot, clean);
  if (!isInside(realRoot, abs)) throw new JailError('Path escapes storage root');
  const real = realOfExisting(abs);
  if (!isInside(realRoot, real)) throw new JailError('Path escapes storage root');
  return abs;
}

/**
 * Opens a file inside the root for reading. The real path is opened with O_NOFOLLOW, and the
 * opened file must still be what that path names afterwards (same device and inode), so a
 * symlink swapped in after the check is refused rather than followed.
 */
export async function openInside(root: string, rel: string): Promise<{ handle: fs.promises.FileHandle; stat: fs.Stats; real: string }> {
  const realRoot = fs.realpathSync(root);
  const real = fs.realpathSync(resolveSafe(root, rel));
  if (!isInside(realRoot, real)) throw new JailError('Path escapes storage root');
  const handle = await fs.promises.open(real, fs.constants.O_RDONLY | fs.constants.O_NOFOLLOW);
  try {
    const stat = await handle.stat();
    const named = fs.statSync(real, { throwIfNoEntry: false });
    if (!named || named.dev !== stat.dev || named.ino !== stat.ino || fs.realpathSync(real) !== real) throw new JailError('File changed while opening');
    return { handle, stat, real };
  } catch (e) {
    await handle.close();
    throw e;
  }
}

/** Absolute path → relative posix path for the client. */
export function toRel(root: string, abs: string): string {
  return path.relative(fs.realpathSync(root), abs).split(path.sep).join('/');
}
