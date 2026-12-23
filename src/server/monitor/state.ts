import 'server-only';
import type { MonitorStatus } from '@/lib/types';

export type MonitorState = { status: MonitorStatus; failCount: number };
export type Transition = 'down' | 'up' | null;

/**
 * Retry threshold logic (prevents false positives).
 * A failure only becomes `down` after `retries` extra consecutive failures; until then the
 * monitor is `pending`. Recovery (`up` after `down`) fires immediately on the first success.
 */
export function applyCheck(
  prev: MonitorState,
  ok: boolean,
  retries: number,
  inMaintenance: boolean,
): { next: MonitorState; beat: MonitorStatus; transition: Transition } {
  if (inMaintenance) {
    return { next: { status: 'maintenance', failCount: 0 }, beat: 'maintenance', transition: null };
  }
  if (ok) {
    return {
      next: { status: 'up', failCount: 0 },
      beat: 'up',
      transition: prev.status === 'down' ? 'up' : null,
    };
  }
  const failCount = prev.failCount + 1;
  if (prev.status === 'down' || failCount > retries) {
    return { next: { status: 'down', failCount }, beat: 'down', transition: prev.status === 'down' ? null : 'down' };
  }
  return { next: { status: 'pending', failCount }, beat: 'pending', transition: null };
}
