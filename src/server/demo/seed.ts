import 'server-only';
import { shared } from '@/server/global';
import type { DB } from '../db';
import { channels, events, hosts, inboxNotifications, incidents, maintenance, monitorChannels, monitors, notifications, racks } from '../db/schema';
import { getSetting, setSetting, ensureSecret } from '../db/settings';
import { upsertTelemetry } from '../hosts/ingest';
import { applyCheck, type MonitorState } from '../monitor/state';
import { inMaintenance } from '../monitor/maintenance';
import { DAY } from '../monitor/uptime';
import type { Archetype, HardwareTelemetry, Telemetry } from '@/lib/types';
import type { Peripheral } from '@/lib/hardware/peripherals';
import { prng, simulateCheck } from './sim';
import { writeSampleFiles } from './files';
import { demoStorage } from './storage';
import { seedStress } from './stress';
import { env } from '../env';
import { and, desc, eq, gte, isNotNull } from 'drizzle-orm';

const GB = 1024 ** 3;

type DemoHost = {
  id: string;
  name: string;
  archetype: Archetype;
  model: string;
  os: string;
  arch: string;
  ip: string;
  rackU?: number;
  cpu: number;
  memFrac: number;
  memTotal: number;
  temp: number;
  net: number;
  disks: { mount: string; size: number; frac: number }[];
  /** Static hardware; clock, fan speed and power are derived from load and temperature. */
  hw: { cpu?: Omit<NonNullable<HardwareTelemetry['cpu']>, 'ghz'> & { minGhz: number }; mem?: HardwareTelemetry['mem']; gpus?: HardwareTelemetry['gpus']; pci?: HardwareTelemetry['pci']; usb?: HardwareTelemetry['usb']; nic?: HardwareTelemetry['nic']; fans?: { label: string; base: number }[]; temps?: { chip: string; label: string; base: number }[]; watts?: [number, number]; volts?: number; peripherals?: Peripheral[] };
};

