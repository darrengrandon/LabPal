import { randomBytes } from 'node:crypto';
import { api, json } from '@/server/api';
import { getDb } from '@/server/db';
import { setSetting } from '@/server/db/settings';
import { logEvent } from '@/server/events';

export const POST = api(async () => {
  const db = getDb();
  const token = randomBytes(24).toString('base64url');
  setSetting(db, 'ingestToken', token);
  logEvent(db, 'warn', 'agent', 'Ingest token regenerated; agents must be updated');
  return json({ ingestToken: token });
});
