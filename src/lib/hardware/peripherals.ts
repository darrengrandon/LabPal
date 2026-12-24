import type { PartDef } from './profile';
import type { StorageDrive } from './storage';
import { capacityStr } from './drives';

/**
 * External peripherals: what is plugged into a host from outside its case (external drives,
 * radio and SDR dongles, USB accelerators, UPS data cables, security keys, Thunderbolt docks and
 * eGPUs, USB serial adapters, connected Bluetooth devices). Pure: the inputs mirror
 * systeminformation's `usb()`, `serialPorts()`, `bluetoothDevices()` and `thunderbolt()` plus
 * the few sysfs attributes systeminformation does not read (link speed, fixed / removable port),
 * so the classification is tested without hardware. The collector lives in
 * `src/server/hosts/peripherals.ts`.
 *
 * Only what the host reports is ever listed: no entry is invented, and a device on a port the
 * firmware marks as fixed (a laptop's camera, a fingerprint reader, an onboard Bluetooth radio)
 * is not external and is left out.
 */

export type PeripheralBus = 'usb' | 'thunderbolt' | 'bluetooth' | 'serial';
export type PeripheralKind = 'storage' | 'zigbee' | 'zwave' | 'sdr' | 'accelerator' | 'ups' | 'security-key' | 'dock' | 'egpu' | 'serial' | 'bluetooth' | 'usb';
/** External drive shapes: an NVMe enclosure, a portable 2.5″ drive, a flash stick. */
export type StorageForm = 'nvme' | 'portable' | 'stick';

export type Peripheral = {
  /** Stable per port: "usb:1-2", "tb:0-1", "bt:<mac>", "tty:ttyACM0". */
  id: string;
  bus: PeripheralBus;
  kind: PeripheralKind;
  name: string;
  vendor: string | null;
  /** USB vendor / product id, lower-case hex. */
  vendorId: string | null;
  productId: string | null;
  /** Negotiated link speed in Mbit/s (USB: 1.5 … 20000; Thunderbolt: 10000 … 40000). */
  speedMbps: number | null;
  /** Where it is reachable: a serial device ("/dev/ttyUSB0") or a mount point. */
  path: string | null;
  /** Block device of an external drive ("sdb"), joined to the storage report. */
  drive?: string | null;
  form?: StorageForm | null;
};

// ---- Inputs (the fields used here) ----

export type UsbIn = {
  /** sysfs port name, e.g. "1-2" or "3-1.4". */
  port: string | null;
  bus: number | null;
  dev: number | null;
  vendorId: string;
  productId: string;
  name: string | null;
  vendor: string | null;
  manufacturer: string | null;
  /** systeminformation's type ("Storage", "Hub", "Keyboard", …) or the interface class name. */
  type: string | null;
  /** USB device class (bDeviceClass), hex: "09" is a hub. */
  deviceClass: string | null;
  speedMbps: number | null;
  /** sysfs `removable`: whether the port is reachable from outside the case. */
  removable: 'removable' | 'fixed' | 'unknown' | null;
  /** iSerial, only for joining a USB drive to its block device; never reported. */
  serial: string | null;
};
export type SerialIn = { device: string; name: string | null; manufacturer: string | null; vendorId: string | null; productId: string | null; type: string };
export type BluetoothIn = { name: string; manufacturer: string | null; macDevice: string | null; type: string | null; connected: boolean | null };
export type ThunderboltIn = { name: string; uuid: string; bus: number | null; type: string; speed: number };

export type PeripheralInput = { usb?: UsbIn[]; serial?: SerialIn[]; bluetooth?: BluetoothIn[]; thunderbolt?: ThunderboltIn[]; drives?: StorageDrive[] };

// ---- Known devices ----

type Known = { kind: PeripheralKind; name: string; vendor: string; form?: StorageForm };

