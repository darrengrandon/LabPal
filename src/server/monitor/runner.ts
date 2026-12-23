import 'server-only';
import { and, eq, isNull } from 'drizzle-orm';
import type { DB } from '@/server/db';
import { channels, heartbeats, incidents, maintenance, monitorChannels, monitors, type Monitor } from '@/server/db/schema';
import { logEvent } from '@/server/events';
import { getSetting } from '@/server/db/settings';
import { sendAlert, type AlertMessage } from '@/server/notify/dispatch';
import type { ChannelType } from '@/lib/schemas';
import { describeTarget, runCheck, type CheckResult } from './checks';
import { inMaintenance, parseIds } from './maintenance';
import { applyCheck } from './state';
import { simulateCheck } from '@/server/demo/sim';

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

export async function notifyMonitor(db: DB, monitorId: number, msg: AlertMessage, fetchImpl?: typeof fetch) {
  const rows = db
    .select({ c: channels })
    .from(monitorChannels)
    .innerJoin(channels, eq(channels.id, monitorChannels.channelId))
    .where(and(eq(monitorChannels.monitorId, monitorId), eq(channels.enabled, true)))
    .all();
  await Promise.all(
    rows.map(async ({ c }) => {
      const r = await sendAlert({ type: c.type as ChannelType, config: JSON.parse(c.config), name: c.name }, msg, fetchImpl, undefined, { allowLinkLocal: getSetting(db, 'allowLinkLocal') });
      logEvent(db, r.ok ? 'info' : 'error', 'alert', r.ok ? `Alert sent to ${c.name} (${msg.kind}: ${msg.monitorName})` : `Alert to ${c.name} failed: ${r.error}`);
    }),
  );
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
    await notifyMonitor(
      db,
      m.id,
      { kind: transition, monitorName: m.name, target: describeTarget(m.type, cfg), detail: result.message, time: ts },
      deps.fetchImpl,
    );
  }
  return { result, next, beat, transition };
}
