import 'server-only';
import type { DB } from '../db';
import { getSetting } from '../db/settings';
import { env } from '../env';
import { logEvent } from '../events';
import { sendAlert, type AlertMessage, type ChannelLike, type SendResult } from './dispatch';
import { recordNotification, type NotificationRow } from './log';

export type Delivery = SendResult & { simulated?: boolean; entry: NotificationRow };

const KIND_TEXT: Record<AlertMessage['kind'], string> = { down: 'down', up: 'up', test: 'test' };

/**
 * The one way an alert goes out: monitor transitions and Test Alert alike. In demo mode nothing
 * leaves the machine (the attempt is recorded as simulated). Every attempt is written to the
 * notification log and the event log.
 */
export async function deliver(
  db: DB,
  ch: ChannelLike & { id: number | null },
  msg: AlertMessage & { monitorId: number | null },
  deps: { fetchImpl?: typeof fetch; now?: () => number; suppressed?: boolean } = {},
): Promise<Delivery> {
  const now = deps.now ?? Date.now;
  const started = now();
  const simulated = env().demo;
  // Held for quiet hours: recorded, not sent.
  if (deps.suppressed) {
    const entry = recordNotification(db, { ts: started, kind: msg.reminder ? 'reminder' : msg.kind, monitorId: msg.monitorId, monitorName: msg.monitorName, channel: { id: ch.id, name: ch.name, type: ch.type }, outcome: 'suppressed' });
    return { ok: true, status: null, entry };
  }
  const r: SendResult = simulated ? { ok: true, status: null } : await sendAlert(ch, msg, deps.fetchImpl, undefined, { allowLinkLocal: getSetting(db, 'allowLinkLocal') });
  const kind = msg.reminder ? 'reminder' : msg.kind;
  const entry = recordNotification(db, {
    ts: started,
    kind,
    monitorId: msg.monitorId,
    monitorName: msg.kind === 'test' ? 'Test alert' : msg.monitorName,
    channel: { id: ch.id, name: ch.name, type: ch.type },
    outcome: simulated ? 'simulated' : r.ok ? 'sent' : 'failed',
    httpStatus: r.status,
    error: r.ok ? null : r.error,
    durationMs: simulated ? 0 : Math.max(0, now() - started),
  });
  const what = msg.kind === 'test' ? 'Test alert' : `${msg.reminder ? 'Reminder' : 'Alert'} (${KIND_TEXT[msg.kind]}: ${msg.monitorName})`;
  logEvent(db, r.ok ? 'info' : 'error', 'alert', simulated ? `${what} to ${ch.name} simulated (demo mode)` : r.ok ? `${what} sent to ${ch.name}` : `${what} to ${ch.name} failed: ${entry.error ?? 'unknown error'}`);
  return { ...r, ...(simulated ? { simulated: true } : {}), entry };
}
