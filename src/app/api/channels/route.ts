import { api, body, json } from '@/server/api';
import { getDb } from '@/server/db';
import { channels } from '@/server/db/schema';
import { listChannels } from '@/server/queries';
import { channelInput } from '@/lib/schemas';
import { logEvent } from '@/server/events';
import { lastPerChannel } from '@/server/notify/log';

/** Channels (secrets redacted), each with its latest delivery from the notification log. */
export const GET = api(async () => {
  const db = getDb();
  const last = lastPerChannel(db);
  return json({ channels: listChannels(db).map((c) => ({ ...c, last: last.get(c.id) ?? null })) });
});

export const POST = api(async (req) => {
  const input = await body(req, channelInput);
  const db = getDb();
  const row = db.insert(channels).values({ name: input.name, type: input.type, config: JSON.stringify(input.config), enabled: input.enabled, createdAt: Date.now() }).returning({ id: channels.id }).get();
  logEvent(db, 'info', 'alert', `Alert channel added: ${input.name} (${input.type})`);
  return json({ id: row.id }, 201);
});
