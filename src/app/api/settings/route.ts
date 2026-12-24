import { z } from 'zod';
import { api, body, json } from '@/server/api';
import { getDb } from '@/server/db';
import { ensureSecret, getSetting, setSetting } from '@/server/db/settings';
import { env } from '@/server/env';
import { logEvent } from '@/server/events';
import { quietHoursInput } from '@/lib/schemas';
import { RETENTION_DAYS, isRetentionDays, runRetention } from '@/server/retention';
import { CURRENCIES } from '@/lib/power';

const powerInput = z.object({ pricePerKwh: z.number().min(0).max(10).nullable(), currency: z.enum(CURRENCIES) });

export const GET = api(async () => {
  const db = getDb();
  const e = env();
  return json({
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
  });
});

export const PATCH = api(async (req) => {
  const p = await body(req, z.object({ dockerActions: z.boolean().optional(), statusTitle: z.string().trim().min(1).max(80).optional(), statusDescription: z.string().trim().max(280).optional(), statusNotes: z.string().trim().max(1000).optional(), retentionDays: z.number().refine(isRetentionDays, `Choose ${RETENTION_DAYS.join(', ')} days`).optional(), quietHours: quietHoursInput.optional(), updateCheck: z.boolean().optional(), allowLinkLocal: z.boolean().optional(), power: powerInput.optional() }));
  const db = getDb();
  if (p.dockerActions !== undefined) {
    setSetting(db, 'dockerActions', p.dockerActions);
    logEvent(db, 'info', 'docker', `Container actions ${p.dockerActions ? 'enabled' : 'disabled'}`);
  }
  if (p.statusTitle !== undefined) setSetting(db, 'statusTitle', p.statusTitle);
  if (p.statusDescription !== undefined) setSetting(db, 'statusDescription', p.statusDescription);
  if (p.statusNotes !== undefined) setSetting(db, 'statusNotes', p.statusNotes);
  if (p.retentionDays !== undefined && p.retentionDays !== getSetting(db, 'retentionDays')) {
    setSetting(db, 'retentionDays', p.retentionDays);
    logEvent(db, 'info', 'system', `History retention set to ${p.retentionDays} days`);
    // Prune now rather than at the next hourly sweep; after the response, so saving stays quick.
    setTimeout(() => {
      try {
        runRetention(db);
      } catch (err) {
        console.error('[labpal] retention failed', err);
      }
    }, 0);
  }
  if (p.quietHours !== undefined) {
    setSetting(db, 'quietHours', p.quietHours);
    const q = p.quietHours;
    logEvent(db, 'info', 'alert', q.enabled ? `Quiet hours set: ${q.start} to ${q.end} (${q.timeZone})` : 'Quiet hours turned off');
  }
  if (p.updateCheck !== undefined && p.updateCheck !== getSetting(db, 'updateCheck')) {
    setSetting(db, 'updateCheck', p.updateCheck);
    logEvent(db, 'info', 'system', `Release check ${p.updateCheck ? 'turned on' : 'turned off'}`);
  }
  if (p.allowLinkLocal !== undefined) {
    setSetting(db, 'allowLinkLocal', p.allowLinkLocal);
    logEvent(db, 'warn', 'system', `Link-local targets ${p.allowLinkLocal ? 'allowed' : 'blocked'} for checks and alerts`);
  }
  if (p.power !== undefined) {
    setSetting(db, 'power', p.power);
    logEvent(db, 'info', 'system', p.power.pricePerKwh === null ? 'Electricity price cleared' : `Electricity price set to ${p.power.pricePerKwh} ${p.power.currency} per kWh`);
  }
  return json({ ok: true });
});
