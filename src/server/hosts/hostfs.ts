import 'server-only';
import { readFile } from 'node:fs/promises';
import path from 'node:path';

/**
 * Host identity read directly from read-only mounts inside Docker (`/host/etc/hostname` and
 * `/host/sys/class/dmi/id/*`), falling back to local `/sys/class/dmi/id` on bare metal.
 *
 * All paths are runtime OS paths, never project files: `turbopackIgnore` keeps Next's file
 * tracing from copying the whole project into the standalone server build (`e2e/build.spec.ts`).
 */

const SMBIOS_CHASSIS: Record<number, string> = {
  3: 'Desktop',
  4: 'Low Profile Desktop',
  5: 'Pizza Box',
  6: 'Mini Tower',
  7: 'Tower',
  8: 'Portable',
  9: 'Laptop',
  10: 'Notebook',
  13: 'All in One',
  15: 'Space-saving',
  16: 'Lunch Box',
  17: 'Main Server Chassis',
  23: 'Rack Mount Chassis',
  24: 'Sealed-case PC',
  28: 'Blade',
  30: 'Tablet',
  31: 'Convertible',
  34: 'Embedded PC',
  35: 'Mini PC',
  36: 'Stick PC',
};

/** Decodes Linux SMBIOS Type 3 numeric chassis codes into readable names. Pure. */
export function chassisTypeName(raw: string | null | undefined): string {
  const s = (raw ?? '').trim();
  if (!s) return '';
  if (/^\d+$/.test(s)) return SMBIOS_CHASSIS[Number(s)] ?? s;
  return s;
}

async function readTrimmed(file: string): Promise<string> {
  try {
    return (await readFile(/*turbopackIgnore: true*/ file, 'utf8')).replace(/[\0\x01-\x1f\x7f]+/g, ' ').trim();
  } catch {
    return '';
  }
}

/** Reads the real host name from `/host/etc/hostname` when mounted inside Docker. */
export async function readHostName(paths: readonly string[] = ['/host/etc/hostname']): Promise<string | null> {
  for (const p of paths) {
    const name = await readTrimmed(/*turbopackIgnore: true*/ p);
    if (name) return name;
  }
  return null;
}

export type HostDmi = {
  manufacturer: string;
  model: string;
  version: string;
  boardName: string;
  chassisType: string;
};

/** Reads DMI identity fields from `/host/sys/class/dmi/id` (Docker mount), falling back to `/sys/class/dmi/id`. */
export async function readDmi(roots: readonly string[] = ['/host/sys/class/dmi/id', '/sys/class/dmi/id']): Promise<HostDmi | null> {
  for (const root of roots) {
    const [manufacturer, model, version, boardName, chassisRaw] = await Promise.all([
      readTrimmed(path.join(/*turbopackIgnore: true*/ root, 'sys_vendor')),
      readTrimmed(path.join(/*turbopackIgnore: true*/ root, 'product_name')),
      readTrimmed(path.join(/*turbopackIgnore: true*/ root, 'product_version')),
      readTrimmed(path.join(/*turbopackIgnore: true*/ root, 'board_name')),
      readTrimmed(path.join(/*turbopackIgnore: true*/ root, 'chassis_type')),
    ]);
    if (manufacturer || model || version || boardName || chassisRaw) {
      return { manufacturer, model, version, boardName, chassisType: chassisTypeName(chassisRaw) };
    }
  }
  return null;
}
