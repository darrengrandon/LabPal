import { api, HttpError, json, readJsonOptional } from '@/server/api';
import { getDb } from '@/server/db';
import { createPairToken, getPairStatus } from '@/server/discovery/pair';
import { resolvePairServerUrl } from '@/server/discovery/scripts';
import { logEvent } from '@/server/events';
import { pairCreateSchema } from '@/lib/schemas';

export const POST = api(async (req) => {
  const raw = await readJsonOptional(req);
  const input = pairCreateSchema.parse(raw ?? {});
  const db = getDb();
  const created = createPairToken(db, input);
  logEvent(db, 'info', 'agent', `Pairing token created${input.label ? ` for ${input.label}` : ''}`);
  return json({ ...created, serverUrl: resolvePairServerUrl(req) }, 201);
});

export const GET = api(async (req) => {
  const id = new URL(req.url).searchParams.get('id')?.trim() ?? '';
  if (!id || id.length > 64) throw new HttpError(400, 'Missing pairing id');
  const status = getPairStatus(getDb(), id);
  if (!status) throw new HttpError(404, 'Pairing session not found');
  return json(status);
});