export const DEMO_HOSTS: DemoHost[] = [
  { id: 'pi-witness', name: 'pi-witness', archetype: 'sbc', model: 'Raspberry Pi 5 Model B Rev 1.0', os: 'Debian GNU/Linux 12', arch: 'arm64', ip: '10.0.0.21', cpu: 9, memFrac: 0.31, memTotal: 8 * GB, temp: 47, net: 40_000, disks: [{ mount: '/', size: 59 * GB, frac: 0.38 }, { mount: '/srv/data', size: 458 * GB, frac: 0.21 }], hw: { temps: [{ chip: 'rp1_adc', label: '', base: 46 }], cpu: { model: 'ARM Cortex-A76', cores: 4, threads: 4, sockets: 1, minGhz: 1.5, maxGhz: 2.4 }, mem: { type: 'LPDDR4X', mhz: 4267, modules: 1 }, nic: { iface: 'eth0', mbps: 1000 }, fans: [{ label: 'Active Cooler', base: 2100 }], watts: [3.2, 7.5], volts: 5.08 } },
  { id: 'tiny-01', name: 'tiny-01', archetype: 'minipc', model: 'Dell OptiPlex 7080 Micro', os: 'Ubuntu 24.04 LTS', arch: 'x64', ip: '10.0.0.22', cpu: 22, memFrac: 0.54, memTotal: 32 * GB, temp: 52, net: 260_000, disks: [{ mount: '/', size: 512 * GB, frac: 0.47 }], hw: { usb: [{ vendorId: '18d1', productId: '9302' }, { vendorId: '10c4', productId: 'ea60' }], peripherals: [{ id: 'usb:2-1', bus: 'usb', kind: 'accelerator', name: 'Coral USB Accelerator', vendor: 'Google', vendorId: '18d1', productId: '9302', speedMbps: 5000, path: null }, { id: 'usb:1-4', bus: 'usb', kind: 'zigbee', name: 'Sonoff Zigbee 3.0 USB Dongle Plus', vendor: 'Silicon Labs', vendorId: '10c4', productId: 'ea60', speedMbps: 12, path: '/dev/ttyUSB0' }], cpu: { model: 'Intel Core i7-10700T', cores: 8, threads: 16, sockets: 1, minGhz: 2.0, maxGhz: 4.5 }, mem: { type: 'DDR4', mhz: 2933, modules: 2 }, nic: { iface: 'eno1', mbps: 1000 }, fans: [{ label: 'CPU blower', base: 1700 }] } },
  { id: 'vault', name: 'vault', archetype: 'nas', model: 'Synology DS923+ (4-bay)', os: 'DSM 7.2', arch: 'x64', ip: '10.0.0.30', cpu: 14, memFrac: 0.41, memTotal: 16 * GB, temp: 41, net: 1_800_000, disks: [{ mount: '/volume1', size: 32_000 * GB, frac: 0.63 }], hw: { cpu: { model: 'AMD Ryzen Embedded R1600', cores: 2, threads: 4, sockets: 1, minGhz: 2.6, maxGhz: 3.1 }, mem: { type: 'DDR4 ECC', mhz: 2666, modules: 1 }, nic: { iface: 'eth0', mbps: 1000 }, fans: [{ label: 'System fan 1', base: 1100 }, { label: 'System fan 2', base: 1120 }] } },
  { id: 'forge', name: 'forge', archetype: 'tower', model: 'Custom tower (B650 board)', os: 'Ubuntu 24.04 LTS', arch: 'x64', ip: '10.0.0.40', cpu: 31, memFrac: 0.46, memTotal: 64 * GB, temp: 58, net: 420_000, disks: [{ mount: '/', size: 1_800 * GB, frac: 0.41 }, { mount: '/mnt/scratch', size: 931 * GB, frac: 0.27 }], hw: { pci: [{ address: '0000:05:00.0', vendorId: '1000', deviceId: '0072', classId: '010700', inSlot: true }], peripherals: [{ id: 'usb:2-3', bus: 'usb', kind: 'storage', name: 'NVMe enclosure (Realtek RTL9210)', vendor: 'Realtek', vendorId: '0bda', productId: '9210', speedMbps: 10000, path: '/mnt/scratch', drive: 'sdb', form: 'nvme' }], cpu: { model: 'AMD Ryzen 9 7950X 16-Core Processor', cores: 16, threads: 32, sockets: 1, minGhz: 4.5, maxGhz: 5.7 }, mem: { type: 'DDR5', mhz: 6000, modules: 2, vendor: 'G Skill Intl', part: 'F5-6000J3038F32G' }, gpus: [{ vendor: 'NVIDIA Corporation', subVendor: 'NVIDIA Corporation', model: 'AD104 [GeForce RTX 4070 SUPER]', vramMb: 12282 }, { vendor: 'Advanced Micro Devices, Inc. [AMD/ATI]', subVendor: '', model: 'Raphael', vramMb: null }], nic: { iface: 'enp14s0', mbps: 2500 }, fans: [{ label: 'CPU pump', base: 2800 }, { label: 'Radiator fan', base: 1100 }, { label: 'Rear fan', base: 900 }], watts: [95, 420] } },
  { id: 'atlas', name: 'atlas', archetype: 'rack2u', model: 'Dell PowerEdge R740', os: 'Proxmox VE 8.3', arch: 'x64', ip: '10.0.0.10', rackU: 5, cpu: 81, memFrac: 0.72, memTotal: 256 * GB, temp: 76, net: 6_400_000, disks: [{ mount: '/', size: 960 * GB, frac: 0.22 }, { mount: '/srv/vm', size: 7_680 * GB, frac: 0.58 }], hw: { temps: [{ chip: 'mlx5', label: 'asic', base: 62 }], pci: [{ address: '0000:3b:00.0', vendorId: '15b3', deviceId: '1015', classId: '020000', inSlot: true }, { address: '0000:3b:00.1', vendorId: '15b3', deviceId: '1015', classId: '020000', inSlot: true }, { address: '0000:18:00.0', vendorId: '1000', deviceId: '0097', classId: '010700', inSlot: false }], peripherals: [{ id: 'usb:1-1', bus: 'usb', kind: 'ups', name: 'APC Smart-UPS 1500', vendor: 'APC', vendorId: '051d', productId: '0003', speedMbps: 12, path: '/dev/usb/hiddev0' }], cpu: { model: 'Intel Xeon Gold 6230', cores: 40, threads: 80, sockets: 2, minGhz: 2.1, maxGhz: 3.9 }, mem: { type: 'DDR4 RDIMM', mhz: 2933, modules: 16 }, nic: { iface: 'eno1', mbps: 10_000 }, fans: [1, 2, 3, 4, 5, 6].map((i) => ({ label: `Fan ${i}`, base: 6800 + i * 40 })), watts: [290, 520] } },
  { id: 'edge-01', name: 'edge-01', archetype: 'rack1u', model: 'Dell PowerEdge R640', os: 'Debian GNU/Linux 12', arch: 'x64', ip: '10.0.0.11', rackU: 3, cpu: 18, memFrac: 0.36, memTotal: 64 * GB, temp: 49, net: 900_000, disks: [{ mount: '/', size: 480 * GB, frac: 0.31 }], hw: { cpu: { model: 'Intel Xeon Silver 4214', cores: 24, threads: 48, sockets: 2, minGhz: 2.2, maxGhz: 3.2 }, mem: { type: 'DDR4 RDIMM', mhz: 2400, modules: 4 }, nic: { iface: 'eno1', mbps: 1000 }, fans: [1, 2, 3, 4, 5, 6, 7, 8].map((i) => ({ label: `Fan ${i}`, base: 9200 + i * 30 })), watts: [150, 260] } },
  { id: 'core-sw', name: 'core-sw', archetype: 'switch', model: 'UniFi USW-24-PoE', os: 'UniFi OS', arch: 'arm', ip: '10.0.0.2', rackU: 10, cpu: 6, memFrac: 0.48, memTotal: 1 * GB, temp: 44, net: 12_000_000, disks: [], hw: { nic: { iface: 'uplink', mbps: 1000 }, fans: [{ label: 'Fan', base: 2600 }], watts: [38, 58] } },
];

