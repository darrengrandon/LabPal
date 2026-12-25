import 'server-only';
import fs from 'node:fs';
import path from 'node:path';
import {
  parseStorageRootsEnv,
  slugifyDestinationId,
  type DestinationKind,
  type StorageDestination,
} from '@/lib/destinations';
import { env } from '../env';
import { FileOpError } from './ops';
import { storageRoot } from './root';

type AllowlistEntry = {
  id: string;
  label: string;
  kind: DestinationKind;
  absPath: string;
  displayPath: string;
  readOnly: boolean;
};

function isInside(root: string, p: string): boolean {
  return p === root || p.startsWith(root.endsWith(path.sep) ? root : root + path.sep);
}

/**
 * Creates sample USB dock folders under `<DATA_DIR>/demo-docks` when running in demo mode
 * without explicit `STORAGE_ROOTS` / `STORAGE_DOCK_DIR` overrides.
 * `bay-2-unmounted` is intentionally left absent so the UI exercises unmounted detection.
 */
function ensureDemoDocks(dataDir: string): { nvme: string; archive: string; bay2: string } {
  const dockBase = path.join(/*turbopackIgnore: true*/ dataDir, 'demo-docks');
  const nvme = path.join(/*turbopackIgnore: true*/ dockBase, 'nvme-scratch');
  const archive = path.join(/*turbopackIgnore: true*/ dockBase, 'archive-ro');
  const bay2 = path.join(/*turbopackIgnore: true*/ dockBase, 'bay-2-unmounted');

  const captures = path.join(/*turbopackIgnore: true*/ nvme, 'Captures');
  if (!fs.existsSync(/*turbopackIgnore: true*/ captures)) {
    fs.mkdirSync(/*turbopackIgnore: true*/ captures, { recursive: true });
    fs.writeFileSync(
      path.join(/*turbopackIgnore: true*/ captures, 'README.txt'),
      'USB Dock NVMe scratch target for demo uploads.\n',
    );
  }
  if (!fs.existsSync(/*turbopackIgnore: true*/ archive)) {
    fs.mkdirSync(/*turbopackIgnore: true*/ archive, { recursive: true });
    fs.writeFileSync(
      path.join(/*turbopackIgnore: true*/ archive, '2025-snapshot.txt'),
      'Read-only archive snapshot (writes refused server-side).\n',
    );
  }
  return { nvme, archive, bay2 };
}

function safeRealpath(p: string): string | null {
  try {
    return fs.realpathSync(/*turbopackIgnore: true*/ p);
  } catch {
    return null;
  }
}

function buildAllowlist(): AllowlistEntry[] {
  const e = env();
  const primaryAbs = storageRoot();
  const primaryReal = safeRealpath(primaryAbs);
  const usedIds = new Set<string>(['default']);
  const out: AllowlistEntry[] = [
    {
      id: 'default',
      label: 'Storage',
      kind: 'primary',
      absPath: primaryAbs,
      displayPath: e.demo ? '/volume1/files' : primaryAbs,
      readOnly: false,
    },
  ];

  const uniqueId = (base: string) => {
    let id = base;
    let n = 2;
    while (usedIds.has(id)) id = `${base.slice(0, 48)}-${n++}`;
    usedIds.add(id);
    return id;
  };

  for (const r of parseStorageRootsEnv(e.storageRootsRaw)) {
    const absPath = path.resolve(/*turbopackIgnore: true*/ r.rawPath);
    const real = safeRealpath(absPath);
    if (primaryReal && real === primaryReal) continue;
    out.push({
      id: uniqueId(r.id),
      label: r.label,
      kind: 'configured',
      absPath,
      displayPath: r.rawPath,
      readOnly: r.readOnly,
    });
  }

  if (e.storageDockDir) {
    const dockReal = safeRealpath(e.storageDockDir);
    if (dockReal) {
      let dirents: fs.Dirent[] = [];
      try {
        if (fs.statSync(/*turbopackIgnore: true*/ dockReal).isDirectory()) {
          dirents = fs.readdirSync(/*turbopackIgnore: true*/ dockReal, { withFileTypes: true });
        }
      } catch {
        dirents = [];
      }
      dirents.sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }));
      for (const d of dirents) {
        if (d.name.startsWith('.')) continue;
        const childAbs = path.join(/*turbopackIgnore: true*/ dockReal, d.name);
        // Symlinks pointing outside dockReal or dangling/looping symlinks are dropped.
        const childReal = safeRealpath(childAbs);
        if (!childReal || !isInside(dockReal, childReal)) continue;
        if (primaryReal && childReal === primaryReal) continue;
        try {
          if (!fs.statSync(/*turbopackIgnore: true*/ childReal).isDirectory()) continue;
        } catch {
          continue;
        }
        out.push({
          id: uniqueId(slugifyDestinationId('dock', d.name)),
          label: d.name,
          kind: 'dock',
          absPath: childReal,
          displayPath: childReal,
          readOnly: false,
        });
      }
    }
  } else if (e.demo && !e.storageRootsRaw) {
    const docks = ensureDemoDocks(e.dataDir);
    out.push(
      {
        id: uniqueId('demo-usb-nvme'),
        label: 'USB Dock · NVMe Scratch',
        kind: 'dock',
        absPath: docks.nvme,
        displayPath: '/mnt/dock/nvme-scratch',
        readOnly: false,
      },
      {
        id: uniqueId('demo-usb-archive'),
        label: 'USB Dock · Archive (RO)',
        kind: 'dock',
        absPath: docks.archive,
        displayPath: '/mnt/dock/archive-ro',
        readOnly: true,
      },
      {
        id: uniqueId('demo-usb-bay2'),
        label: 'USB Dock · Bay 2',
        kind: 'dock',
        absPath: docks.bay2,
        displayPath: '/mnt/dock/bay-2',
        readOnly: false,
      },
    );
  }

  return out;
}

