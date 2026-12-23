import 'server-only';
export type Window = { startsAt: number; endsAt: number; monitorIds: number[] };

export function parseIds(json: string): number[] {
  try {
    const v = JSON.parse(json);
    return Array.isArray(v) ? v.filter((x): x is number => Number.isInteger(x)) : [];
  } catch {
    return [];
  }
}

/** True when `now` falls inside a window that covers the monitor (empty id list = all). */
export function inMaintenance(windows: Window[], monitorId: number, now: number): boolean {
  return windows.some(
    (w) => now >= w.startsAt && now < w.endsAt && (w.monitorIds.length === 0 || w.monitorIds.includes(monitorId)),
  );
}
