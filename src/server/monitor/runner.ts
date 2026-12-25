import 'server-only';
import { and, eq, isNull } from 'drizzle-orm';
import type { DB } from '@/server/db';
import { channels, heartbeats, incidents, maintenance, monitorChannels, monitors, type Monitor } from '@/server/db/schema';
import { logEvent } from '@/server/events';
import { getSetting } from '@/server/db/settings';
import type { AlertMessage } from '@/server/notify/dispatch';
import { deliver } from '@/server/notify/deliver';
import type { ChannelType } from '@/lib/schemas';
import { describeTarget, runCheck, type CheckResult } from './checks';
import { inMaintenance, parseIds } from './maintenance';
import { applyCheck } from './state';
import { simulateCheck } from '@/server/demo/sim';
import { alertDecision, isQuiet } from '@/lib/alerting';
import { monitorQuietOf } from '@/server/queries';
import { createInboxItem } from '@/server/notify/inbox';
import { sendPushToAll } from '@/server/push/webpush';
import { env } from '@/server/env';

export type RunDeps = {
  check?: (m: Monitor) => Promise<CheckResult>;
  fetchImpl?: typeof fetch;
  now?: () => number;
};

function parseConfig(m: Monitor): Record<string, unknown> {
  try {
    return JSON.parse(m.config) as Record<string, unknown>;
  } catch {
    return {};
  }
}

export async function notifyMonitor(db: DB, monitorId: number, msg: AlertMessage, fetchImpl?: typeof fetch, opts: { suppressed?: boolean } = {}) {
  const rows = db
    .select({ c: channels })
    .from(monitorChannels)
    .innerJoin(channels, eq(channels.id, monitorChannels.channelId))
    .where(and(eq(monitorChannels.monitorId, monitorId), eq(channels.enabled, true)))
    .all();
  await Promise.all(rows.map(({ c }) => deliver(db, { id: c.id, type: c.type as ChannelType, config: JSON.parse(c.config), name: c.name }, { ...msg, monitorId }, { ...(fetchImpl ? { fetchImpl } : {}), suppressed: !!opts.suppressed })));
}

/** Runs one check for a monitor and persists the result. */
export async function runMonitor(db: DB, m: Monitor, deps: RunDeps = {}) {
  const now = deps.now ?? Date.now;
  const cfg = parseConfig(m);
  const result = deps.check
    ? await deps.check(m)
    : m.sim
      ? simulateCheck(m.sim, now())
      : await runCheck(m.type, cfg, m.timeoutMs, { allowLinkLocal: getSetting(db, 'allowLinkLocal') });

  const ts = now();
  const windows = db
    .select()
    .from(maintenance)
    .all()
    .map((w) => ({ startsAt: w.startsAt, endsAt: w.endsAt, monitorIds: parseIds(w.monitorIds) }));
  const maint = inMaintenance(windows, m.id, ts);

  // Re-read the current state so concurrent edits (pause/delete) are respected.
  const cur = db.select().from(monitors).where(eq(monitors.id, m.id)).get();
  if (!cur || !cur.enabled) return null;

  const { next, beat, transition } = applyCheck({ status: cur.status, failCount: cur.failCount }, result.ok, cur.retries, maint);
  const message = maint ? 'Maintenance window' : result.message;

  db.transaction((tx) => {
    tx.insert(heartbeats).values({ monitorId: m.id, ts, status: beat, latencyMs: result.latencyMs, message }).run();
    tx.update(monitors)
      .set({
        status: next.status,
        failCount: next.failCount,
        lastCheckAt: ts,
        lastLatencyMs: result.latencyMs,
        lastMessage: message,
        ...(result.sslExpiresAt !== undefined ? { sslExpiresAt: result.sslExpiresAt } : {}),
      })
      .where(eq(monitors.id, m.id))
      .run();
    if (transition === 'down') {
      tx.insert(incidents).values({ monitorId: m.id, startedAt: ts, cause: result.message }).run();
    } else if (transition === 'up') {
      tx.update(incidents).set({ resolvedAt: ts }).where(and(eq(incidents.monitorId, m.id), isNull(incidents.resolvedAt))).run();
    }
  });

  if (transition) {
    logEvent(db, transition === 'down' ? 'error' : 'info', 'monitor', `${m.name} is ${transition.toUpperCase()}: ${result.message}`, ts);
    createInboxItem(
      db,
      {
        severity: transition === 'down' ? 'error' : 'info',
        title: transition === 'down' ? `${m.name} is down` : `${m.name} recovered`,
        message: result.message,
        sourceType: 'monitor',
        sourceId: String(m.id),
      },
      ts,
    );
  }

  // Alerts: quiet hours hold them (recorded as such), a held change goes out once they end,
  // and a monitor that stays down is re-announced at its interval (`alerting.ts`).
  const quiet = isQuiet(ts, getSetting(db, 'quietHours'), monitorQuietOf(cur));
  const d = alertDecision({ status: next.status, transition, alerted: cur.alertedState, lastAlertAt: cur.lastAlertAt, renotifyMin: cur.renotifyMin, quiet, now: ts });
  const out = d.send ?? d.suppress;
  if (out) {
    const kind = out === 'reminder' ? 'down' : out;
    const held = !!d.send && out !== 'reminder' && transition !== out;
    if (held) logEvent(db, 'info', 'alert', `${m.name}: sending the ${kind} alert held during quiet hours`, ts);
    await notifyMonitor(db, m.id, { kind, monitorName: m.name, target: describeTarget(m.type, cfg), detail: result.message, time: ts, ...(out === 'reminder' ? { reminder: true } : {}), ...(held ? { held: true } : {}) }, deps.fetchImpl, { suppressed: !!d.suppress });
    if (d.send) {
      db.update(monitors).set({ alertedState: kind, lastAlertAt: ts }).where(eq(monitors.id, m.id)).run();
      await sendPushToAll(
        db,
        {
          title: out === 'reminder' ? `[STILL DOWN] ${m.name}` : `[${kind.toUpperCase()}] ${m.name}`,
          body: result.message || `${m.name} is ${kind}.`,
          tag: `monitor-${m.id}`,
          url: `/monitors/${m.id}`,
          severity: kind === 'down' ? 'error' : 'info',
        },
        { fetchImpl: deps.fetchImpl, demo: env().demo, now: ts },
      );
    }
  }
  return { result, next, beat, transition };
}