function probeEntry(entry: AllowlistEntry): StorageDestination {
  const real = safeRealpath(entry.absPath);
  if (!real) {
    return {
      id: entry.id,
      label: entry.label,
      kind: entry.kind,
      mountPath: entry.displayPath,
      mounted: false,
      writable: false,
      status: 'unmounted',
      freeBytes: null,
      totalBytes: null,
      reason: 'Mount path is not available',
    };
  }

  let st: fs.Stats;
  try {
    st = fs.statSync(/*turbopackIgnore: true*/ real);
  } catch {
    return {
      id: entry.id,
      label: entry.label,
      kind: entry.kind,
      mountPath: entry.displayPath,
      mounted: false,
      writable: false,
      status: 'unmounted',
      freeBytes: null,
      totalBytes: null,
      reason: 'Mount path is not available',
    };
  }
  if (!st.isDirectory()) {
    return {
      id: entry.id,
      label: entry.label,
      kind: entry.kind,
      mountPath: entry.displayPath,
      mounted: false,
      writable: false,
      status: 'unmounted',
      freeBytes: null,
      totalBytes: null,
      reason: 'Target path is not a folder',
    };
  }

  try {
    fs.accessSync(/*turbopackIgnore: true*/ real, fs.constants.R_OK | fs.constants.X_OK);
  } catch {
    return {
      id: entry.id,
      label: entry.label,
      kind: entry.kind,
      mountPath: entry.displayPath,
      mounted: false,
      writable: false,
      status: 'unmounted',
      freeBytes: null,
      totalBytes: null,
      reason: 'Permission denied',
    };
  }

  let freeBytes: number | null = null;
  let totalBytes: number | null = null;
  try {
    const sf = fs.statfsSync(/*turbopackIgnore: true*/ real);
    freeBytes = sf.bavail * sf.bsize;
    totalBytes = sf.blocks * sf.bsize;
  } catch {
    freeBytes = null;
    totalBytes = null;
  }

  if (entry.readOnly) {
    return {
      id: entry.id,
      label: entry.label,
      kind: entry.kind,
      mountPath: entry.displayPath,
      mounted: true,
      writable: false,
      status: 'readonly',
      freeBytes,
      totalBytes,
      reason: 'Mounted read-only',
    };
  }

  try {
    fs.accessSync(/*turbopackIgnore: true*/ real, fs.constants.W_OK | fs.constants.X_OK);
  } catch (err) {
    const code = (err as NodeJS.ErrnoException).code;
    return {
      id: entry.id,
      label: entry.label,
      kind: entry.kind,
      mountPath: entry.displayPath,
      mounted: true,
      writable: false,
      status: 'readonly',
      freeBytes,
      totalBytes,
      reason: code === 'EROFS' ? 'Mounted read-only' : 'No write permission',
    };
  }

  return {
    id: entry.id,
    label: entry.label,
    kind: entry.kind,
    mountPath: entry.displayPath,
    mounted: true,
    writable: true,
    status: 'ready',
    freeBytes,
    totalBytes,
    reason: null,
  };
}

/** Lists all allowlisted storage roots and mounted dock targets with live writability & space. */
export function listDestinations(): StorageDestination[] {
  return buildAllowlist().map(probeEntry);
}

/**
 * Resolves a client-supplied destination ID strictly against the server allowlist.
 * Never accepts arbitrary filesystem paths.
 */
export function resolveDestination(
  rootId?: string | null,
  opts?: { requireWritable?: boolean },
): { dest: StorageDestination; absRoot: string } {
  const id = !rootId || !rootId.trim() ? 'default' : rootId.trim();
  const entry = buildAllowlist().find((e) => e.id === id);
  if (!entry) throw new FileOpError('Unknown storage destination', 400);

  const dest = probeEntry(entry);
  if (!dest.mounted) {
    throw new FileOpError(dest.reason || 'Storage destination is not mounted', 409);
  }
  if (opts?.requireWritable && !dest.writable) {
    throw new FileOpError(dest.reason || 'Storage destination is read-only', 403);
  }

  const absRoot = safeRealpath(entry.absPath);
  if (!absRoot) {
    throw new FileOpError('Storage destination is not mounted', 409);
  }
  return { dest, absRoot };
}