const walk = () => {
  return shared('demoWalk', (): Record<string, number> => ({}));
};

function telemetryFor(h: DemoHost, rand: () => number, drift = 0): Telemetry {
  const cpu = Math.min(99, Math.max(1, h.cpu + drift + (rand() - 0.5) * h.cpu * 0.3));
  return {
    cpu,
    memUsed: h.memTotal * Math.min(0.98, h.memFrac + (rand() - 0.5) * 0.02),
    memTotal: h.memTotal,
    temp: Math.round((h.temp + drift * 0.3 + (rand() - 0.5) * 2) * 10) / 10,
    rx: h.net * (0.6 + rand() * 0.8),
    tx: h.net * 0.4 * (0.6 + rand() * 0.8),
    linkUp: true,
    uptimeSec: 86_400 * (12 + DEMO_HOSTS.indexOf(h) * 3),
    load: Math.round((cpu / 25) * 100) / 100,
    disks: h.disks.map((d) => ({ mount: d.mount, size: d.size, used: d.size * d.frac })),
    hw: demoHardware(h, cpu, rand),
    storage: demoStorage(h.id, h.disks, rand),
  };
}

/** Live hardware readings for a demo host: clock, fans and power follow load and temperature. */
function demoHardware(h: DemoHost, cpu: number, rand: () => number): HardwareTelemetry {
  const load = cpu / 100;
  const heat = Math.max(0, Math.min(1, (h.temp - 35) / 45));
  const out: HardwareTelemetry = {};
  if (h.hw.cpu) {
    const { minGhz, ...c } = h.hw.cpu;
    out.cpu = { ...c, ghz: Math.round((minGhz + (c.maxGhz! - minGhz) * Math.min(1, load * 1.4 + rand() * 0.1)) * 100) / 100 };
  }
  if (h.hw.mem) out.mem = h.hw.mem;
  if (h.hw.gpus) out.gpus = h.hw.gpus;
  if (h.hw.pci) out.pci = h.hw.pci;
  if (h.hw.usb) out.usb = h.hw.usb;
  if (h.hw.peripherals) out.peripherals = h.hw.peripherals;
  if (h.hw.nic) out.nic = h.hw.nic;
  if (h.hw.fans) out.fans = h.hw.fans.map((f) => ({ label: f.label, rpm: Math.round(f.base * (0.75 + heat * 0.5) + (rand() - 0.5) * 60) }));
  if (h.hw.temps) out.temps = h.hw.temps.map((t) => ({ chip: t.chip, label: t.label, c: Math.round((t.base + heat * 8 + (rand() - 0.5) * 2) * 10) / 10 }));
  if (h.hw.watts) out.watts = Math.round((h.hw.watts[0] + (h.hw.watts[1] - h.hw.watts[0]) * load) * 10) / 10;
  if (h.hw.volts) out.volts = Math.round((h.hw.volts - load * 0.04) * 100) / 100;
  return out;
}