/** vendor:product ids that name a device on their own. */
const KNOWN: Record<string, Known> = {
  // Google Coral USB Accelerator, before and after its firmware loads.
  '1a6e:089a': { kind: 'accelerator', name: 'Coral USB Accelerator', vendor: 'Google' },
  '18d1:9302': { kind: 'accelerator', name: 'Coral USB Accelerator', vendor: 'Google' },
  '03e7:2485': { kind: 'accelerator', name: 'Intel Neural Compute Stick 2', vendor: 'Intel' },
  // Zigbee / Z-Wave coordinators with their own ids.
  '1cf1:0030': { kind: 'zigbee', name: 'ConBee II', vendor: 'dresden elektronik' },
  '0658:0200': { kind: 'zwave', name: 'Z-Wave USB stick (Sigma Designs UZB)', vendor: 'Sigma Designs' },
  // Software-defined radios.
  '0bda:2838': { kind: 'sdr', name: 'RTL2838 SDR receiver', vendor: 'Realtek' },
  '0bda:2832': { kind: 'sdr', name: 'RTL2832 SDR receiver', vendor: 'Realtek' },
  '1d50:6089': { kind: 'sdr', name: 'HackRF One', vendor: 'Great Scott Gadgets' },
  '1d50:60a1': { kind: 'sdr', name: 'Airspy', vendor: 'Airspy' },
  // NVMe-to-USB bridges (external NVMe enclosures).
  '152d:0583': { kind: 'storage', name: 'NVMe enclosure (JMicron JMS583)', vendor: 'JMicron', form: 'nvme' },
  '0bda:9210': { kind: 'storage', name: 'NVMe enclosure (Realtek RTL9210)', vendor: 'Realtek', form: 'nvme' },
  '174c:2362': { kind: 'storage', name: 'NVMe enclosure (ASMedia ASM2362)', vendor: 'ASMedia', form: 'nvme' },
  // Security keys besides Yubico (whose whole vendor id is keys, below).
  '20a0:42b1': { kind: 'security-key', name: 'Nitrokey FIDO2', vendor: 'Nitrokey' },
  '20a0:42b2': { kind: 'security-key', name: 'Nitrokey 3', vendor: 'Nitrokey' },
  '18d1:5026': { kind: 'security-key', name: 'Titan Security Key', vendor: 'Google' },
  '0483:a2ca': { kind: 'security-key', name: 'Solo security key', vendor: 'SoloKeys' },
};

/** Vendor ids whose USB devices are all of one kind. */
const VENDOR_KIND: Record<string, { kind: PeripheralKind; vendor: string; fallback: string }> = {
  '1050': { kind: 'security-key', vendor: 'Yubico', fallback: 'YubiKey' },
  '051d': { kind: 'ups', vendor: 'APC', fallback: 'APC UPS' },
  '0764': { kind: 'ups', vendor: 'CyberPower', fallback: 'CyberPower UPS' },
  '0463': { kind: 'ups', vendor: 'Eaton', fallback: 'Eaton UPS' },
  '09ae': { kind: 'ups', vendor: 'Tripp Lite', fallback: 'Tripp Lite UPS' },
};

/** USB-to-serial bridges: a serial adapter unless the product name says what radio it carries. */
const SERIAL_BRIDGE = new Set(['0403:6001', '0403:6010', '0403:6014', '0403:6015', '10c4:ea60', '1a86:7523', '1a86:55d4', '067b:2303']);

const ZIGBEE = /zigbee|zbdongle|conbee|skyconnect|zbt-1|slzb|\bcc2652|\bcc2531|\befr32mg/i;
const ZWAVE = /z-?wave|z-?stick|\bzst\d|\buzb\b/i;
const SDR = /rtl-?sdr|rtl28[0-9]{2}|\bsdr\b|hackrf|airspy/i;
const UPS = /\bups\b|uninterruptible|back-ups|smart-ups/i;
const KEY = /yubikey|security key|fido|nitrokey|solokey/i;
const EGPU = /egpu|graphics|gpu|razer core|akitio node|breakaway box/i;
const FLASH = /flash|cruzer|ultra fit|datatraveler|thumb|pen ?drive|\bstick\b/i;
const NVME = /nvme/i;
const STORAGE_TYPE = /stora|mass storage/i;
/** Hubs, root hubs and the host's own controllers are never peripherals. */
const HUB = /\bhub\b/i;

