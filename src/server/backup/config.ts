import 'server-only';
import { and, asc, eq } from 'drizzle-orm';
import { z } from 'zod';
import type { DB } from '../db';
import { channels, hosts, maintenance, monitorChannels, monitors, racks } from '../db/schema';
import { getSetting, setSetting } from '../db/settings';
import { isRetentionDays } from '../retention';
import { saveMonitor } from '../monitor/crud';
import { parseIds } from '../monitor/maintenance';
import { monitorQuietOf, parseJson } from '../queries';
import { archetypeSchema, bayLayoutSchema, channelInput, maintenanceInput, monitorInput, quietHoursInput, rackInput } from '@/lib/schemas';
import { switchProfileById } from '@/lib/hardware/catalog/network';

/**
 * Configuration file: everything a person set up, none of the history (heartbeats, incidents,
 * events, metrics). Alert channel configs are included in full (webhook URLs, bot tokens):
 * the file is as sensitive as those credentials.
 */
export const CONFIG_FORMAT = 'labpal-config';
export const CONFIG_VERSION = 1;

const ref = z.string().min(1).max(64);
const configFile = z.object({
  format: z.literal(CONFIG_FORMAT),
  version: z.literal(CONFIG_VERSION),
  exportedAt: z.string().optional(),
  settings: z.object({ statusTitle: z.string().optional(), statusDescription: z.string().optional(), statusNotes: z.string().optional(), retentionDays: z.number().optional(), quietHours: z.unknown().optional() }).default({}),
  channels: z
    .array(z.object({ ref, name: z.string(), type: z.string(), config: z.record(z.string(), z.unknown()), enabled: z.boolean().default(true) }))
    .max(500)
    .default([]),
  monitors: z
    .array(
      z.object({
        name: z.string(),
        type: z.string(),
        config: z.record(z.string(), z.unknown()),
        intervalSec: z.number().optional(),
        timeoutMs: z.number().optional(),
        retries: z.number().optional(),
        hostId: z.string().nullable().optional(),
        isPublic: z.boolean().optional(),
        enabled: z.boolean().optional(),
        channels: z.array(ref).max(50).default([]),
        quiet: z.unknown().optional(),
        renotifyMin: z.number().optional(),
      }),
    )
    .max(5000)
    .default([]),
  racks: z
    .array(z.object({ id: z.string().regex(/^[A-Za-z0-9_-]{1,64}$/), name: z.string(), width: z.enum(['10', '19']), units: z.number() }))
    .max(100)
    .default([]),
  hosts: z
    .array(
      z.object({
        id: z.string().max(64),
        name: z.string().max(80).optional(),
        archetype: archetypeSchema.optional(),
        rackId: z.string().max(64).nullable().optional(),
        rackU: z.number().int().min(1).max(52).nullable().optional(),
        bayLayout: bayLayoutSchema.nullable().optional(),
        switchModel: z.string().max(64).nullable().optional(),
      }),
    )
    .max(500)
    .default([]),
  maintenance: z
    .array(z.object({ title: z.string(), startsAt: z.number(), endsAt: z.number(), monitors: z.array(z.string()).max(500).default([]) }))
    .max(1000)
    .default([]),
});
export type ConfigFile = z.input<typeof configFile>;

export type ImportSkip = { kind: 'monitor' | 'channel' | 'rack' | 'host' | 'maintenance' | 'notification'; name: string; reason: string };
export type ImportSummary = {
  source: 'labpal' | 'uptime-kuma';
  dryRun: boolean;
  created: { monitors: number; channels: number; racks: number; maintenance: number };
  updated: { hosts: number; racks: number; settings: number };
  skipped: ImportSkip[];
};

