import { z } from 'zod';
import { api, body, json } from '@/server/api';
import { getDb } from '@/server/db';
import { ensureSecret, getSetting, setSetting } from '@/server/db/settings';
import { env } from '@/server/env';
import { logEvent } from '@/server/events';

export const GET = api(async () => {
  const db = getDb();
  const e = env();
  return json({
    dockerActions: getSetting(db, 'dockerActions'),
    statusTitle: getSetting(db, 'statusTitle'),
    ingestToken: ensureSecret(db, 'ingestToken'),
    storageRoot: e.storageRoot,
    dataDir: e.dataDir,
    demo: e.demo,
  });
});

export const PATCH = api(async (req) => {
  const p = await body(req, z.object({ dockerActions: z.boolean().optional(), statusTitle: z.string().trim().min(1).max(80).optional() }));
  const db = getDb();
  if (p.dockerActions !== undefined) {
    setSetting(db, 'dockerActions', p.dockerActions);
    logEvent(db, 'info', 'docker', `Container actions ${p.dockerActions ? 'enabled' : 'disabled'}`);
  }
  if (p.statusTitle !== undefined) setSetting(db, 'statusTitle', p.statusTitle);
  return json({ ok: true });
});
