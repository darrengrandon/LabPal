import 'server-only';
import type { MonitorStatus } from '@/lib/types';

export type StatusCounts = Partial<Record<MonitorStatus, number>>;

/**
 * Uptime % = up / (up + down). Pending (unconfirmed, within retry threshold) and maintenance
 * beats are excluded. Returns null when there is no data.
 */
export function uptimePercent(c: StatusCounts): number | null {
  const up = c.up ?? 0;
  const down = c.down ?? 0;
  if (up + down === 0) return null;
  return (up / (up + down)) * 100;
}

export const DAY = 86_400_000;

/** Classifies one day for the status page bar. */
export function dayStatus(c: StatusCounts): 'up' | 'degraded' | 'down' | 'none' {
  const p = uptimePercent(c);
  if (p === null) return 'none';
  if (p >= 99.5) return 'up';
  if (p >= 95) return 'degraded';
  return 'down';
}
