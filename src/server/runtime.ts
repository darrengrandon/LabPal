import 'server-only';
import { shared } from '@/server/global';
import { eq } from 'drizzle-orm';
import path from 'node:path';
import fs from 'node:fs';
import { getDb } from './db';
import { hosts, monitors } from './db/schema';
import { env } from './env';
import { logEvent } from './events';
import { Scheduler } from './monitor/scheduler';
import { runMonitor } from './monitor/runner';
import { collectPayload } from './hosts/collector';
import { pruneMetrics, upsertTelemetry } from './hosts/ingest';
import { STALE_MS } from './hosts/status';
import { startAgent } from './agent';
import { prunePairTokens } from './discovery/pair';
import { createInboxItem, pruneInbox } from './notify/inbox';
import { sendPushToAll } from './push/webpush';
import { Uploads } from './files/uploads';
import { resolveDestination } from './files/destinations';
import { seedDemo, tickDemoHosts } from './demo/seed';
import { DAY } from './monitor/uptime';
import { runRetention } from './retention';
import type { Telemetry } from '@/lib/types';

type Runtime = { scheduler: Scheduler; started: number };
const slot = shared('runtime', (): { rt?: Runtime } => ({}));

export function getScheduler(): Scheduler | null {
  return slot.rt?.scheduler ?? null;
}

export function uploads() {
  const e = env();
  fs.mkdirSync(e.storageRoot, { recursive: true });
  return new Uploads(e.storageRoot, path.join(/*turbopackIgnore: true*/ e.dataDir, 'uploads'), (rootId) => {
    const { dest, absRoot } = resolveDestination(rootId, { requireWritable: true });
    return { absRoot, writable: dest.writable, mounted: dest.mounted, reason: dest.reason };
  });
}

export async function startBackground() {
  if (slot.rt) return;
  const e = env();
  if (e.agent) {
    startAgent();
    slot.rt = { scheduler: new Scheduler({ load: () => [], run: async () => {} }), started: Date.now() };
    return;
  }
  const db = getDb();
  fs.mkdirSync(e.storageRoot, { recursive: true });
  if (e.demo) await seedDemo(db, e.storageRoot);

  const scheduler = new Scheduler({
    load: () => db.select({ id: monitors.id, intervalSec: monitors.intervalSec, enabled: monitors.enabled }).from(monitors).all(),
    run: async (id) => {
      const m = db.select().from(monitors).where(eq(monitors.id, id)).get();
      if (m) await runMonitor(db, m);
    },
    onError: (id, err) => logEvent(db, 'error', 'monitor', `Check ${id} crashed: ${(err as Error).message}`),
  });
  slot.rt = { scheduler, started: Date.now() };
  scheduler.start();
  logEvent(db, 'info', 'system', `LabPal started${e.demo ? ' in demo mode' : ''}`);

  // Telemetry: real local host, or simulated demo homelab.
  const offlineHosts = shared('offlineHosts', () => new Set<string>());
  const checkOfflineHosts = async () => {
    const now = Date.now();
    const rows = db.select().from(hosts).all();
    for (const h of rows) {
      if (h.source === 'demo') continue;
      let t: Telemetry | null = null;
      try {
        t = h.telemetry ? (JSON.parse(h.telemetry) as Telemetry) : null;
      } catch {
        t = null;
      }
      const singleSample = h.source === 'agent' && Boolean(t) && h.lastSeen > 0 && h.lastSeen === h.createdAt;
      if (t?.snapshot || singleSample || !h.lastSeen) continue;
      const isStale = now - h.lastSeen > STALE_MS;
      if (isStale && !offlineHosts.has(h.id)) {
        offlineHosts.add(h.id);
        const title = `${h.name} stopped reporting`;
        const message = 'No telemetry received for over 1 minute.';
        createInboxItem(db, { severity: 'warn', title, message, sourceType: 'host', sourceId: h.id }, now);
        await sendPushToAll(db, { title, body: message, tag: `host-${h.id}`, url: `/?device=${encodeURIComponent(h.id)}`, severity: 'warn' }, { demo: e.demo, now });
      } else if (!isStale && offlineHosts.has(h.id)) {
        offlineHosts.delete(h.id);
      }
    }
  };
  const collect = async () => {
    try {
      if (e.demo) tickDemoHosts(db);
      else upsertTelemetry(db, await collectPayload(), 'local');
      await checkOfflineHosts();
    } catch (err) {
      console.error('[labpal] telemetry failed', err);
    }
  };
  void collect();
  setInterval(collect, e.demo ? 5000 : 15_000).unref();

  // Housekeeping, hourly and a minute after start: history per the retention setting
  // (`retention.ts`), 24 h of host metrics, expired pairing tokens, old inbox rows, stale uploads.
  const sweep = async () => {
    const now = Date.now();
    runRetention(db, now);
    pruneMetrics(db, now - DAY);
    prunePairTokens(db, now);
    pruneInbox(db, now - 30 * DAY);
    await uploads().sweep();
  };
  const housekeeping = () => void sweep().catch((err) => console.error('[labpal] housekeeping failed', err));
  setTimeout(housekeeping, 60_000).unref();
  setInterval(housekeeping, 3600_000).unref();
}
