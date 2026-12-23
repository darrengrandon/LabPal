import { api, body, json } from '@/server/api';
import { getDb } from '@/server/db';
import { channels } from '@/server/db/schema';
import { listChannels } from '@/server/queries';
import { channelInput } from '@/lib/schemas';
import { logEvent } from '@/server/events';

export const GET = api(async () => json({ channels: listChannels(getDb()) }));

export const POST = api(async (req) => {
  const input = await body(req, channelInput);
  const db = getDb();
  const row = db.insert(channels).values({ name: input.name, type: input.type, config: JSON.stringify(input.config), enabled: input.enabled, createdAt: Date.now() }).returning({ id: channels.id }).get();
  logEvent(db, 'info', 'alert', `Alert channel added: ${input.name} (${input.type})`);
  return json({ id: row.id }, 201);
});
