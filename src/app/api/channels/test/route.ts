import { eq } from 'drizzle-orm';
import { z } from 'zod';
import { api, body, HttpError, json } from '@/server/api';
import { getDb } from '@/server/db';
import { channels } from '@/server/db/schema';
import { channelInput, type ChannelType } from '@/lib/schemas';
import { testChannel } from '@/server/notify/test';
import { logEvent } from '@/server/events';

/** Test Alert: either a saved channel ({ id }) or an unsaved form ({ type, config, name }). */
export const POST = api(async (req) => {
  const raw = await body(req, z.union([z.object({ id: z.number().int().positive() }), channelInput]));
  const db = getDb();
  let ch: { type: ChannelType; config: unknown; name: string };
  if ('id' in raw) {
    const row = db.select().from(channels).where(eq(channels.id, raw.id)).get();
    if (!row) throw new HttpError(404, 'Channel not found');
    ch = { type: row.type as ChannelType, config: JSON.parse(row.config), name: row.name };
  } else {
    ch = { type: raw.type, config: raw.config, name: raw.name };
  }
  const r = await testChannel(ch);
  logEvent(db, r.ok ? 'info' : 'error', 'alert', r.simulated ? `Test alert to ${ch.name} simulated (demo mode)` : r.ok ? `Test alert sent to ${ch.name}` : `Test alert to ${ch.name} failed: ${r.error}`);
  return json(r, r.ok ? 200 : 502);
});
