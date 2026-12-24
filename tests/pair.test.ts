import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { openDb, type DB } from '@/server/db';
import { consumePairToken, createPairToken, findValidPairToken, getPairStatus, PAIR_TTL_MS } from '@/server/discovery/pair';
import { renderPosixPairScript, renderPowerShellPairScript } from '@/server/discovery/scripts';
import { upsertTelemetry } from '@/server/hosts/ingest';
import { detectArchetype } from '@/server/hosts/archetype';
import { chassisTypeName } from '@/server/hosts/hostfs';
import { ingestSchema } from '@/lib/schemas';

describe('pairing tokens', () => {
  let dir: string;
  let db: DB;
  let close: () => void;

  beforeEach(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'labpal-pair-'));
    const o = openDb(path.join(dir, 't.db'));
    db = o.db;
    close = () => o.sqlite.close();
  });

  afterEach(() => {
    close();
    fs.rmSync(dir, { recursive: true, force: true });
  });

  it('issues 10-minute single-use tokens, tracks waiting/connected/expired states', () => {
    const t0 = 1_000_000;
    const { id, token, expiresAt } = createPairToken(db, { label: 'pi-garage', targetIp: '10.0.0.45' }, t0);
    expect(expiresAt).toBe(t0 + PAIR_TTL_MS);
    expect(PAIR_TTL_MS).toBe(10 * 60_000);
    expect(findValidPairToken(db, token, t0)).not.toBeNull();
    expect(findValidPairToken(db, 'short', t0)).toBeNull();
    expect(getPairStatus(db, id, t0)).toMatchObject({ status: 'waiting', hostId: null, host: null });

    // Expired
    expect(findValidPairToken(db, token, expiresAt)).toBeNull();
    expect(getPairStatus(db, id, expiresAt)).toMatchObject({ status: 'expired' });

    // Consume once, reject second attempt
    expect(consumePairToken(db, token, 'pi-garage', t0 + 5000)).toBe(true);
    expect(consumePairToken(db, token, 'pi-garage', t0 + 6000)).toBe(false);
    expect(findValidPairToken(db, token, t0 + 6000)).toBeNull();

    // Upsert host so connected status includes host details
    upsertTelemetry(
      db,
      {
        hostId: 'pi-garage',
        name: 'pi-garage',
        archetype: 'sbc',
        model: 'Raspberry Pi 5 Model B Rev 1.0',
        os: 'Debian 12',
        arch: 'arm64',
        ip: '10.0.0.45',
        telemetry: { cpu: 5, memUsed: 100, memTotal: 1000, temp: 44, rx: 0, tx: 0, linkUp: true, uptimeSec: 60, load: 0.1, disks: [] },
      },
      'agent',
      t0 + 7000,
    );
    expect(getPairStatus(db, id, t0 + 8000)).toMatchObject({
      status: 'connected',
      hostId: 'pi-garage',
      host: { id: 'pi-garage', name: 'pi-garage', archetype: 'sbc', ip: '10.0.0.45' },
    });
    expect(getPairStatus(db, 'no-such-id', t0)).toBeNull();
  });

  it('ingestSchema supports archetype: auto with chassisType for paired hosts', () => {
    const parsed = ingestSchema.parse({
      hostId: 'optiplex-box',
      name: 'optiplex-box',
      chassisType: '35',
      model: 'Dell Inc. OptiPlex 3060',
      os: 'Ubuntu 24.04',
      arch: 'x86_64',
      ip: '10.0.0.55',
      telemetry: { cpu: 0, memUsed: 100, memTotal: 1000, temp: null, rx: 0, tx: 0, linkUp: true, uptimeSec: 120, load: null, disks: [] },
    });
    expect(parsed.archetype).toBe('auto');
    expect(detectArchetype({ model: parsed.model, chassisType: chassisTypeName(parsed.chassisType), arch: parsed.arch, hostname: parsed.name })).toBe('minipc');
  });
});

describe('pairing script renderers', () => {
  const token = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ012345';

  it('renders a valid POSIX shell script with real hardware probes and safe escaping', () => {
    const script = renderPosixPairScript({ serverUrl: 'http://10.0.0.10:3000', token });
    expect(script).toContain('#!/bin/sh');
    expect(script).toContain('/api/ingest');
    expect(script).toContain(`Authorization: Bearer $AUTH_KEY`);
    expect(script).toContain(token);
    expect(script).toContain('/sys/class/dmi/id/sys_vendor');
    expect(script).toContain('/proc/meminfo');
    expect(script).toContain('peer.mjs');
    // Verify shell syntax directly with `sh -n`.
    execFileSync('sh', ['-n'], { input: script });
  });

  it('renders a PowerShell script targeting Windows CIM classes', () => {
    const ps = renderPowerShellPairScript({ serverUrl: 'https://labpal.local:3000', token });
    expect(ps).toContain('Get-CimInstance Win32_ComputerSystem');
    expect(ps).toContain('Get-CimInstance Win32_SystemEnclosure');
    expect(ps).toContain('Invoke-RestMethod');
    expect(ps).toContain('/api/ingest');
    expect(ps).toContain(token);
  });

  it('rejects unsafe serverUrl or token values to prevent command injection', () => {
    expect(() => renderPosixPairScript({ serverUrl: 'http://x;id', token })).toThrow();
    expect(() => renderPosixPairScript({ serverUrl: 'http://10.0.0.1:3000', token: 'bad token' })).toThrow();
    expect(() => renderPowerShellPairScript({ serverUrl: "http://x';rm", token })).toThrow();
  });
});