/** Simulated telemetry tick for all demo hosts (random walk). */
export function tickDemoHosts(db: DB, now = Date.now()) {
  const w = walk();
  for (const h of DEMO_HOSTS) {
    w[h.id] = Math.max(-8, Math.min(12, (w[h.id] ?? 0) + (Math.random() - 0.5) * 4));
    upsertTelemetry(db, { hostId: h.id, name: h.name, archetype: h.archetype, model: h.model, os: h.os, arch: h.arch, ip: h.ip, telemetry: telemetryFor(h, Math.random, w[h.id]) }, 'demo', now);
  }
}

type DemoMonitor = { name: string; type: 'http' | 'tcp' | 'ping' | 'dns' | 'docker'; config: object; sim: string; hostId: string | null; isPublic: boolean; downSinceH?: number };

const DEMO_MONITORS: DemoMonitor[] = [
  { name: 'Jellyfin', type: 'http', config: { url: 'https://jellyfin.lab.home/health', method: 'GET', expectedStatus: '200-299', keyword: 'Healthy', sslExpiryDays: 14, ignoreTls: false }, sim: 'healthy:42', hostId: 'atlas', isPublic: true },
  { name: 'Home Assistant', type: 'http', config: { url: 'http://10.0.0.22:8123/', method: 'GET', expectedStatus: '200-299', keyword: '', sslExpiryDays: 14, ignoreTls: false }, sim: 'healthy:28', hostId: 'tiny-01', isPublic: true },
  { name: 'Pi-hole DNS', type: 'dns', config: { hostname: 'pihole.lab.home', recordType: 'A', server: '10.0.0.21', expected: '' }, sim: 'dns:6', hostId: 'pi-witness', isPublic: true },
  { name: 'NAS SMB', type: 'tcp', config: { host: '10.0.0.30', port: 445 }, sim: 'healthy:3', hostId: 'vault', isPublic: false },
  { name: 'Nextcloud', type: 'http', config: { url: 'https://cloud.lab.home/status.php', method: 'GET', expectedStatus: '200-299', keyword: '"installed":true', sslExpiryDays: 14, ignoreTls: false }, sim: 'slow:640', hostId: 'vault', isPublic: true },
  { name: 'MinIO S3', type: 'tcp', config: { host: '10.0.0.31', port: 9000 }, sim: 'down:0', hostId: 'atlas', isPublic: false, downSinceH: 3 },
  { name: 'Gateway', type: 'ping', config: { host: '10.0.0.1' }, sim: 'healthy:1.4', hostId: null, isPublic: true },
  { name: 'Vaultwarden', type: 'docker', config: { container: 'vaultwarden' }, sim: 'healthy:4', hostId: 'tiny-01', isPublic: false },
];

