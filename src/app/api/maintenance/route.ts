import { api, body, json } from '@/server/api';
import { getDb } from '@/server/db';
import { maintenance } from '@/server/db/schema';
import { listMaintenance } from '@/server/queries';
import { maintenanceInput } from '@/lib/schemas';
import { logEvent } from '@/server/events';

export const GET = api(async () => json({ windows: listMaintenance(getDb()) }));

export const POST = api(async (req) => {
  const input = await body(req, maintenanceInput);
  const db = getDb();
  const row = db.insert(maintenance).values({ title: input.title, startsAt: input.startsAt, endsAt: input.endsAt, monitorIds: JSON.stringify(input.monitorIds), createdAt: Date.now() }).returning({ id: maintenance.id }).get();
  logEvent(db, 'info', 'monitor', `Maintenance scheduled: ${input.title}`);
  return json({ id: row.id }, 201);
});
