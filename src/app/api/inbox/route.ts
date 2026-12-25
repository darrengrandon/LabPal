import { z } from 'zod';
import { api, body, json } from '@/server/api';
import { getDb } from '@/server/db';
import { createInboxItem, inboxSummary, listInbox } from '@/server/notify/inbox';

const filterSchema = z.enum(['all', 'unread', 'pinned']).default('all');
const createSchema = z.object({
  severity: z.enum(['info', 'warn', 'error']).optional().default('info'),
  title: z.string().trim().min(1).max(140),
  message: z.string().trim().max(500).optional().default(''),
  sourceType: z.enum(['monitor', 'host', 'push', 'system']).optional().default('system'),
  sourceId: z.string().max(120).optional().default(''),
  pinned: z.boolean().optional().default(false),
});

export const GET = api(async (req) => {
  const sp = new URL(req.url).searchParams;
  if (sp.get('summary') === '1') {
    return json({ items: [], ...inboxSummary(getDb()) });
  }
  const filter = filterSchema.parse(sp.get('filter') ?? 'all');
  const rawLimit = Number(sp.get('limit') ?? 60);
  const limit = Number.isInteger(rawLimit) ? Math.max(1, Math.min(200, rawLimit)) : 60;
  return json(listInbox(getDb(), filter, limit));
});

export const POST = api(async (req) => {
  const input = await body(req, createSchema);
  const item = createInboxItem(getDb(), input);
  return json({ item }, 201);
});
