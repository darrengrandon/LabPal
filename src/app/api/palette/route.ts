import { asc } from 'drizzle-orm';
import { api, json } from '@/server/api';
import { getDb } from '@/server/db';
import { hosts, monitors } from '@/server/db/schema';
import { hostStatus } from '@/server/hosts/status';
import { describeTarget } from '@/server/monitor/checks';
import { parseJson } from '@/server/queries';
import type { MonitorStatus, Telemetry } from '@/lib/types';

/** Lightweight lists for the command palette: names, targets and status only. */
export const GET = api(async () => {
  const db = getDb();
  const now = Date.now();
  const mons = db
    .select({ id: monitors.id, name: monitors.name, type: monitors.type, config: monitors.config, status: monitors.status, enabled: monitors.enabled, hostId: monitors.hostId })
    .from(monitors)
    .orderBy(asc(monitors.name))
    .all();
  const hostRows = db
    .select({ id: hosts.id, name: hosts.name, ip: hosts.ip, model: hosts.model, telemetry: hosts.telemetry, lastSeen: hosts.lastSeen })
    .from(hosts)
    .orderBy(asc(hosts.name))
    .all();
  return json({
    hosts: hostRows.map((h) => ({
      id: h.id,
      name: h.name,
      ip: h.ip,
      model: h.model,
      status: hostStatus(
        parseJson<Telemetry | null>(h.telemetry, null),
        h.lastSeen,
        mons.filter((m) => m.hostId === h.id).map((m) => m.status as MonitorStatus),
        now,
      ),
    })),
    monitors: mons.map((m) => ({
      id: m.id,
      name: m.name,
      target: describeTarget(m.type, parseJson(m.config, {})),
      status: m.enabled ? m.status : 'paused',
    })),
  });
});
