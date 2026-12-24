import 'server-only';
import { access, readdir, readFile } from 'node:fs/promises';
import path from 'node:path';
import type { PciDevice, UsbDevice } from '@/lib/hardware/cards';

/**
 * PCI devices from Linux sysfs (`/sys/bus/pci/devices/<address>/{vendor,device,class}`), for
 * naming expansion cards (`src/lib/hardware/cards.ts`). Read-only, a bounded number of small
 * files. Virtual functions (a `physfn` link) are skipped. The slot list tells
 * cards in a physical slot from onboard controllers when the firmware describes its slots
 * (`/sys/bus/pci/slots/<n>/address`). USB ids come from `/sys/bus/usb/devices/<n>/idVendor`.
 * Other platforms simply get nothing.
 *
 * Runtime `/sys` paths, never project files: `turbopackIgnore` keeps Next's file tracing from
 * copying the project into the server build (see e2e/build.spec.ts).
 */

const MAX_DEVICES = 128;
const ADDRESS = /^[0-9a-f]{4}:[0-9a-f]{2}:[0-9a-f]{2}\.[0-7]$/i;
/** Display, network, mass storage, processing accelerators, other system peripherals. */
const WANTED_CLASS = /^0x(02|01|03|12|08)/;

async function read(file: string) {
  try {
    return (await readFile(/*turbopackIgnore: true*/ file, 'utf8')).trim();
  } catch {
    return null;
  }
}

async function exists(file: string) {
  try {
    await access(/*turbopackIgnore: true*/ file);
    return true;
  } catch {
    return false;
  }
}

/** Slot addresses ("0000:3b:00") the firmware lists, or null when it lists none. */
async function slotAddresses(root: string): Promise<Set<string> | null> {
  try {
    const slots = (await readdir(/*turbopackIgnore: true*/ root)).slice(0, 64);
    const out = new Set<string>();
    for (const s of slots) {
      const a = await read(path.join(/*turbopackIgnore: true*/ root, s, 'address'));
      if (a) out.add(a.toLowerCase());
    }
    return out.size ? out : null;
  } catch {
    return null;
  }
}

export async function readPci(root = '/sys/bus/pci/devices', slotsRoot = '/sys/bus/pci/slots'): Promise<PciDevice[]> {
  let names: string[];
  try {
    names = (await readdir(/*turbopackIgnore: true*/ root)).filter((n) => ADDRESS.test(n)).sort().slice(0, MAX_DEVICES);
  } catch {
    return [];
  }
  const slots = await slotAddresses(slotsRoot);
  const out: PciDevice[] = [];
  for (const name of names) {
    const dir = path.join(/*turbopackIgnore: true*/ root, name);
    const [vendor, device, cls] = await Promise.all([read(path.join(/*turbopackIgnore: true*/ dir, 'vendor')), read(path.join(/*turbopackIgnore: true*/ dir, 'device')), read(path.join(/*turbopackIgnore: true*/ dir, 'class'))]);
    if (!vendor || !device || !cls || !/^0x[0-9a-f]{4}$/i.test(vendor) || !/^0x[0-9a-f]{4}$/i.test(device) || !/^0x[0-9a-f]{6}$/i.test(cls)) continue;
    if (!WANTED_CLASS.test(cls)) continue;
    if (await exists(path.join(/*turbopackIgnore: true*/ dir, 'physfn'))) continue;
    out.push({ address: name.toLowerCase(), vendorId: vendor.slice(2).toLowerCase(), deviceId: device.slice(2).toLowerCase(), classId: cls.slice(2).toLowerCase(), inSlot: slots ? slots.has(name.toLowerCase().replace(/\.[0-7]$/, '')) : null });
  }
  return out;
}

export async function readUsb(root = '/sys/bus/usb/devices'): Promise<UsbDevice[]> {
  let names: string[];
  try {
    names = (await readdir(/*turbopackIgnore: true*/ root)).filter((n) => /^\d+-[\d.]+$/.test(n)).sort().slice(0, 64);
  } catch {
    return [];
  }
  const out: UsbDevice[] = [];
  for (const n of names) {
    const [v, p] = await Promise.all([read(path.join(/*turbopackIgnore: true*/ root, n, 'idVendor')), read(path.join(/*turbopackIgnore: true*/ root, n, 'idProduct'))]);
    if (v && p && /^[0-9a-f]{4}$/i.test(v) && /^[0-9a-f]{4}$/i.test(p)) out.push({ vendorId: v.toLowerCase(), productId: p.toLowerCase() });
  }
  return out;
}