const hex = (s: string | null | undefined) => (s ? s.toLowerCase().replace(/^0x/, '').padStart(4, '0') : null);
const clean = (s: string | null | undefined) => (s ?? '').replace(/\s+/g, ' ').trim();
const pairOf = (v: string | null, p: string | null) => (v && p ? `${v}:${p}` : null);

/** What a USB device is, from its ids, product name and class; null when it is not a peripheral worth listing. */
export function classifyUsb(u: Pick<UsbIn, 'vendorId' | 'productId' | 'name' | 'vendor' | 'manufacturer' | 'type' | 'deviceClass' | 'removable'>): { kind: PeripheralKind; name: string; vendor: string | null; form?: StorageForm } | null {
  const v = hex(u.vendorId);
  const p = hex(u.productId);
  if (!v || !p || v === '1d6b') return null; // Linux Foundation root hubs
  if (u.removable === 'fixed') return null; // built in, not external
  const product = clean(u.name);
  const vendorName = clean(u.vendor) || clean(u.manufacturer) || null;
  const text = `${product} ${clean(u.manufacturer)} ${clean(u.type)}`;
  if (u.deviceClass === '09' || HUB.test(clean(u.type)) || /^(usb\s+)?\d?\.?\d?\s*hub$/i.test(product)) return null;
  const known = KNOWN[`${v}:${p}`];
  if (known) return { kind: known.kind, name: known.name, vendor: known.vendor, ...(known.form ? { form: known.form } : {}) };
  const byVendor = VENDOR_KIND[v];
  if (byVendor) return { kind: byVendor.kind, name: product || byVendor.fallback, vendor: byVendor.vendor };
  if (ZIGBEE.test(text)) return { kind: 'zigbee', name: product || 'Zigbee coordinator', vendor: vendorName };
  if (ZWAVE.test(text)) return { kind: 'zwave', name: product || 'Z-Wave controller', vendor: vendorName };
  if (SDR.test(text)) return { kind: 'sdr', name: product || 'SDR receiver', vendor: vendorName };
  if (UPS.test(text)) return { kind: 'ups', name: product || 'UPS', vendor: vendorName };
  if (KEY.test(text)) return { kind: 'security-key', name: product || 'Security key', vendor: vendorName };
  if (SERIAL_BRIDGE.has(`${v}:${p}`)) return { kind: 'serial', name: product || 'USB serial adapter', vendor: vendorName };
  if (STORAGE_TYPE.test(clean(u.type))) return { kind: 'storage', name: product || 'USB drive', vendor: vendorName, form: NVME.test(text) ? 'nvme' : FLASH.test(text) ? 'stick' : 'portable' };
  // Anything else on an external port (a keyboard, a KVM dongle, a webcam) is listed plainly.
  if (u.removable === 'removable') return { kind: 'usb', name: product || `USB device ${v}:${p}`, vendor: vendorName };
  return null;
}

/**
 * Every external peripheral the host reported, one entry per physical device. USB devices are
 * the base; a USB serial port (Zigbee sticks, serial adapters) adds its tty to the matching USB
 * entry; an external drive is joined to its block device so its mount point is shown; Thunderbolt
 * devices (not the host controller) and connected Bluetooth devices are added.
 */