export function exportConfig(db: DB, now = Date.now()) {
  const chans = db.select().from(channels).orderBy(asc(channels.id)).all();
  const links = db.select().from(monitorChannels).all();
  const mons = db.select().from(monitors).orderBy(asc(monitors.name)).all();
  const nameById = new Map(mons.map((m) => [m.id, m.name]));
  return {
    format: CONFIG_FORMAT,
    version: CONFIG_VERSION,
    exportedAt: new Date(now).toISOString(),
    settings: { statusTitle: getSetting(db, 'statusTitle'), statusDescription: getSetting(db, 'statusDescription'), statusNotes: getSetting(db, 'statusNotes'), retentionDays: getSetting(db, 'retentionDays'), quietHours: getSetting(db, 'quietHours') },
    channels: chans.map((c) => ({ ref: `c${c.id}`, name: c.name, type: c.type, config: parseJson<Record<string, unknown>>(c.config, {}), enabled: c.enabled })),
    monitors: mons.map((m) => ({
      name: m.name,
      type: m.type,
      config: parseJson<Record<string, unknown>>(m.config, {}),
      intervalSec: m.intervalSec,
      timeoutMs: m.timeoutMs,
      retries: m.retries,
      hostId: m.hostId,
      isPublic: m.isPublic,
      enabled: m.enabled,
      channels: links.filter((l) => l.monitorId === m.id).map((l) => `c${l.channelId}`),
      quiet: monitorQuietOf(m),
      renotifyMin: m.renotifyMin,
    })),
    racks: db.select().from(racks).orderBy(asc(racks.name)).all(),
    hosts: db.select({ id: hosts.id, name: hosts.name, archetype: hosts.archetype, rackId: hosts.rackId, rackU: hosts.rackU, bayLayout: hosts.bayLayout, switchModel: hosts.switchModel }).from(hosts).orderBy(asc(hosts.name)).all(),
    maintenance: db
      .select()
      .from(maintenance)
      .orderBy(asc(maintenance.startsAt))
      .all()
      .map((w) => ({ title: w.title, startsAt: w.startsAt, endsAt: w.endsAt, monitors: parseIds(w.monitorIds).map((id) => nameById.get(id)).filter((n): n is string => !!n) })),
  };
}

const firstIssue = (e: z.ZodError) => {
  const i = e.issues[0];
  if (!i) return 'invalid';
  const where = i.path.filter((p) => p !== 'config').join('.');
  return where ? `${where}: ${i.message}` : i.message;
};

class Rollback extends Error {}

/** Throws a ZodError if the file itself is not a LabPal config file. */
export function parseConfigFile(raw: unknown) {
  return configFile.parse(raw);
}

/**
 * Merges a config file into the database. Never deletes: existing monitors and channels with
 * the same name and type are kept and reused, racks with the same id are updated.
 * With `dryRun`, everything runs inside a transaction that is rolled back.
 */
