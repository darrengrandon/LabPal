import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { ledStates, linkSpeed, liveRows, partTints } from '@/lib/hardware/live';
import { resolveProfile, type PartDef } from '@/lib/hardware/registry';
import { ingestSchema, telemetrySchema } from '@/lib/schemas';
import type { HostView, Telemetry } from '@/lib/types';
import { readHwmon } from '@/server/hosts/hwmon';

const GB = 1024 ** 3;
const telemetry: Telemetry = {
  cpu: 37.5,
  memUsed: 2 * GB,
  memTotal: 8 * GB,
  temp: 61.4,
  rx: 125_000,
  tx: 12_500,
  linkUp: true,
  uptimeSec: 3600,
  load: 1.25,
  disks: [{ mount: '/', used: 16 * GB, size: 64 * GB }],
  hw: {
    cpu: { model: 'ARM Cortex-A76', cores: 4, threads: 4, sockets: 1, ghz: 1.8, maxGhz: 2.4 },
    mem: { type: 'LPDDR4X', mhz: 4267, modules: 1 },
    nic: { iface: 'eth0', mbps: 1000 },
    fans: [{ label: 'Active Cooler', rpm: 2412 }],
    watts: 5.3,
    volts: 5.08,
  },
};
const host = (over: Partial<HostView> = {}): HostView =>
  ({ id: 'pi', name: 'pi', archetype: 'sbc', model: 'Raspberry Pi 5 Model B Rev 1.0', status: 'up', ip: '10.0.0.21', heat: 0.5, telemetry, ...over }) as HostView;
const pi = resolveProfile({ model: 'Raspberry Pi 5', archetype: 'sbc' }).profile;
const part = (id: string) => pi.parts.find((p) => p.id === id) as PartDef;
const rows = (id: string, h = host()) => Object.fromEntries(liveRows(part(id), h));

describe('liveRows', () => {
  it('CPU: model, cores, clock, load, temperature', () => {
    expect(rows('soc')).toEqual({ Model: 'ARM Cortex-A76', Cores: '4 cores, 4 threads', Clock: '1.80 GHz of 2.4 GHz', Load: '37.5 %', 'Load average': '1.25', Temperature: '61 °C' });
  });
  it('multi-socket servers say so', () => {
    const h = host({ telemetry: { ...telemetry, hw: { cpu: { model: 'Intel Xeon Gold 6230', cores: 40, threads: 80, sockets: 2, ghz: 2.9, maxGhz: 3.9 } } } });
    expect(Object.fromEntries(liveRows({ id: 'cpu', kind: 'cpu', label: 'Processors', specs: [] }, h)).Cores).toBe('2 sockets, 40 cores, 80 threads');
  });
  it('RAM: installed with type, used, free, speed', () => {
    expect(rows('ram')).toMatchObject({ Installed: '8.0 GB LPDDR4X', Used: '2.0 GB (25 %)', Free: '6.0 GB', Speed: '4267 MT/s', Modules: '1' });
  });
  it('NIC: link speed, interface, address, rates; Wi-Fi has no wired readings', () => {
    expect(rows('eth')).toEqual({ Link: 'Up, 1 Gbit/s', Interface: 'eth0', Address: '10.0.0.21', Receive: '977 Kb/s', Send: '97.7 Kb/s' });
    expect(liveRows(part('wifi'), host())).toEqual([]);
    expect(rows('eth', host({ telemetry: { ...telemetry, linkUp: false } })).Link).toBe('Down');
  });
  it('power, cooling and storage when reported; missing readings show unavailable on this host', () => {
    // Spec change (Phase 8): OS-unsupported/missing sensors render "Unavailable on this host".
    expect(rows('pmic')).toEqual({ Draw: '5.3 W', Voltage: '5.08 V' });
    expect(rows('fan')).toEqual({ 'Active Cooler': '2412 rpm' });
    expect(rows('sd')).toEqual({ '/': '16.0 GB of 64.0 GB (25 %)' });
    const bare = host({ telemetry: { ...telemetry, temp: null, hw: undefined } });
    expect(rows('fan', bare)).toEqual({ 'Fan speed': 'Unavailable on this host' });
    expect(rows('soc', bare).Temperature).toBe('Unavailable on this host');
    expect(rows('pmic', bare)).toEqual({ 'Power sensor': 'Unavailable on this host' });
    expect(liveRows(part('soc'), host({ telemetry: null }))).toEqual([]);
  });
  it('link speeds read naturally', () => {
    expect([linkSpeed(100), linkSpeed(1000), linkSpeed(2500), linkSpeed(10_000), linkSpeed(null)]).toEqual(['100 Mbit/s', '1 Gbit/s', '2.5 Gbit/s', '10 Gbit/s', null]);
  });
});

