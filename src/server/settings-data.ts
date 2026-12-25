import 'server-only';
import type { DB } from './db';
import { ensureSecret, getSetting } from './db/settings';
import { env } from './env';

/** Shared settings payload used by both GET /api/settings and the /settings SSR page. */
export function settingsData(db: DB) {
  const e = env();
  return {
    dockerActions: getSetting(db, 'dockerActions'),
    statusTitle: getSetting(db, 'statusTitle'),
    statusDescription: getSetting(db, 'statusDescription'),
    statusNotes: getSetting(db, 'statusNotes'),
    allowLinkLocal: getSetting(db, 'allowLinkLocal'),
    power: getSetting(db, 'power'),
    retentionDays: getSetting(db, 'retentionDays'),
    quietHours: getSetting(db, 'quietHours'),
    updateCheck: getSetting(db, 'updateCheck'),
    ingestToken: ensureSecret(db, 'ingestToken'),
    storageRoot: e.storageRoot,
    dataDir: e.dataDir,
    demo: e.demo,
  };
}
