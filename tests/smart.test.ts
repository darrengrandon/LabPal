import { describe, expect, it, vi } from 'vitest';
import { parseSmartctl } from '@/lib/hardware/smart';
import { readSmart, type Runner } from '@/server/hosts/smart';

// Captured on the dev box as an unprivileged user (smartctl 7.5).
const DENIED = { json_format_version: [1, 0], smartctl: { version: [7, 5], messages: [{ string: 'Smartctl open device: /dev/nvme0n1 failed: Permission denied', severity: 'error' }], exit_status: 2 } };

const NVME = {
  smartctl: { exit_status: 0 },
  smart_status: { passed: true, nvme: { value: 0 } },
  temperature: { current: 38 },
  power_cycle_count: 412,
  power_on_time: { hours: 9120 },
  nvme_smart_health_information_log: { critical_warning: 0, temperature: 38, available_spare: 100, percentage_used: 3, media_errors: 0, power_cycles: 412, power_on_hours: 9120 },
};

const HDD = {
  smartctl: { exit_status: 0 },
  smart_status: { passed: true },
  temperature: { current: 36 },
  power_on_time: { hours: 21877 },
  power_cycle_count: 58,
  ata_smart_attributes: {
    table: [
      { id: 5, name: 'Reallocated_Sector_Ct', raw: { value: 0 } },
      { id: 9, name: 'Power_On_Hours', raw: { value: 21877 } },
      { id: 197, name: 'Current_Pending_Sector', raw: { value: 2 } },
      { id: 198, name: 'Offline_Uncorrectable', raw: { value: 0 } },
    ],
  },
};

const runner = (code: number, stdout: unknown, missing = false) => vi.fn<Runner>(async () => ({ code, stdout: typeof stdout === 'string' ? stdout : JSON.stringify(stdout), missing }));

describe('parseSmartctl', () => {
  it('NVMe health log', () => {
    expect(parseSmartctl(NVME, 0)).toEqual({ available: true, passed: true, temp: 38, hours: 9120, cycles: 412, wear: 3, spare: 100, reallocated: null, pending: null, uncorrectable: null, mediaErrors: 0 });
  });
  it('ATA attributes', () => {
    expect(parseSmartctl(HDD, 0)).toMatchObject({ available: true, passed: true, temp: 36, hours: 21877, reallocated: 0, pending: 2, uncorrectable: 0, wear: null });
  });
  it('exit bit 3 means the disk says it is failing', () => {
    expect(parseSmartctl({ ...HDD, smart_status: { passed: false } }, 8)).toMatchObject({ available: true, passed: false });
    expect(parseSmartctl(HDD, 8)).toMatchObject({ passed: false });
  });
  it('permission denied, USB bridges and empty answers are reasons, not errors', () => {
    expect(parseSmartctl(DENIED, 2)).toEqual({ available: false, reason: 'permission' });
    expect(parseSmartctl({ smartctl: { messages: [{ string: '/dev/sdb: Unknown USB bridge [0x0bda:0x9210]' }] } }, 1)).toEqual({ available: false, reason: 'unsupported' });
    expect(parseSmartctl({ smartctl: { exit_status: 0 } }, 0)).toEqual({ available: false, reason: 'unsupported' });
    expect(parseSmartctl({ smartctl: { messages: [{ string: 'something else' }] } }, 2)).toEqual({ available: false, reason: 'error' });
    expect(parseSmartctl(null, 0)).toEqual({ available: false, reason: 'unsupported' });
  });
  it('ignores junk values', () => {
    expect(parseSmartctl({ smart_status: { passed: true }, temperature: { current: -1 }, power_on_time: { hours: 'x' } }, 0)).toMatchObject({ temp: null, hours: null });
  });
});

describe('readSmart', () => {
  it('runs smartctl with fixed arguments and the device last, without a shell', async () => {
    const run = runner(0, NVME);
    expect(await readSmart('/dev/nvme0n1', run)).toMatchObject({ available: true, wear: 3 });
    expect(run).toHaveBeenCalledWith('smartctl', ['--json=c', '--info', '--health', '--attributes', '--nocheck=standby', '/dev/nvme0n1']);
  });
  it('refuses anything that is not /dev/<name> before running', async () => {
    for (const bad of ['/dev/../etc/passwd', '/etc/passwd', '-a', '/dev/sda;reboot', '/dev/sda --scan', '/dev/', 'nvme0n1', '/dev/sd a', '/dev/\u0000sda']) {
      const run = runner(0, NVME);
      expect(await readSmart(bad, run), bad).toEqual({ available: false, reason: 'error' });
      expect(run).not.toHaveBeenCalled();
    }
  });
  it('smartmontools not installed', async () => {
    expect(await readSmart('/dev/sda', runner(2, '', true))).toEqual({ available: false, reason: 'missing' });
  });
  it('permission denied from the real tool output', async () => {
    expect(await readSmart('/dev/nvme0n1', runner(2, DENIED))).toEqual({ available: false, reason: 'permission' });
  });
  it('non-JSON output (very old smartctl) is an error or permission, never a throw', async () => {
    expect(await readSmart('/dev/sda', runner(1, 'smartctl: unrecognized option'))).toEqual({ available: false, reason: 'error' });
    expect(await readSmart('/dev/sda', runner(2, ''))).toEqual({ available: false, reason: 'permission' });
  });
  it('the real runner never throws, even for a binary that does not exist', async () => {
    const { execRunner } = await import('@/server/hosts/smart');
    const r = await execRunner('labpal-no-such-binary', []);
    expect(r).toMatchObject({ missing: true });
  });
});

describe('withHealth', () => {
  it('a smartctl verdict decides the state; unavailable keeps what systeminformation said', async () => {
    const { withHealth } = await import('@/lib/hardware/storage');
    const d = { name: 'sda', device: '/dev/sda', kind: 'hdd' as const, interface: 'SATA', model: 'x', brand: null, serial: null, size: 1, removable: false, temp: null, smart: 'unknown' as const, raid: null, partitions: [] };
    expect(withHealth(d, parseSmartctl(HDD, 0))).toMatchObject({ smart: 'ok', temp: 36 });
    expect(withHealth(d, parseSmartctl(HDD, 8))).toMatchObject({ smart: 'failing' });
    expect(withHealth({ ...d, temp: 40 }, parseSmartctl(HDD, 0)).temp).toBe(40);
    expect(withHealth(d, { available: false, reason: 'missing' })).toMatchObject({ smart: 'unknown', health: { available: false, reason: 'missing' } });
  });
  it('the ingest schema accepts both health shapes', async () => {
    const { telemetrySchema } = await import('@/lib/schemas');
    const base = { cpu: 1, memUsed: 1, memTotal: 2, temp: null, rx: 0, tx: 0, linkUp: true, uptimeSec: 1, load: null, disks: [] };
    const drive = (health: unknown) => ({ name: 'sda', device: '/dev/sda', kind: 'hdd', interface: 'SATA', model: 'x', brand: null, serial: null, size: 1, removable: false, temp: null, smart: 'ok', raid: null, partitions: [], health });
    const ok = (health: unknown) => telemetrySchema.safeParse({ ...base, storage: { drives: [drive(health)], arrays: [] } }).success;
    expect(ok(parseSmartctl(NVME, 0))).toBe(true);
    expect(ok({ available: false, reason: 'permission' })).toBe(true);
    expect(ok({ available: false, reason: 'because' })).toBe(false);
    expect(ok({ available: true })).toBe(false);
  });
});
