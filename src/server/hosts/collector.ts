import 'server-only';
import { shared } from '@/server/global';
import { bounded } from '@/lib/timeout';
import * as si from 'systeminformation';
import type { HardwareTelemetry, Telemetry } from '@/lib/types';
import type { IngestPayload } from '@/lib/schemas';
import { cleanDmi, detectArchetype, hostIdFrom, systemModel } from './archetype';
import { readDmi, readHostName } from './hostfs';
import { pickCpuTemp, readHwmon } from './hwmon';
import { readPci, readUsb } from './pci';
import { readStorage } from './storage';
import { readPeripherals } from './peripherals';

type Static = Omit<IngestPayload, 'telemetry' | 'witness'>;
type StaticHw = Pick<HardwareTelemetry, 'cpu' | 'mem' | 'nic' | 'gpus' | 'pci'>;
const slot = shared('hostFacts', (): { info?: Static; hw?: StaticHw } => ({}));

/** Per-call budgets: a hung mount or sensor must not stall telemetry (see tests/telemetry-timeouts). */
const SOURCE_MS = 5000;
const STORAGE_MS = 10_000;

const clean = (s: string | undefined) => (s ?? '').replace(/\s+/g, ' ').trim();

/** CPU, memory and NIC facts that do not change while running; read once. */
async function staticHardware(): Promise<StaticHw> {
  if (slot.hw) return slot.hw;
  const [cpu, layout, ifaces, graphics, pci] = await Promise.all([bounded(si.cpu(), SOURCE_MS, null), bounded(si.memLayout(), SOURCE_MS, []), bounded(si.networkInterfaces('default'), SOURCE_MS, null), bounded(si.graphics(), SOURCE_MS, null), bounded(readPci(), SOURCE_MS, [])]);
  const iface = Array.isArray(ifaces) ? ifaces[0] : ifaces;
  const modules = layout.filter((m) => m.size > 0);
  const typed = modules.find((m) => m.type && !/unknown|other/i.test(m.type));
  const hw: StaticHw = {};
  if (cpu)
    hw.cpu = {
      model: clean(`${cpu.manufacturer} ${cpu.brand}`).slice(0, 120),
      cores: cpu.physicalCores || cpu.cores || 0,
      threads: cpu.cores || 0,
      sockets: cpu.processors || null,
      ghz: null,
      maxGhz: cpu.speedMax || cpu.speed || null,
    };
  if (modules.length) {
    const named = modules.find((m) => m.partNum && !/unknown|not specified/i.test(m.partNum));
    hw.mem = { type: typed?.type?.slice(0, 32) ?? null, mhz: modules.find((m) => m.clockSpeed)?.clockSpeed ?? null, modules: modules.length, vendor: named?.manufacturer?.slice(0, 64) || null, part: named?.partNum?.trim().slice(0, 64) || null };
  }
  if (graphics) hw.gpus = graphics.controllers.slice(0, 8).map((c) => ({ vendor: clean(c.vendor).slice(0, 120), subVendor: clean(c.subVendor).slice(0, 120), model: clean(c.model).slice(0, 160), vramMb: typeof c.vram === 'number' && c.vram > 0 && !c.vramDynamic ? Math.round(c.vram) : null }));
  if (pci.length) hw.pci = pci;
  if (iface && 'iface' in iface) hw.nic = { iface: iface.iface.slice(0, 32), mbps: typeof iface.speed === 'number' && iface.speed > 0 ? iface.speed : null };
  if (cpu) slot.hw = hw; // a timed-out read is retried next time
  return hw;
}

async function hardware(): Promise<HardwareTelemetry> {
  // USB is re-read each time: an accelerator can be plugged in while running.
  const [base, speed, mon, usb] = await Promise.all([staticHardware(), bounded(si.cpuCurrentSpeed(), SOURCE_MS, null), readHwmon(), bounded(readUsb(), SOURCE_MS, [])]);
  const hw: HardwareTelemetry = { ...base };
  if (hw.cpu) hw.cpu = { ...hw.cpu, ghz: speed?.avg || null };
  if (mon.fans.length) hw.fans = mon.fans;
  if (mon.temps.length) hw.temps = mon.temps;
  if (usb.length) hw.usb = usb;
  if (mon.watts !== null) hw.watts = mon.watts;
  if (mon.volts !== null) hw.volts = mon.volts;
  return hw;
}

