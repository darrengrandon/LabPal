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
    statusDescription: getSetting(db, 'statusDescription'),
    statusNotes: getSetting(db, 'statusNotes'),
    allowLinkLocal: getSetting(db, 'allowLinkLocal'),
    ingestToken: ensureSecret(db, 'ingestToken'),
    storageRoot: e.storageRoot,
    dataDir: e.dataDir,
    demo: e.demo,
  });
});

export const PATCH = api(async (req) => {
  const p = await body(req, z.object({ dockerActions: z.boolean().optional(), statusTitle: z.string().trim().min(1).max(80).optional(), statusDescription: z.string().trim().max(280).optional(), statusNotes: z.string().trim().max(1000).optional(), allowLinkLocal: z.boolean().optional() }));
  const db = getDb();
  if (p.dockerActions !== undefined) {
    setSetting(db, 'dockerActions', p.dockerActions);
    logEvent(db, 'info', 'docker', `Container actions ${p.dockerActions ? 'enabled' : 'disabled'}`);
  }
  if (p.statusTitle !== undefined) setSetting(db, 'statusTitle', p.statusTitle);
  if (p.statusDescription !== undefined) setSetting(db, 'statusDescription', p.statusDescription);
  if (p.statusNotes !== undefined) setSetting(db, 'statusNotes', p.statusNotes);
  if (p.allowLinkLocal !== undefined) {
    setSetting(db, 'allowLinkLocal', p.allowLinkLocal);
    logEvent(db, 'warn', 'system', `Link-local targets ${p.allowLinkLocal ? 'allowed' : 'blocked'} for checks and alerts`);
  }
  return json({ ok: true });
});
