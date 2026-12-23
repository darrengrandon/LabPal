import { z } from 'zod';
import { api, bodyCapped, HttpError, json } from '@/server/api';
import { getDb } from '@/server/db';
import { logEvent } from '@/server/events';
import { importConfig } from '@/server/backup/config';
import { CsvImportError, isKumaBackup, isKumaCsv, kumaCsvEnvelope, kumaCsvToBackup, kumaToConfig } from '@/server/backup/kuma';

const MAX_IMPORT = 10 * 1024 * 1024;

/**
 * Imports a LabPal config file, an Uptime Kuma 1.x backup (detected by shape), or a CSV monitor
 * list (`{ format: 'kuma-csv', csv }`, mapped like a Kuma backup's monitors).
 * `?dryRun=1` returns the summary without writing anything.
 */
export const POST = api(async (req) => {
  const dryRun = new URL(req.url).searchParams.get('dryRun') === '1';
  const raw = await bodyCapped(req, z.unknown(), MAX_IMPORT);
  const db = getDb();
  let summary;
  try {
    if (isKumaCsv(raw)) {
      const { config, skipped } = kumaToConfig(kumaCsvToBackup(kumaCsvEnvelope.parse(raw).csv));
      summary = importConfig(db, config, { dryRun, source: 'uptime-kuma', skipped });
    } else if (isKumaBackup(raw)) {
      const { config, skipped } = kumaToConfig(raw);
      summary = importConfig(db, config, { dryRun, source: 'uptime-kuma', skipped });
    } else {
      summary = importConfig(db, raw, { dryRun });
    }
  } catch (e) {
    if (e instanceof CsvImportError) throw new HttpError(400, e.message);
    if (e instanceof z.ZodError) throw new HttpError(400, 'Not a LabPal configuration file or an Uptime Kuma backup');
    throw e;
  }
  if (!dryRun) {
    const c = summary.created;
    logEvent(db, 'info', 'system', `Imported ${summary.source === 'uptime-kuma' ? 'Uptime Kuma backup' : 'configuration'}: ${c.monitors} monitors, ${c.channels} channels, ${c.racks} racks, ${c.maintenance} maintenance windows; ${summary.skipped.length} skipped`);
  }
  return json(summary);
});
