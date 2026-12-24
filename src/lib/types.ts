import type { StorageReport } from './hardware/storage';
import type { Peripheral } from './hardware/peripherals';
// Shared client/server types (no server imports here).

export type Archetype = 'sbc' | 'minipc' | 'nas' | 'tower' | 'rack1u' | 'rack2u' | 'rack4u' | 'switch';
export const ARCHETYPES: { id: Archetype; label: string; rack: boolean; units: number }[] = [
  { id: 'sbc', label: 'Single-board computer', rack: false, units: 0 },
  { id: 'minipc', label: 'Mini PC', rack: false, units: 0 },
  { id: 'nas', label: 'NAS', rack: false, units: 0 },
  { id: 'tower', label: 'Tower', rack: false, units: 0 },
  { id: 'rack1u', label: '1U server', rack: true, units: 1 },
  { id: 'rack2u', label: '2U server', rack: true, units: 2 },
  { id: 'rack4u', label: '4U server', rack: true, units: 4 },
  { id: 'switch', label: 'Switch', rack: true, units: 1 },
];
export const archetypeInfo = (a: string) => ARCHETYPES.find((x) => x.id === a) ?? ARCHETYPES[1]!;

export type HostStatus = 'up' | 'degraded' | 'down';
export type BayLayout = '35' | '25';
export type MonitorStatus = 'pending' | 'up' | 'down' | 'maintenance';
export type MonitorType = 'http' | 'tcp' | 'ping' | 'dns' | 'docker';

export type Telemetry = {
  cpu: number; // %
  memUsed: number; // bytes
  memTotal: number;
  temp: number | null; // °C
  rx: number; // bytes/s
  tx: number;
  linkUp: boolean;
  uptimeSec: number;
  load: number | null;
  disks: { mount: string; used: number; size: number }[];
  /** Hardware detail for the Inspector. Optional: older agents do not send it. */
  hw?: HardwareTelemetry;
  /** Physical drives, partitions and arrays. Optional: older agents do not send it. */
  storage?: StorageReport;
  /** True when reported by a one-shot pairing script or browser join (no continuous agent). */
  snapshot?: boolean;
};

export type HardwareTelemetry = {
  cpu?: { model: string; cores: number; threads: number; sockets: number | null; ghz: number | null; maxGhz: number | null };
  mem?: { type: string | null; mhz: number | null; modules: number | null; vendor?: string | null; part?: string | null };
  /** Graphics adapters as reported, integrated and virtual ones included (branding filters them). */
  gpus?: { vendor: string; subVendor: string; model: string; vramMb: number | null }[];
  nic?: { iface: string; mbps: number | null };
  fans?: { label: string; rpm: number }[];
  /** Chip temperatures from hwmon (kernel driver name, sensor label, °C). */
  temps?: { chip: string; label: string; c: number }[];
  /** Board / system power draw when a sensor reports it. */
  watts?: number | null;
  volts?: number | null;
  /** PCI devices (physical functions) and USB ids; `cards.ts` names the expansion cards. */
  pci?: { address: string; vendorId: string; deviceId: string; classId: string; inSlot: boolean | null }[];
  usb?: { vendorId: string; productId: string }[];
  /** External peripherals (drives, dongles, UPS, keys, docks); see `hardware/peripherals.ts`. */
  peripherals?: Peripheral[];
};

export type HostView = {
  id: string;
  name: string;
  archetype: Archetype;
  model: string;
  source: 'local' | 'agent' | 'demo';
  os: string;
  arch: string;
  ip: string;
  rackId: string | null;
  rackU: number | null;
  bayLayout: BayLayout | null;
  switchModel: string | null;
  lastSeen: number;
  status: HostStatus;
  /** True for one-shot paired devices (no continuous agent heartbeat). */
  snapshot?: boolean;
  /** True for agent hosts that have only ever reported a single telemetry sample. */
  singleSample?: boolean;
  heat: number; // 0..1 thermal tint
  telemetry: Telemetry | null;
  witnessLatencyMs: number | null;
  /** true for the host that serves the file hub */
  hub: boolean;
  monitors: { id: number; name: string; status: MonitorStatus }[];
  history: { ts: number; cpu: number; mem: number; temp: number | null }[];
};

export type RackView = { id: string; name: string; width: '10' | '19'; units: number };

export type MonitorView = {
  id: number;
  name: string;
  type: MonitorType;
  target: string;
  intervalSec: number;
  retries: number;
  enabled: boolean;
  isPublic: boolean;
  status: MonitorStatus;
  failCount: number;
  lastCheckAt: number | null;
  lastLatencyMs: number | null;
  lastMessage: string | null;
  sslExpiresAt: number | null;
  hostId: string | null;
  uptime: { d1: number | null; d7: number | null; d30: number | null };
  spark: (number | null)[];
  beats: { ts: number; status: MonitorStatus; latencyMs: number | null }[];
};

export type ContainerView = {
  id: string;
  name: string;
  image: string;
  state: 'running' | 'exited' | 'paused' | 'restarting' | 'created' | 'dead' | 'removing';
  status: string;
  health: 'healthy' | 'unhealthy' | 'starting' | null;
  cpu: number | null;
  memUsed: number | null;
  memLimit: number | null;
  ports: string[];
  created: number;
};

export type FileEntry = {
  name: string;
  path: string; // relative to STORAGE_ROOT, posix, no leading slash
  type: 'dir' | 'file';
  size: number;
  mtime: number;
  kind: FileKind;
};

export type FileKind = 'dir' | 'image' | 'video' | 'audio' | 'pdf' | 'code' | 'text' | 'archive' | 'other';