describe('tints and LEDs', () => {
  it('only CPU parts are tinted, by heat', () => {
    expect(partTints(pi, host({ heat: 0.5 }))).toEqual({ soc: 0.3 });
    expect(partTints(pi, host({ heat: 0 }))).toEqual({});
  });
  it('LEDs follow status, link and traffic; switch ports light per linked host', () => {
    const led = ledStates(host(), 3);
    expect([led('pmic', 'power', 0), led('eth', 'link', 0), led('sd', 'activity', 0)]).toEqual(['on', 'on', 'on']);
    expect([led('ports', 'link', 2), led('ports', 'link', 3)]).toEqual(['on', 'off']);
    expect(ledStates(host({ status: 'degraded' }), 0)('x', 'status', 0)).toBe('warn');
    const down = ledStates(host({ status: 'down' }), 3);
    expect([down('pmic', 'power', 0), down('eth', 'link', 0)]).toEqual(['down', 'off']);
    const idle = ledStates(host({ telemetry: { ...telemetry, rx: 0, tx: 0 } }), 0);
    expect(idle('sd', 'activity', 0)).toBe('off');
  });
});

describe('telemetry schema compatibility', () => {
  const base = { hostId: 'pi', name: 'pi', archetype: 'sbc', telemetry: { ...telemetry, hw: undefined } };
  it('payloads from older agents (no hw) still validate', () => {
    expect(ingestSchema.safeParse(base).success).toBe(true);
  });
  it('hw validates and unknown keys are dropped, not rejected', () => {
    const parsed = telemetrySchema.parse({ ...telemetry, hw: { ...telemetry.hw, gpuTemp: 60 }, future: 1 });
    expect(parsed.hw?.cpu?.model).toBe('ARM Cortex-A76');
    expect(parsed).not.toHaveProperty('future');
    expect(parsed.hw).not.toHaveProperty('gpuTemp');
  });
  it('hw values are bounded', () => {
    expect(telemetrySchema.safeParse({ ...telemetry, hw: { fans: Array.from({ length: 17 }, () => ({ label: 'f', rpm: 1 })) } }).success).toBe(false);
    expect(telemetrySchema.safeParse({ ...telemetry, hw: { cpu: { ...telemetry.hw!.cpu!, model: 'x'.repeat(121) } } }).success).toBe(false);
  });
});

describe('readHwmon', () => {
  const root = mkdtempSync(path.join(tmpdir(), 'labpal-hwmon-'));
  afterAll(() => rmSync(root, { recursive: true, force: true }));
  const dev = (name: string, files: Record<string, string>) => {
    const dir = path.join(root, name);
    mkdirSync(dir);
    for (const [f, v] of Object.entries(files)) writeFileSync(path.join(dir, f), `${v}\n`);
  };
  dev('hwmon0', { name: 'cpu_thermal', temp1_input: '51000' });
  dev('hwmon2', { name: 'pwmfan', fan1_input: '2412' });
  dev('hwmon10', { name: 'ina219', power1_input: '5300000', in1_input: '5080', in1_label: 'VIN' });
  dev('hwmon3', { name: 'nct6775', fan1_input: '820', fan1_label: 'CPU fan', fan2_input: 'garbage' });

  it('reads fans (with labels), power in watts and labelled supply voltage', async () => {
    const r = await readHwmon(root);
    expect(r.fans).toEqual([{ label: 'pwmfan fan 1', rpm: 2412 }, { label: 'CPU fan', rpm: 820 }]);
    expect(r.watts).toBe(5.3);
    expect(r.volts).toBe(5.08);
  });
  it('reads chip temperatures with the driver name, in °C', async () => {
    const r = await readHwmon(root);
    expect(r.temps).toEqual([{ chip: 'cpu_thermal', label: '', c: 51 }]);
  });
  it('a missing hwmon tree yields nothing, not an error', async () => {
    expect(await readHwmon(path.join(root, 'nope'))).toEqual({ fans: [], temps: [], watts: null, volts: null });
  });
});