async function staticInfo(): Promise<Static> {
  if (slot.info) return slot.info;
  const [hostName, dmi, sysR, chassisR, osR, cpuR, ifaces] = await Promise.all([
    bounded(readHostName(), SOURCE_MS, null),
    bounded(readDmi(), SOURCE_MS, null),
    bounded(si.system(), SOURCE_MS, null),
    bounded(si.chassis(), SOURCE_MS, null),
    bounded(si.osInfo(), SOURCE_MS, null),
    bounded(si.cpu(), SOURCE_MS, null),
    bounded(si.networkInterfaces('default'), SOURCE_MS, null),
  ]);
  const sys = {
    manufacturer: cleanDmi(dmi?.manufacturer) || cleanDmi(sysR?.manufacturer),
    model: cleanDmi(dmi?.model) || cleanDmi(sysR?.model),
    version: cleanDmi(dmi?.version) || cleanDmi(sysR?.version),
    boardName: cleanDmi(dmi?.boardName),
  };
  const chassisType = dmi?.chassisType || chassisR?.type || '';
  const os = { hostname: hostName || osR?.hostname || 'localhost', distro: osR?.distro ?? '', release: osR?.release ?? '', arch: osR?.arch ?? process.arch };
  const cpu = { brand: cpuR?.brand ?? '' };
  const iface = Array.isArray(ifaces) ? ifaces[0] : ifaces;
  const model = systemModel(sys);
  const hostname = os.hostname || 'localhost';
  const info: Static = {
    hostId: hostIdFrom(hostname),
    name: hostname,
    archetype: detectArchetype({ manufacturer: sys.manufacturer, model: [sys.model, sys.version, sys.boardName].filter(Boolean).join(' '), chassisType, arch: os.arch, hostname }),
    model: model || cpu.brand || '',
    os: [os.distro, os.release].filter(Boolean).join(' '),
    arch: os.arch || process.arch,
    ip: (iface && 'ip4' in iface ? iface.ip4 : '') || '',
  };
  if (osR || hostName || dmi) slot.info = info; // without the hostname or DMI, try again next time
  return info;
}

const IGNORED_FS = /^(tmpfs|devtmpfs|overlay|squashfs|ramfs|proc|sysfs|efivarfs|fuse\.snapfuse|nsfs|autofs)$/i;

export async function collectTelemetry(): Promise<Telemetry> {
  const [load, mem, temp, net, fs, time, hw, storage] = await Promise.all([
    bounded(si.currentLoad(), SOURCE_MS, null),
    bounded(si.mem(), SOURCE_MS, null),
    bounded(si.cpuTemperature(), SOURCE_MS, null),
    bounded(si.networkStats(), SOURCE_MS, []),
    bounded(si.fsSize(), SOURCE_MS, []),
    bounded(si.time(), SOURCE_MS, null),
    bounded(hardware(), SOURCE_MS, undefined),
    // The first storage read waits for smartctl on every drive; later ones are cached.
    bounded(readStorage(), STORAGE_MS, undefined),
  ]);
  // Peripherals after storage, so an external drive is joined to its mount point.
  const peripherals = hw ? await bounded(readPeripherals(storage?.drives), SOURCE_MS, []) : [];
  if (hw && peripherals.length) hw.peripherals = peripherals;
  const n = net[0];
  const seen = new Set<string>();
  const disks = fs
    .filter((d) => d.size > 0 && !IGNORED_FS.test(d.type) && !d.mount.startsWith('/snap') && !d.mount.startsWith('/boot'))
    .filter((d) => (seen.has(d.fs) ? false : (seen.add(d.fs), true)))
    .slice(0, 8)
    .map((d) => ({ mount: d.mount, used: d.used, size: d.size }));
  const t = temp?.main;
  const cpuTemp = typeof t === 'number' && t > 0 ? t : pickCpuTemp(hw?.temps);
  return {
    cpu: Math.min(100, Math.max(0, load?.currentLoad ?? 0)),
    memUsed: mem ? mem.active : 0,
    memTotal: mem?.total ?? 0,
    temp: cpuTemp,
    rx: Math.max(0, n?.rx_sec ?? 0),
    tx: Math.max(0, n?.tx_sec ?? 0),
    linkUp: n ? n.operstate !== 'down' : false,
    uptimeSec: time?.uptime ?? 0,
    load: load?.avgLoad ?? null,
    disks,
    ...(hw ? { hw } : {}),
    ...(storage ? { storage } : {}),
  };
}

export async function collectPayload(): Promise<IngestPayload> {
  const [info, telemetry] = await Promise.all([staticInfo(), collectTelemetry()]);
  return { ...info, telemetry };
}
