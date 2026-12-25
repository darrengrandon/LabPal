import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { hostStatusInfo } from '@/lib/host-status';
import { dateTime, dateTimeUTC } from '@/lib/format';
import { openDb } from '@/server/db';
import { upsertTelemetry } from '@/server/hosts/ingest';
import { hostStatus, STALE_MS } from '@/server/hosts/status';
import { listHosts } from '@/server/queries';

const baseTel = {
  cpu: 8,
  memUsed: 200,
  memTotal: 1000,
  temp: 45,
  rx: 0,
  tx: 0,
  linkUp: true,
  uptimeSec: 120,
  load: 0.1,
  disks: [],
};

describe('hostStatusInfo', () => {
  const now = Date.UTC(2026, 11, 24, 18, 0, 0);

  it('explains explicit one-shot snapshot hosts (fresh and stale)', () => {
    const seen = now - 3 * 3_600_000;
    expect(
      hostStatusInfo({ status: 'up', snapshot: true, singleSample: true, lastSeen: seen, telemetry: { ...baseTel, snapshot: true } }, now),
    ).toEqual({
      kind: 'unknown',
      badge: 'Snapshot',
      reason: 'Snapshot · Last seen 3h 0m ago (one-time pair, no live agent)',
      shortReason: 'Snapshot · 3h 0m ago',
    });
    expect(
      hostStatusInfo({ status: 'up', snapshot: true, lastSeen: now - 10_000, telemetry: { ...baseTel, snapshot: true } }, now),
    ).toMatchObject({
      kind: 'unknown',
      badge: 'Snapshot',
      reason: 'Snapshot · Last seen 10s ago (one-time pair, no live agent)',
      shortReason: 'Snapshot · 10s ago',
    });
  });

  it('treats legacy single-sample hosts calmly once past stale window', () => {
    const fresh = hostStatusInfo({ status: 'up', snapshot: false, singleSample: true, lastSeen: now - 15_000, telemetry: baseTel }, now);
    expect(fresh).toEqual({ kind: 'up', badge: 'Up', reason: null, shortReason: null });

    const stale = hostStatusInfo({ status: 'up', snapshot: false, singleSample: true, lastSeen: now - 2 * 3_600_000, telemetry: baseTel }, now);
    expect(stale).toEqual({
      kind: 'unknown',
      badge: 'Snapshot',
      reason: 'Snapshot · Last seen 2h 0m ago (single sample received, no live agent)',
      shortReason: 'Snapshot · 2h 0m ago',
    });
  });

  it('shows elapsed downtime and last-seen timestamp for down regular/agent hosts', () => {
    const seen = now - 12 * 60_000;
    expect(hostStatusInfo({ status: 'down', lastSeen: seen, telemetry: baseTel }, now, { utc: true })).toEqual({
      kind: 'down',
      badge: 'Down',
      reason: `No telemetry for 12m · Last seen ${dateTimeUTC(seen)} UTC`,
      shortReason: 'No telemetry for 12m',
    });
    expect(hostStatusInfo({ status: 'down', lastSeen: seen, telemetry: baseTel }, now, { utc: false })).toEqual({
      kind: 'down',
      badge: 'Down',
      reason: `No telemetry for 12m · Last seen ${dateTime(seen)}`,
      shortReason: 'No telemetry for 12m',
    });
  });

  it('handles hosts that have never sent telemetry and healthy/degraded hosts', () => {
    expect(hostStatusInfo({ status: 'down', lastSeen: 0, telemetry: null }, now)).toEqual({
      kind: 'down',
      badge: 'Down',
      reason: 'No telemetry received yet',
      shortReason: 'No telemetry yet',
    });
    expect(hostStatusInfo({ status: 'up', lastSeen: now - 5000, telemetry: baseTel }, now)).toEqual({
      kind: 'up',
      badge: 'Up',
      reason: null,
      shortReason: null,
    });
    expect(hostStatusInfo({ status: 'degraded', snapshot: true, lastSeen: now - 5000, telemetry: baseTel }, now)).toEqual({
      kind: 'degraded',
      badge: 'Degraded',
      reason: null,
      shortReason: null,
    });
  });
});

describe('legacy single-sample integration', () => {
  const dirs: string[] = [];
  afterEach(() => {
    for (const d of dirs.splice(0)) fs.rmSync(d, { recursive: true, force: true });
  });

  it('hostStatus keeps single-sample hosts up past STALE_MS and degrades on down monitor', () => {
    const now = 10_000_000;
    const old = now - STALE_MS - 60_000;
    expect(hostStatus(baseTel, old, [], now)).toBe('down');
    expect(hostStatus(baseTel, old, [], now, { singleSample: true })).toBe('up');
    expect(hostStatus(baseTel, old, ['down'], now, { singleSample: true })).toBe('degraded');
  });

  it('listHosts sets singleSample true after 1 push and false after a 2nd push', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'labpal-single-'));
    dirs.push(dir);
    const { db, sqlite } = openDb(path.join(dir, 't.db'));
    try {
      const payload = { hostId: 'legacy-pi', name: 'legacy-pi', archetype: 'sbc' as const, model: 'Pi 5', os: 'Debian 12', arch: 'arm64', ip: '10.0.0.50', telemetry: baseTel };
      upsertTelemetry(db, payload, 'agent', 1000);
      const afterOne = listHosts(db, 1000 + 3_600_000)[0]!;
      expect(afterOne.singleSample).toBe(true);
      expect(afterOne.snapshot).toBe(false);
      expect(afterOne.status).toBe('up');

      upsertTelemetry(db, payload, 'agent', 16_000);
      const afterTwo = listHosts(db, 16_000 + 3_600_000)[0]!;
      expect(afterTwo.singleSample).toBe(false);
      expect(afterTwo.status).toBe('down');
    } finally {
      sqlite.close();
    }
  });
});
