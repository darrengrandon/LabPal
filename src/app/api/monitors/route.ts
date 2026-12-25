import { api, body, json } from '@/server/api';
import { getDb } from '@/server/db';
import { listMonitors } from '@/server/queries';
import { monitorInput } from '@/lib/schemas';
import { saveMonitor } from '@/server/monitor/crud';
import { getScheduler } from '@/server/runtime';
import { logEvent } from '@/server/events';

export const GET = api(async (req) => {
  const compact = new URL(req.url).searchParams.get('compact') === '1';
  return json({ monitors: listMonitors(getDb(), Date.now(), compact ? { includeBeats: false } : undefined) });
});

export const POST = api(async (req) => {
  const input = await body(req, monitorInput);
  const db = getDb();
  const id = saveMonitor(db, input);
  getScheduler()?.runSoon(id);
  logEvent(db, 'info', 'monitor', `Monitor created: ${input.name}`);
  return json({ id }, 201);
});
