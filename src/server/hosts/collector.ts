import * as si from 'systeminformation';
import type { Telemetry } from '@/lib/types';
import type { IngestPayload } from '@/lib/schemas';
import { detectArchetype, hostIdFrom } from './archetype';

type Static = Omit<IngestPayload, 'telemetry' | 'witness'>;
const g = globalThis as unknown as { __labpalStatic?: Static };

async function staticInfo(): Promise<Static> {
  if (g.__labpalStatic) return g.__labpalStatic;
  const [sysR, chassisR, osR, cpuR, ifaces] = await Promise.all([
    si.system().catch(() => null),
    si.chassis().catch(() => null),
    si.osInfo().catch(() => null),
    si.cpu().catch(() => null),
    si.networkInterfaces('default').catch(() => null),
  ]);
  const sys = { manufacturer: sysR?.manufacturer ?? '', model: sysR?.model ?? '' };
  const chassis = { type: chassisR?.type ?? '' };
  const os = { hostname: osR?.hostname || 'localhost', distro: osR?.distro ?? '', release: osR?.release ?? '', arch: osR?.arch ?? process.arch };
  const cpu = { brand: cpuR?.brand ?? '' };
  const iface = Array.isArray(ifaces) ? ifaces[0] : ifaces;
  const model = [sys.manufacturer, sys.model].filter((x) => x && !/to be filled|default string|system product name/i.test(x)).join(' ').trim();
  const hostname = os.hostname || 'localhost';
  g.__labpalStatic = {
    hostId: hostIdFrom(hostname),
    name: hostname,
    archetype: detectArchetype({ manufacturer: sys.manufacturer, model: sys.model, chassisType: chassis.type, arch: os.arch, hostname }),
    model: model || cpu.brand || '',
    os: [os.distro, os.release].filter(Boolean).join(' '),
    arch: os.arch || process.arch,
    ip: (iface && 'ip4' in iface ? iface.ip4 : '') || '',
  };
  return g.__labpalStatic;
}

const IGNORED_FS = /^(tmpfs|devtmpfs|overlay|squashfs|ramfs|proc|sysfs|efivarfs|fuse\.snapfuse|nsfs|autofs)$/i;

export async function collectTelemetry(): Promise<Telemetry> {
  const [load, mem, temp, net, fs, time] = await Promise.all([
    si.currentLoad().catch(() => null),
    si.mem().catch(() => null),
    si.cpuTemperature().catch(() => null),
    si.networkStats().catch(() => []),
    si.fsSize().catch(() => []),
    si.time().catch(() => null),
  ]);
  const n = net[0];
  const seen = new Set<string>();
  const disks = fs
    .filter((d) => d.size > 0 && !IGNORED_FS.test(d.type) && !d.mount.startsWith('/snap') && !d.mount.startsWith('/boot'))
    .filter((d) => (seen.has(d.fs) ? false : (seen.add(d.fs), true)))
    .slice(0, 8)
    .map((d) => ({ mount: d.mount, used: d.used, size: d.size }));
  const t = temp?.main;
  return {
    cpu: Math.min(100, Math.max(0, load?.currentLoad ?? 0)),
    memUsed: mem ? mem.active : 0,
    memTotal: mem?.total ?? 0,
    temp: typeof t === 'number' && t > 0 ? t : null,
    rx: Math.max(0, n?.rx_sec ?? 0),
    tx: Math.max(0, n?.tx_sec ?? 0),
    linkUp: n ? n.operstate !== 'down' : false,
    uptimeSec: time?.uptime ?? 0,
    load: load?.avgLoad ?? null,
    disks,
  };
}

export async function collectPayload(): Promise<IngestPayload> {
  const [info, telemetry] = await Promise.all([staticInfo(), collectTelemetry()]);
  return { ...info, telemetry };
}