/** Seeds the demo homelab once. Safe to call on every start. */
export async function seedDemo(db: DB, storageRoot: string, now = Date.now()) {
  writeSampleFiles(storageRoot);
  if (getSetting(db, 'demoSeeded')) return;
  ensureSecret(db, 'sessionSecret');
  ensureSecret(db, 'ingestToken');

  db.insert(racks).values({ id: 'rack-a', name: 'Rack A', width: '19', units: 12 }).onConflictDoNothing().run();
  const rand = prng(42);
  for (const h of DEMO_HOSTS) {
    db.insert(hosts)
      .values({ id: h.id, name: h.name, archetype: h.archetype, model: h.model, source: 'demo', os: h.os, arch: h.arch, ip: h.ip, rackId: h.rackU ? 'rack-a' : null, rackU: h.rackU ?? null, createdAt: now - 40 * DAY })
      .onConflictDoNothing()
      .run();
    for (let t = now - 30 * 60_000; t <= now; t += 15_000) {
      upsertTelemetry(db, { hostId: h.id, name: h.name, archetype: h.archetype, model: h.model, os: h.os, arch: h.arch, ip: h.ip, telemetry: telemetryFor(h, rand, Math.sin(t / 300_000) * 4) }, 'demo', t);
    }
  }

  const maintPast = { title: 'NAS firmware update', startsAt: now - 2 * DAY - 3600_000, endsAt: now - 2 * DAY, ids: [] as number[] };
  const step = 5 * 60_000;

  const insertBeat = db.$client.prepare('INSERT INTO heartbeats (monitor_id, ts, status, latency_ms, message) VALUES (?, ?, ?, ?, ?)');
  db.transaction((tx) => {
    const channel = tx
      .insert(channels)
      .values({ name: 'Phone (ntfy)', type: 'ntfy', config: JSON.stringify({ serverUrl: 'https://ntfy.sh', topic: 'labpal-demo', token: '' }), enabled: true, createdAt: now - 30 * DAY })
      .returning()
      .get();

    for (const dm of DEMO_MONITORS) {
      const m = tx
        .insert(monitors)
        .values({ name: dm.name, type: dm.type, config: JSON.stringify(dm.config), intervalSec: 60, timeoutMs: 5000, retries: 2, hostId: dm.hostId, isPublic: dm.isPublic, enabled: true, sim: dm.sim, createdAt: now - 31 * DAY })
        .returning()
        .get();
      tx.insert(monitorChannels).values({ monitorId: m.id, channelId: channel.id }).run();
      if (dm.hostId === 'vault') maintPast.ids.push(m.id);

      let state: MonitorState = { status: 'pending', failCount: 0 };
      let openIncident: number | null = null;
      let last: { latencyMs: number | null; message: string } = { latencyMs: null, message: '' };
      const windows = [{ startsAt: maintPast.startsAt, endsAt: maintPast.endsAt, monitorIds: dm.hostId === 'vault' ? [m.id] : [-1] }];
      for (let ts = now - 30 * DAY; ts <= now; ts += step) {
        const downNow = dm.downSinceH !== undefined && ts >= now - dm.downSinceH * 3600_000;
        const profile = dm.downSinceH !== undefined && !downNow ? 'healthy:12' : dm.sim;
        const r = simulateCheck(profile, ts, rand);
        const res = applyCheck(state, r.ok, 2, inMaintenance(windows, m.id, ts));
        insertBeat.run(m.id, ts, res.beat, r.latencyMs, res.beat === 'maintenance' ? 'Maintenance window' : r.message);
        if (res.transition === 'down') {
          openIncident = tx.insert(incidents).values({ monitorId: m.id, startedAt: ts, cause: r.message }).returning().get().id;
        } else if (res.transition === 'up' && openIncident) {
          tx.update(incidents).set({ resolvedAt: ts }).where(eq(incidents.id, openIncident)).run();
          openIncident = null;
        }
        state = res.next;
        last = { latencyMs: r.latencyMs, message: r.message };
      }
      // The seeded history's alerts count as sent: a restart announces nothing new.
      const alerted = state.status === 'up' || state.status === 'down' ? state.status : null;
      tx.update(monitors).set({ status: state.status, failCount: state.failCount, lastCheckAt: now, lastLatencyMs: last.latencyMs, lastMessage: last.message, alertedState: alerted, lastAlertAt: alerted ? now : null }).where(eq(monitors.id, m.id)).run();
    }

    // The latest resolved incident on a public monitor carries a public note, as an admin would write.
    const noted = tx
      .select({ id: incidents.id })
      .from(incidents)
      .innerJoin(monitors, eq(monitors.id, incidents.monitorId))
      .where(and(eq(monitors.isPublic, true), isNotNull(incidents.resolvedAt)))
      .orderBy(desc(incidents.startedAt))
      .limit(1)
      .get();
    if (noted) tx.update(incidents).set({ note: 'The upstream provider had a routing fault. Service recovered on its own; no data was lost.' }).where(eq(incidents.id, noted.id)).run();

    tx.insert(maintenance).values({ title: maintPast.title, startsAt: maintPast.startsAt, endsAt: maintPast.endsAt, monitorIds: JSON.stringify(maintPast.ids), createdAt: now - 3 * DAY }).run();
    const tomorrow = Math.ceil(now / 3600_000) * 3600_000 + DAY;
    tx.insert(maintenance).values({ title: 'Rack A UPS battery swap', startsAt: tomorrow, endsAt: tomorrow + 2 * 3600_000, monitorIds: '[]', createdAt: now }).run();

    const ev: [number, 'info' | 'warn' | 'error', 'system' | 'docker' | 'auth' | 'files' | 'agent', string][] = [
      [now - 6 * 3600_000, 'info', 'docker', 'Container immich-ml stopped (exit 137)'],
      [now - 5 * 3600_000, 'warn', 'system', 'atlas CPU temperature 81 °C'],
      [now - 4 * 3600_000, 'info', 'agent', 'pi-witness reporting from 10.0.0.21'],
      [now - 2 * 3600_000, 'info', 'files', 'Uploaded Manuals/ups-runbook.pdf'],
    ];
    for (const [ts, level, source, message] of ev) tx.insert(events).values({ ts, level, source, message }).run();

    // The alerts those incidents triggered, as demo mode records them: simulated, nothing sent.
    const names = new Map(tx.select({ id: monitors.id, name: monitors.name }).from(monitors).all().map((m) => [m.id, m.name] as const));
    const recent = tx.select().from(incidents).where(gte(incidents.startedAt, now - 14 * DAY)).all();
    const alerts = recent.flatMap((i) => [
      { ts: i.startedAt, kind: 'down' as const, monitorId: i.monitorId },
      ...(i.resolvedAt ? [{ ts: i.resolvedAt, kind: 'up' as const, monitorId: i.monitorId }] : []),
    ]);
    for (const a of alerts.sort((x, y) => x.ts - y.ts))
      tx.insert(notifications).values({ ...a, monitorName: names.get(a.monitorId) ?? 'Monitor', channelId: channel.id, channelName: channel.name, channelType: channel.type, outcome: 'simulated', httpStatus: null, error: null, durationMs: 0 }).run();

    tx.insert(inboxNotifications).values([
      { severity: 'error', title: 'MinIO S3 is down', message: 'TCP 10.0.0.31:9000 connection refused', sourceType: 'monitor', sourceId: '', read: false, pinned: false, dismissed: false, createdAt: now - 3 * 3600_000 },
      { severity: 'warn', title: 'atlas CPU temperature 81 °C', message: 'Load stayed elevated during backup window.', sourceType: 'host', sourceId: 'atlas', read: false, pinned: false, dismissed: false, createdAt: now - 5 * 3600_000 },
    ]).run();
  });

  if (env().demoStress) seedStress(db, now);
  setSetting(db, 'setupComplete', true);
  setSetting(db, 'statusTitle', 'Homelab status');
  // A typical residential price, so the demo shows running costs.
  setSetting(db, 'power', { pricePerKwh: 0.28, currency: 'USD' });
  setSetting(db, 'demoSeeded', true);
}
