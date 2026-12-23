import 'server-only';
import { and, desc, eq, lt } from 'drizzle-orm';
import type { DB } from '../db';
import { hostMetrics, hosts } from '../db/schema';
import type { IngestPayload } from '@/lib/schemas';

const METRIC_EVERY_MS = 15_000;

/** Upserts a host's telemetry. User-edited fields (name, archetype, rack) are never overwritten. */
export function upsertTelemetry(db: DB, p: IngestPayload, source: 'local' | 'agent' | 'demo', now = Date.now()) {
  const t = JSON.stringify(p.telemetry);
  db.insert(hosts)
    .values({
      id: p.hostId,
      name: p.name,
      archetype: p.archetype,
      model: p.model,
      source,
      os: p.os,
      arch: p.arch,
      ip: p.ip,
      lastSeen: now,
      telemetry: t,
      witnessLatencyMs: p.witness?.serverLatencyMs ?? null,
      createdAt: now,
    })
    .onConflictDoUpdate({
      target: hosts.id,
      set: {
        model: p.model,
        os: p.os,
        arch: p.arch,
        ip: p.ip,
        lastSeen: now,
        telemetry: t,
        ...(p.witness ? { witnessLatencyMs: p.witness.serverLatencyMs } : {}),
      },
    })
    .run();
  const last = db.select({ ts: hostMetrics.ts }).from(hostMetrics).where(eq(hostMetrics.hostId, p.hostId)).orderBy(desc(hostMetrics.ts)).limit(1).get();
  if (!last || now - last.ts >= METRIC_EVERY_MS) {
    const tl = p.telemetry;
    db.insert(hostMetrics)
      .values({ hostId: p.hostId, ts: now, cpu: tl.cpu, mem: tl.memTotal ? (tl.memUsed / tl.memTotal) * 100 : 0, temp: tl.temp, rx: tl.rx, tx: tl.tx })
      .run();
  }
}

export function pruneMetrics(db: DB, before: number) {
  db.delete(hostMetrics).where(and(lt(hostMetrics.ts, before))).run();
}
