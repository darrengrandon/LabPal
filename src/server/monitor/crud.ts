import 'server-only';
import { eq } from 'drizzle-orm';
import type { DB } from '../db';
import { monitorChannels, monitors } from '../db/schema';
import type { MonitorInput } from '@/lib/schemas';

export function saveMonitor(db: DB, input: MonitorInput, id?: number) {
  const values = {
    name: input.name,
    type: input.type,
    config: JSON.stringify(input.config),
    intervalSec: input.intervalSec,
    timeoutMs: input.timeoutMs,
    retries: input.retries,
    hostId: input.hostId || null,
    isPublic: input.isPublic,
    enabled: input.enabled,
    quiet: input.quiet.mode === 'inherit' ? null : JSON.stringify(input.quiet),
    renotifyMin: input.renotifyMin,
  };
  return db.transaction((tx) => {
    let monitorId = id;
    if (monitorId) {
      tx.update(monitors).set({ ...values, sim: null, status: 'pending', failCount: 0 }).where(eq(monitors.id, monitorId)).run();
      tx.delete(monitorChannels).where(eq(monitorChannels.monitorId, monitorId)).run();
    } else {
      monitorId = tx.insert(monitors).values({ ...values, createdAt: Date.now() }).returning({ id: monitors.id }).get().id;
    }
    for (const channelId of input.channelIds) tx.insert(monitorChannels).values({ monitorId, channelId }).onConflictDoNothing().run();
    return monitorId;
  });
}
