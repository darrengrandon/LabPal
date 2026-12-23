import 'server-only';
import { eq, lt } from 'drizzle-orm';
import path from 'node:path';
import fs from 'node:fs';
import { getDb } from './db';
import { events, heartbeats, monitors } from './db/schema';
import { env } from './env';
import { logEvent } from './events';
import { Scheduler } from './monitor/scheduler';
import { runMonitor } from './monitor/runner';
import { collectPayload } from './hosts/collector';
import { pruneMetrics, upsertTelemetry } from './hosts/ingest';
import { startAgent } from './agent';
import { Uploads } from './files/uploads';
import { seedDemo, tickDemoHosts } from './demo/seed';
import { DAY } from './monitor/uptime';

type Runtime = { scheduler: Scheduler; started: number };
const g = globalThis as unknown as { __labpalRuntime?: Runtime };

export function getScheduler(): Scheduler | null {
  return g.__labpalRuntime?.scheduler ?? null;
}

export function uploads() {
  const e = env();
  fs.mkdirSync(e.storageRoot, { recursive: true });
  return new Uploads(e.storageRoot, path.join(e.dataDir, 'uploads'));
}

export async function startBackground() {
  if (g.__labpalRuntime) return;
  const e = env();
  if (e.agent) {
    startAgent();
    g.__labpalRuntime = { scheduler: new Scheduler({ load: () => [], run: async () => {} }), started: Date.now() };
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
  g.__labpalRuntime = { scheduler, started: Date.now() };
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

  // Housekeeping: retention 31 d heartbeats, 24 h metrics, 30 d events, stale uploads.
  const sweep = async () => {
    const now = Date.now();
    db.delete(heartbeats).where(lt(heartbeats.ts, now - 31 * DAY)).run();
    db.delete(events).where(lt(events.ts, now - 30 * DAY)).run();
    pruneMetrics(db, now - DAY);
    await uploads().sweep();
  };
  setInterval(() => void sweep().catch(() => {}), 3600_000).unref();
}
