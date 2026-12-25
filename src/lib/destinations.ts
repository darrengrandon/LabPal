// Pure shared types and helpers for File Hub storage destinations (no Node/server imports).

export type DestinationKind = 'primary' | 'configured' | 'dock';
export type DestinationStatus = 'ready' | 'readonly' | 'unmounted';

export type StorageDestination = {
  id: string;
  label: string;
  kind: DestinationKind;
  mountPath: string;
  mounted: boolean;
  writable: boolean;
  status: DestinationStatus;
  freeBytes: number | null;
  totalBytes: number | null;
  reason: string | null;
};

export type RecentDestination = {
  rootId: string;
  rootLabel: string;
  dir: string;
  usedAt: number;
};

export type ParsedStorageRoot = {
  id: string;
  label: string;
  rawPath: string;
  readOnly: boolean;
};

function isAbsolutePath(p: string): boolean {
  return p.startsWith('/') || /^[A-Za-z]:[/\\]/.test(p);
}

function baseNameOf(p: string): string {
  const trimmed = p.replace(/[/\\]+$/, '');
  const parts = trimmed.split(/[/\\]/).filter(Boolean);
  return parts[parts.length - 1] || 'Storage';
}

export function slugifyDestinationId(prefix: string, raw: string): string {
  const slug = raw
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 40);
  return `${prefix}-${slug || 'mount'}`;
}

/**
 * Parses `STORAGE_ROOTS` entries separated by commas or newlines.
 * Supported formats:
 *   - `/abs/path`
 *   - `/abs/path:ro` or `/abs/path:rw`
 *   - `Label=/abs/path`
 *   - `Label=/abs/path:ro` or `Label=/abs/path:rw`
 * Relative paths are ignored. Trailing `:ro`/`:rw` are parsed case-insensitively without
 * breaking Windows drive letters like `C:\...`.
 */
export function parseStorageRootsEnv(raw: string | undefined): ParsedStorageRoot[] {
  if (!raw || !raw.trim()) return [];
  const entries = raw
    .split(/[,\n]+/)
    .map((s) => s.trim())
    .filter(Boolean);

  const out: ParsedStorageRoot[] = [];
  const usedIds = new Set<string>(['default']);

  for (const entry of entries) {
    let label = '';
    let spec = entry;
    const eq = entry.indexOf('=');
    if (eq > 0) {
      const maybeLabel = entry.slice(0, eq).trim();
      const maybeSpec = entry.slice(eq + 1).trim();
      if (maybeLabel && maybeSpec) {
        label = maybeLabel;
        spec = maybeSpec;
      }
    }

    let readOnly = false;
    const modeMatch = /^(.*):(ro|rw)$/i.exec(spec);
    if (modeMatch && modeMatch[1]!.length > 0) {
      spec = modeMatch[1]!.trim();
      readOnly = modeMatch[2]!.toLowerCase() === 'ro';
    }

    if (!isAbsolutePath(spec)) continue;

    const finalLabel = label || baseNameOf(spec);
    const baseId = slugifyDestinationId('root', finalLabel);
    let id = baseId;
    let n = 2;
    while (usedIds.has(id)) {
      id = `${baseId.slice(0, 48)}-${n++}`;
    }
    usedIds.add(id);

    out.push({ id, label: finalLabel, rawPath: spec, readOnly });
  }

  return out;
}

/** Formats a human-readable destination path such as `"USB Dock / Captures"` or `"Storage /"`. */
export function formatDestinationPath(rootLabel: string, dir: string): string {
  const cleanLabel = rootLabel.trim() || 'Storage';
  const cleanDir = dir.replace(/^[/\\]+|[/\\]+$/g, '');
  return cleanDir ? `${cleanLabel} / ${cleanDir}` : `${cleanLabel} /`;
}

/** Returns an inline blocking reason when a destination cannot accept uploads, or `null` if writable. */
export function destinationBlockReason(dest: StorageDestination | null | undefined): string | null {
  if (!dest) return 'Select an accessible storage destination before uploading.';
  if (!dest.mounted) {
    return dest.reason
      ? `${dest.label}: ${dest.reason}. Connect or mount the drive before uploading.`
      : `${dest.label} is not mounted. Connect or mount the drive before uploading.`;
  }
  if (!dest.writable) {
    return dest.reason
      ? `${dest.label}: ${dest.reason}. Choose a writable destination to upload.`
      : `${dest.label} is mounted read-only. Choose a writable destination to upload.`;
  }
  return null;
}

/** Adds or promotes a destination entry in the recent list (deduped by rootId + dir). */
export function pushRecentDestination(
  list: RecentDestination[],
  entry: Omit<RecentDestination, 'usedAt'>,
  now = Date.now(),
  max = 6,
): RecentDestination[] {
  const cleanDir = entry.dir.replace(/^[/\\]+|[/\\]+$/g, '');
  const next: RecentDestination = {
    rootId: entry.rootId || 'default',
    rootLabel: entry.rootLabel.trim() || 'Storage',
    dir: cleanDir,
    usedAt: now,
  };
  const filtered = list.filter((item) => !(item.rootId === next.rootId && item.dir === next.dir));
  return [next, ...filtered].slice(0, Math.max(1, max));
}
