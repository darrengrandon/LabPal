import 'server-only';
import type { HostStatus, MonitorStatus, Telemetry } from '@/lib/types';

export const STALE_MS = 60_000;

/** Host LED state: down if telemetry is missing or stale (unless one-shot snapshot or legacy single-sample); degraded on high load/temp/mem or a linked monitor down. */
export function hostStatus(t: Telemetry | null, lastSeen: number, monitorStatuses: MonitorStatus[], now: number, opts?: { singleSample?: boolean }): HostStatus {
  if (!t) return 'down';
  if (!t.snapshot && !opts?.singleSample && now - lastSeen > STALE_MS) return 'down';
  const mem = t.memTotal > 0 ? (t.memUsed / t.memTotal) * 100 : 0;
  if (t.cpu >= 90 || (t.temp ?? 0) >= 80 || mem >= 95 || monitorStatuses.includes('down')) return 'degraded';
  return 'up';
}

/** 0..1 thermal tint from CPU load and temperature. */
export function heatLevel(t: Telemetry | null): number {
  if (!t) return 0;
  const byCpu = (t.cpu - 60) / 40;
  const byTemp = t.temp === null ? 0 : (t.temp - 55) / 30;
  return Math.min(1, Math.max(0, byCpu, byTemp));
}
