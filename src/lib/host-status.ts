import { ago, dateTime, dateTimeUTC, duration } from './format';
import type { HostView } from './types';

export const HOST_STALE_MS = 60_000;

export type HostStatusInfo = {
  kind: 'up' | 'degraded' | 'down' | 'unknown';
  badge: string;
  reason: string | null;
  shortReason: string | null;
};

/**
 * Pure presentation helper for host status badges and concise factual reasons.
 * Handles explicit one-shot snapshots, legacy single-sample hosts, and stale/down regular hosts.
 */
export function hostStatusInfo(
  h: Pick<HostView, 'status' | 'snapshot' | 'singleSample' | 'lastSeen' | 'telemetry'>,
  now: number,
  opts?: { utc?: boolean },
): HostStatusInfo {
  if (h.snapshot && h.status !== 'degraded') {
    const rel = ago(h.lastSeen, now);
    return {
      kind: 'unknown',
      badge: 'Snapshot',
      reason: `Snapshot · Last seen ${rel} (one-time pair, no live agent)`,
      shortReason: `Snapshot · ${rel}`,
    };
  }
  if (!h.snapshot && h.singleSample && h.lastSeen > 0 && now - h.lastSeen > HOST_STALE_MS && h.status !== 'degraded') {
    const rel = ago(h.lastSeen, now);
    return {
      kind: 'unknown',
      badge: 'Snapshot',
      reason: `Snapshot · Last seen ${rel} (single sample received, no live agent)`,
      shortReason: `Snapshot · ${rel}`,
    };
  }
  if (h.status === 'down') {
    if (!h.telemetry || !h.lastSeen) {
      return { kind: 'down', badge: 'Down', reason: 'No telemetry received yet', shortReason: 'No telemetry yet' };
    }
    const elapsed = duration(Math.max(0, Math.round((now - h.lastSeen) / 1000)));
    const seenAt = opts?.utc ? `${dateTimeUTC(h.lastSeen)} UTC` : dateTime(h.lastSeen);
    return {
      kind: 'down',
      badge: 'Down',
      reason: `No telemetry for ${elapsed} · Last seen ${seenAt}`,
      shortReason: `No telemetry for ${elapsed}`,
    };
  }
  return {
    kind: h.status,
    badge: h.status === 'degraded' ? 'Degraded' : 'Up',
    reason: null,
    shortReason: null,
  };
}