export function importConfig(db: DB, raw: unknown, opts: { dryRun?: boolean; source?: ImportSummary['source']; skipped?: ImportSkip[] } = {}): ImportSummary {
  const file = parseConfigFile(raw);
  const summary: ImportSummary = {
    source: opts.source ?? 'labpal',
    dryRun: !!opts.dryRun,
    created: { monitors: 0, channels: 0, racks: 0, maintenance: 0 },
    updated: { hosts: 0, racks: 0, settings: 0 },
    skipped: [...(opts.skipped ?? [])],
  };
  try {
    db.transaction((tx) => {
      // Drizzle's transaction type lacks `$client`; the query API the helpers use is the same.
      const t = tx as unknown as DB;
      // Channels: ref → id (new or existing with the same name and type).
      const chanIds = new Map<string, number>();
      for (const c of file.channels) {
        const parsed = channelInput.safeParse({ name: c.name, type: c.type, config: c.config, enabled: c.enabled });
        if (!parsed.success) {
          summary.skipped.push({ kind: 'channel', name: c.name || c.ref, reason: firstIssue(parsed.error) });
          continue;
        }
        const p = parsed.data;
        const existing = t.select({ id: channels.id }).from(channels).where(and(eq(channels.name, p.name), eq(channels.type, p.type))).get();
        if (existing) {
          chanIds.set(c.ref, existing.id);
          summary.skipped.push({ kind: 'channel', name: p.name, reason: 'already exists; monitors are linked to it' });
          continue;
        }
        const row = t.insert(channels).values({ name: p.name, type: p.type, config: JSON.stringify(p.config), enabled: p.enabled, createdAt: Date.now() }).returning({ id: channels.id }).get();
        chanIds.set(c.ref, row.id);
        summary.created.channels++;
      }

      // Racks before hosts (placement refers to them).
      for (const r of file.racks) {
        const parsed = rackInput.safeParse(r);
        if (!parsed.success) {
          summary.skipped.push({ kind: 'rack', name: r.name || r.id, reason: firstIssue(parsed.error) });
          continue;
        }
        const exists = t.select({ id: racks.id }).from(racks).where(eq(racks.id, r.id)).get();
        if (exists) {
          t.update(racks).set(parsed.data).where(eq(racks.id, r.id)).run();
          summary.updated.racks++;
        } else {
          t.insert(racks).values({ id: r.id, ...parsed.data }).run();
          summary.created.racks++;
        }
      }

      const hostIds = new Set(t.select({ id: hosts.id }).from(hosts).all().map((h) => h.id));
      for (const h of file.hosts) {
        if (!hostIds.has(h.id)) {
          summary.skipped.push({ kind: 'host', name: h.name ?? h.id, reason: 'not on this install yet; placement applies once it reports' });
          continue;
        }
        const rackOk = !h.rackId || t.select({ id: racks.id }).from(racks).where(eq(racks.id, h.rackId)).get();
        const switchModel = h.switchModel === undefined ? undefined : h.switchModel && switchProfileById(h.switchModel) ? h.switchModel : null;
        const set = {
          ...(h.name ? { name: h.name } : {}),
          ...(h.archetype ? { archetype: h.archetype } : {}),
          rackId: rackOk ? (h.rackId ?? null) : null,
          rackU: rackOk ? (h.rackU ?? null) : null,
          ...(h.bayLayout !== undefined ? { bayLayout: h.bayLayout } : {}),
          ...(switchModel !== undefined ? { switchModel } : {}),
        };
        t.update(hosts).set(set).where(eq(hosts.id, h.id)).run();
        summary.updated.hosts++;
      }

      const monitorIdByName = new Map(t.select({ id: monitors.id, name: monitors.name }).from(monitors).all().map((m) => [m.name, m.id]));
      for (const m of file.monitors) {
        const parsed = monitorInput.safeParse({
          name: m.name,
          type: m.type,
          config: m.config,
          intervalSec: m.intervalSec,
          timeoutMs: m.timeoutMs,
          retries: m.retries,
          hostId: m.hostId && hostIds.has(m.hostId) ? m.hostId : null,
          isPublic: m.isPublic,
          enabled: m.enabled,
          channelIds: m.channels.map((r) => chanIds.get(r)).filter((id): id is number => id !== undefined),
          quiet: m.quiet,
          renotifyMin: m.renotifyMin,
        });
        if (!parsed.success) {
          summary.skipped.push({ kind: 'monitor', name: m.name || '(unnamed)', reason: firstIssue(parsed.error) });
          continue;
        }
        const dup = t.select({ id: monitors.id }).from(monitors).where(and(eq(monitors.name, parsed.data.name), eq(monitors.type, parsed.data.type))).get();
        if (dup) {
          summary.skipped.push({ kind: 'monitor', name: parsed.data.name, reason: `a ${parsed.data.type} monitor with this name exists` });
          continue;
        }
        monitorIdByName.set(parsed.data.name, saveMonitor(t, parsed.data));
        summary.created.monitors++;
      }

      for (const w of file.maintenance) {
        const ids = w.monitors.map((n) => monitorIdByName.get(n)).filter((id): id is number => id !== undefined);
        const parsed = maintenanceInput.safeParse({ title: w.title, startsAt: w.startsAt, endsAt: w.endsAt, monitorIds: ids });
        if (!parsed.success) {
          summary.skipped.push({ kind: 'maintenance', name: w.title || '(untitled)', reason: firstIssue(parsed.error) });
          continue;
        }
        if (w.monitors.length && !ids.length) {
          summary.skipped.push({ kind: 'maintenance', name: w.title, reason: 'none of its monitors exist here' });
          continue;
        }
        const dup = t.select({ id: maintenance.id }).from(maintenance).where(and(eq(maintenance.title, parsed.data.title), eq(maintenance.startsAt, parsed.data.startsAt))).get();
        if (dup) {
          summary.skipped.push({ kind: 'maintenance', name: parsed.data.title, reason: 'already scheduled' });
          continue;
        }
        t.insert(maintenance).values({ ...parsed.data, monitorIds: JSON.stringify(parsed.data.monitorIds), createdAt: Date.now() }).run();
        summary.created.maintenance++;
      }

      const title = file.settings.statusTitle?.trim();
      if (title && title.length <= 80) {
        setSetting(t, 'statusTitle', title);
        summary.updated.settings++;
      }
      const description = file.settings.statusDescription?.trim();
      if (description !== undefined && description.length <= 500) {
        setSetting(t, 'statusDescription', description);
        summary.updated.settings++;
      }
      // A retention outside the choices is ignored (the importer never invents one).
      const keep = file.settings.retentionDays;
      if (isRetentionDays(keep) && keep !== getSetting(t, 'retentionDays')) {
        setSetting(t, 'retentionDays', keep);
        summary.updated.settings++;
      }
      const quiet = quietHoursInput.safeParse(file.settings.quietHours);
      if (quiet.success && JSON.stringify(quiet.data) !== JSON.stringify(getSetting(t, 'quietHours'))) {
        setSetting(t, 'quietHours', quiet.data);
        summary.updated.settings++;
      }
      const notes = file.settings.statusNotes?.trim();
      if (notes !== undefined && notes.length <= 1000) {
        setSetting(t, 'statusNotes', notes);
        summary.updated.settings++;
      }

      if (opts.dryRun) throw new Rollback();
    });
  } catch (e) {
    if (!(e instanceof Rollback)) throw e;
  }
  return summary;
}
