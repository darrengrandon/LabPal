import { eq } from 'drizzle-orm';
import { z } from 'zod';
import { api, body, HttpError, json } from '@/server/api';
import { getDb } from '@/server/db';
import { channels } from '@/server/db/schema';
import { channelInput, type ChannelType } from '@/lib/schemas';
import { deliver } from '@/server/notify/deliver';

/** Test Alert: either a saved channel ({ id }) or an unsaved form ({ type, config, name }); logged like any alert. */
export const POST = api(async (req) => {
  const raw = await body(req, z.union([z.object({ id: z.number().int().positive() }), channelInput]));
  const db = getDb();
  let ch: { id: number | null; type: ChannelType; config: unknown; name: string };
  if ('id' in raw) {
    const row = db.select().from(channels).where(eq(channels.id, raw.id)).get();
    if (!row) throw new HttpError(404, 'Channel not found');
    ch = { id: row.id, type: row.type as ChannelType, config: JSON.parse(row.config), name: row.name };
  } else {
    // An unsaved form: logged without a channel id.
    ch = { id: null, type: raw.type, config: raw.config, name: raw.name };
  }
  const { entry, ...r } = await deliver(db, ch, { kind: 'test', monitorName: 'Test', target: '', detail: '', time: Date.now(), monitorId: null });
  return json({ ...r, error: entry.error ?? undefined, logId: entry.id }, r.ok ? 200 : 502);
});