export function detectPeripherals(input: PeripheralInput): Peripheral[] {
  const out: (Peripheral & { serial?: string | null })[] = [];
  const usb = [...(input.usb ?? [])].sort((a, b) => (a.port ?? '').localeCompare(b.port ?? '', undefined, { numeric: true }) || (a.bus ?? 0) - (b.bus ?? 0) || (a.dev ?? 0) - (b.dev ?? 0));
  for (const u of usb) {
    const c = classifyUsb(u);
    if (!c) continue;
    const vid = hex(u.vendorId);
    const pid = hex(u.productId);
    const id = u.port ? `usb:${u.port}` : u.bus !== null && u.dev !== null ? `usb:${u.bus}.${u.dev}` : `usb:${vid}:${pid}:${out.length}`;
    if (out.some((x) => x.id === id)) continue;
    out.push({ id, bus: 'usb', kind: c.kind, name: c.name.slice(0, 120), vendor: c.vendor?.slice(0, 120) ?? null, vendorId: vid, productId: pid, speedMbps: u.speedMbps ?? null, path: null, ...(c.form ? { form: c.form } : {}), serial: u.serial });
  }

  // Serial ports: attach to the USB device with the same ids, or list USB ones on their own.
  for (const s of input.serial ?? []) {
    if (!/^\/dev\/tty(USB|ACM)\d+$|^\/dev\/serial\/by-id\//.test(s.device) && s.type !== 'usb') continue;
    const vid = hex(s.vendorId);
    const pid = hex(s.productId);
    const owner = out.find((x) => x.bus === 'usb' && !x.path && pairOf(x.vendorId, x.productId) === pairOf(vid, pid) && pairOf(vid, pid));
    if (owner) {
      owner.path = s.device;
      continue;
    }
    if (s.type !== 'usb') continue;
    const name = clean(s.name) || clean(s.manufacturer) || 'USB serial device';
    const text = `${name} ${clean(s.manufacturer)}`;
    const kind: PeripheralKind = ZIGBEE.test(text) ? 'zigbee' : ZWAVE.test(text) ? 'zwave' : 'serial';
    out.push({ id: `tty:${s.device.replace(/^\/dev\//, '')}`, bus: 'serial', kind, name: name.slice(0, 120), vendor: clean(s.manufacturer).slice(0, 120) || null, vendorId: vid, productId: pid, speedMbps: null, path: s.device });
  }

  // External drives: by serial when the bridge passes it through, else the only pair left.
  const usbDrives = (input.drives ?? []).filter((d) => d.kind === 'usb');
  const free = new Set(usbDrives.map((d) => d.name));
  const link = (p: Peripheral, d: StorageDrive) => {
    free.delete(d.name);
    p.drive = d.name;
    p.path = d.partitions.find((x) => x.mount)?.mount ?? null;
    if (!p.form) p.form = /nvme/i.test(d.model) ? 'nvme' : 'portable';
  };
  const storage = out.filter((x) => x.kind === 'storage');
  for (const p of storage) {
    const bySerial = p.serial ? usbDrives.find((d) => free.has(d.name) && d.serial && d.serial.toLowerCase() === p.serial!.toLowerCase()) : undefined;
    if (bySerial) link(p, bySerial);
  }
  const unlinked = storage.filter((p) => !p.drive);
  if (unlinked.length === 1 && free.size === 1) link(unlinked[0]!, usbDrives.find((d) => free.has(d.name))!);

  for (const t of input.thunderbolt ?? []) {
    if (t.type === 'host') continue;
    const name = clean(t.name) || 'Thunderbolt device';
    out.push({ id: `tb:${t.bus ?? 0}-${clean(t.uuid).slice(0, 36) || out.length}`, bus: 'thunderbolt', kind: EGPU.test(name) ? 'egpu' : 'dock', name: name.slice(0, 120), vendor: null, vendorId: null, productId: null, speedMbps: t.speed > 0 ? t.speed * 1000 : null, path: null });
  }

  for (const b of input.bluetooth ?? []) {
    if (b.connected !== true) continue;
    const name = clean(b.name) || 'Bluetooth device';
    const mac = clean(b.macDevice).toLowerCase();
    out.push({ id: `bt:${mac || out.length}`, bus: 'bluetooth', kind: 'bluetooth', name: name.slice(0, 120), vendor: clean(b.manufacturer).slice(0, 120) || null, vendorId: null, productId: null, speedMbps: null, path: null });
  }
  return out.slice(0, 32).map((p) => {
    const copy: Peripheral & { serial?: string | null } = { ...p };
    delete copy.serial; // only for the drive join; never reported
    return copy;
  });
}

// ---- Presentation ----

const KIND_LABEL: Record<PeripheralKind, string> = {
  storage: 'External drive',
  zigbee: 'Zigbee coordinator',
  zwave: 'Z-Wave controller',
  sdr: 'Software-defined radio',
  accelerator: 'AI accelerator',
  ups: 'UPS data link',
  'security-key': 'Security key',
  dock: 'Thunderbolt dock',
  egpu: 'External graphics enclosure',
  serial: 'Serial adapter',
  bluetooth: 'Bluetooth device',
  usb: 'USB device',
};
export const peripheralKindLabel = (k: PeripheralKind) => KIND_LABEL[k];

/** Link speed the way the standard names it. */
export function busSpeed(p: Pick<Peripheral, 'bus' | 'speedMbps'>): string {
  const s = p.speedMbps;
  if (p.bus === 'thunderbolt') return s ? `Thunderbolt, ${s / 1000} Gbit/s` : 'Thunderbolt';
  if (p.bus === 'bluetooth') return 'Bluetooth';
  if (p.bus === 'serial') return 'USB serial';
  if (!s) return 'USB';
  if (s >= 20000) return 'USB 3.2 Gen 2×2, 20 Gbit/s';
  if (s >= 10000) return 'USB 3.2 Gen 2, 10 Gbit/s';
  if (s >= 5000) return 'USB 3.2 Gen 1, 5 Gbit/s';
  if (s >= 480) return 'USB 2.0, 480 Mbit/s';
  if (s >= 12) return 'USB 1.1, 12 Mbit/s';
  return `USB 1.1, ${s} Mbit/s`;
}

export const peripheralPartId = (p: Pick<Peripheral, 'id'>) => `ext:${p.id}`;
export const isPeripheralPart = (id: string | null | undefined) => !!id && id.startsWith('ext:');
/** The part a peripheral is picked as: an external drive is its drive (Storage panel), others their own. */
export const shelfPartId = (p: Pick<Peripheral, 'id' | 'drive'>) => (p.drive ? `drive:${p.drive}` : peripheralPartId(p));

/** Spec-card rows: identity, ids, bus and speed, where it is reachable. */
export function peripheralSpecs(p: Peripheral, drive?: StorageDrive): [string, string][] {
  const rows: [string, string][] = [['Type', KIND_LABEL[p.kind]]];
  if (p.vendor) rows.push(['Vendor', p.vendor]);
  if (p.vendorId && p.productId) rows.push(['Vendor / product ID', `${p.vendorId}:${p.productId}`]);
  rows.push(['Bus', busSpeed(p)]);
  if (p.bus === 'usb' && p.id.startsWith('usb:') && /^\d+-[\d.]+$/.test(p.id.slice(4))) rows.push(['Port', p.id.slice(4)]);
  if (drive) rows.push(['Capacity', capacityStr(drive.size)]);
  if (p.path) rows.push([p.path.startsWith('/dev/') ? 'Device' : 'Mounted at', p.path]);
  else if (p.drive) rows.push(['Mounted at', 'Not mounted']);
  return rows;
}

/** The connection rows an external drive's Storage panel adds. */
export const connectionRows = (p: Peripheral): [string, string][] => peripheralSpecs(p).filter(([k]) => k === 'Vendor / product ID' || k === 'Bus' || k === 'Port').map(([k, v]) => [k === 'Vendor / product ID' ? 'Enclosure ID' : k, v]);

/**
 * Parts-list entries: one per peripheral except external drives, which are already listed as
 * their drive. A USB accelerator the card classifier also named (`card:usb:<vid>:<pid>`) is
 * listed once, as the peripheral.
 */
export function withPeripherals<P extends { id: string }>(parts: P[], peripherals: Peripheral[] | undefined): (P | PartDef)[] {
  if (!peripherals?.length) return parts;
  const ids = new Set(peripherals.map((p) => (p.vendorId && p.productId ? `card:usb:${p.vendorId}:${p.productId}` : '')));
  const own: PartDef[] = peripherals.filter((p) => !p.drive).map((p) => ({ id: peripheralPartId(p), kind: 'external', label: p.name, sub: p.path ?? p.id, specs: peripheralSpecs(p) }));
  return [...parts.filter((p) => !ids.has(p.id)), ...own];
}

/** Short lettering for the device's own face. */
export function shelfLabel(p: Peripheral): string {
  const n = p.name.replace(/\s*\([^)]*\)\s*/g, ' ').trim();
  return (n.length > 22 ? `${n.slice(0, 21).trim()}…` : n).toUpperCase();
}
