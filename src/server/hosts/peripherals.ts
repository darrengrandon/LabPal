import 'server-only';
import * as si from 'systeminformation';
import { readdir, readFile } from 'node:fs/promises';
import path from 'node:path';
import { bounded } from '@/lib/timeout';
import { detectPeripherals, type BluetoothIn, type Peripheral, type SerialIn, type ThunderboltIn, type UsbIn } from '@/lib/hardware/peripherals';
import type { StorageDrive } from '@/lib/hardware/storage';

/**
 * External peripherals for the Inspector's dock. systeminformation names the devices (`usb()`,
 * `serialPorts()`, `bluetoothDevices()`, `thunderbolt()`); Linux sysfs adds what it does not read:
 * the negotiated speed and whether the port is reachable from outside the case. Every source is
 * optional: a function missing from the installed systeminformation, unsupported on this OS,
 * failing or hung (bounded) simply contributes nothing. The classification is pure
 * (`src/lib/hardware/peripherals.ts`).
 *
 * Runtime `/sys` paths, never project files: `turbopackIgnore` keeps file tracing from shipping
 * the checkout (see e2e/build.spec.ts).
 */

const SOURCE_MS = 5000;
const PORT = /^\d+-[\d.]+$/;

type SiFn = (...args: unknown[]) => Promise<unknown>;

/** A systeminformation function by name, or null when this version or platform lacks it. */
function siFunction(name: 'usb' | 'serialPorts' | 'bluetoothDevices' | 'thunderbolt'): SiFn | null {
  try {
    const fn = (si as unknown as Record<string, unknown>)[name];
    return typeof fn === 'function' ? (fn as SiFn) : null;
  } catch {
    return null; // a module namespace (or a test mock) without the export
  }
}

async function call<T>(name: Parameters<typeof siFunction>[0]): Promise<T[]> {
  const fn = siFunction(name);
  if (!fn) return [];
  const r = await bounded(Promise.resolve().then(() => fn()), SOURCE_MS, []);
  return Array.isArray(r) ? (r as T[]) : [];
}

async function read(file: string) {
  try {
    return (await readFile(/*turbopackIgnore: true*/ file, 'utf8')).trim();
  } catch {
    return null;
  }
}

export type UsbPort = { port: string; bus: number | null; dev: number | null; vendorId: string; productId: string; speedMbps: number | null; removable: UsbIn['removable']; deviceClass: string | null; product: string | null; manufacturer: string | null; serial: string | null };

/** USB devices from sysfs (`/sys/bus/usb/devices/<bus>-<port>`): ids, speed, fixed or removable port. */
export async function readUsbPorts(root = '/sys/bus/usb/devices'): Promise<UsbPort[]> {
  let names: string[];
  try {
    names = (await readdir(/*turbopackIgnore: true*/ root)).filter((n) => PORT.test(n)).sort().slice(0, 64);
  } catch {
    return [];
  }
  const out: UsbPort[] = [];
  for (const n of names) {
    const dir = path.join(/*turbopackIgnore: true*/ root, n);
    const f = (a: string) => read(path.join(/*turbopackIgnore: true*/ dir, a));
    const [v, p, busnum, devnum, speed, removable, cls, product, manufacturer, serial] = await Promise.all([f('idVendor'), f('idProduct'), f('busnum'), f('devnum'), f('speed'), f('removable'), f('bDeviceClass'), f('product'), f('manufacturer'), f('serial')]);
    if (!v || !p || !/^[0-9a-f]{4}$/i.test(v) || !/^[0-9a-f]{4}$/i.test(p)) continue;
    const mbps = speed ? Number(speed) : NaN;
    out.push({
      port: n,
      bus: busnum ? Number(busnum) || null : null,
      dev: devnum ? Number(devnum) || null : null,
      vendorId: v.toLowerCase(),
      productId: p.toLowerCase(),
      speedMbps: Number.isFinite(mbps) && mbps > 0 ? mbps : null,
      removable: removable === 'removable' || removable === 'fixed' || removable === 'unknown' ? removable : null,
      deviceClass: cls && /^[0-9a-f]{2}$/i.test(cls) ? cls.toLowerCase() : null,
      product: product?.slice(0, 120) || null,
      manufacturer: manufacturer?.slice(0, 120) || null,
      serial: serial?.slice(0, 64) || null,
    });
  }
  return out;
}

type SiUsb = { id?: string | number | null; bus?: number | null; deviceId?: number | string | null; name?: string | null; type?: string | null; vendor?: string | null; manufacturer?: string | null; serialNumber?: string | null };

const ids = (id: SiUsb['id']) => {
  const m = typeof id === 'string' ? /^([0-9a-f]{4}):([0-9a-f]{4})$/i.exec(id) : null;
  return m ? { vendorId: m[1]!.toLowerCase(), productId: m[2]!.toLowerCase() } : null;
};

/** sysfs ports joined to systeminformation's names (by bus and device number); either alone works. */
export function joinUsb(ports: UsbPort[], list: SiUsb[]): UsbIn[] {
  const used = new Set<SiUsb>();
  const out: UsbIn[] = ports.map((p) => {
    const s = list.find((u) => !used.has(u) && u.bus === p.bus && Number(u.deviceId) === p.dev);
    if (s) used.add(s);
    return { port: p.port, bus: p.bus, dev: p.dev, vendorId: p.vendorId, productId: p.productId, name: s?.name || p.product, vendor: s?.vendor || null, manufacturer: p.manufacturer || s?.manufacturer || null, type: s?.type ?? null, deviceClass: p.deviceClass, speedMbps: p.speedMbps, removable: p.removable, serial: p.serial };
  });
  if (ports.length) return out;
  // No sysfs (macOS, Windows): systeminformation alone, without speed or port placement.
  for (const u of list) {
    const id = ids(u.id);
    if (!id) continue;
    out.push({ port: null, bus: u.bus ?? null, dev: typeof u.deviceId === 'number' ? u.deviceId : Number(u.deviceId) || null, ...id, name: u.name ?? null, vendor: u.vendor ?? null, manufacturer: u.manufacturer ?? null, type: u.type ?? null, deviceClass: null, speedMbps: null, removable: null, serial: u.serialNumber ?? null });
  }
  return out;
}

/** Everything external this host reports; drives come from the storage report for mount points. */
export async function readPeripherals(drives: StorageDrive[] | undefined): Promise<Peripheral[]> {
  const [ports, usb, serial, bluetooth, thunderbolt] = await Promise.all([bounded(readUsbPorts(), SOURCE_MS, []), call<SiUsb>('usb'), call<SerialIn>('serialPorts'), call<BluetoothIn>('bluetoothDevices'), call<ThunderboltIn>('thunderbolt')]);
  return detectPeripherals({ usb: joinUsb(ports, usb), serial, bluetooth, thunderbolt, ...(drives ? { drives } : {}) });
}
