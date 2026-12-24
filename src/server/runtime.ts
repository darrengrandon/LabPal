import 'server-only';
import { shared } from '@/server/global';
import { eq } from 'drizzle-orm';
import path from 'node:path';
import fs from 'node:fs';
import { getDb } from './db';
import { monitors } from './db/schema';
import { env } from './env';
import { logEvent } from './events';
import { Scheduler } from './monitor/scheduler';
import { runMonitor } from './monitor/runner';
import { collectPayload } from './hosts/collector';
import { pruneMetrics, upsertTelemetry } from './hosts/ingest';
import { startAgent } from './agent';
import { prunePairTokens } from './discovery/pair';
import { Uploads } from './files/uploads';
import { seedDemo, tickDemoHosts } from './demo/seed';
import { DAY } from './monitor/uptime';
import { runRetention } from './retention';

type Runtime = { scheduler: Scheduler; started: number };
const slot = shared('runtime', (): { rt?: Runtime } => ({}));

export function getScheduler(): Scheduler | null {
  return slot.rt?.scheduler ?? null;
}

export function uploads() {
  const e = env();
  fs.mkdirSync(e.storageRoot, { recursive: true });
  return new Uploads(e.storageRoot, path.join(e.dataDir, 'uploads'));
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
  const collect = async () => {
    try {
      if (e.demo) tickDemoHosts(db);
      else upsertTelemetry(db, await collectPayload(), 'local');
    } catch (err) {
      console.error('[labpal] telemetry failed', err);
    }
  };
  void collect();
  setInterval(collect, e.demo ? 5000 : 15_000).unref();

  // Housekeeping, hourly and a minute after start: history per the retention setting
  // (`retention.ts`), 24 h of host metrics, expired pairing tokens, stale uploads.
  const sweep = async () => {
    const now = Date.now();
    runRetention(db, now);
    pruneMetrics(db, now - DAY);
    prunePairTokens(db, now);
    await uploads().sweep();
  };
  const housekeeping = () => void sweep().catch((err) => console.error('[labpal] housekeeping failed', err));
  setTimeout(housekeeping, 60_000).unref();
  setInterval(housekeeping, 3600_000).unref();
}
