import { afterEach, describe, expect, it, vi } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { busSpeed, classifyUsb, connectionRows, detectPeripherals, peripheralSpecs, shelfPartId, withPeripherals, type Peripheral, type UsbIn } from '@/lib/hardware/peripherals';
import { dockAssembly, dockedAssembly, dockTurn, deviceShapes } from '@/lib/hardware/dock';
import { boundsOf, modelBounds, partBounds, type AssemblyModel } from '@/lib/hardware/shapes';
import { resolveProfile } from '@/lib/hardware/registry';
import { buildAssembly } from '@/lib/hardware/assemblies';
import { fittedAssembly } from '@/lib/hardware/drives';
import type { StorageDrive } from '@/lib/hardware/storage';
import { telemetrySchema } from '@/lib/schemas';
import { DEMO_HOSTS } from '@/server/demo/seed';
import { demoStorage } from '@/server/demo/storage';

const usb = (o: Partial<UsbIn>): UsbIn => ({ port: '1-2', bus: 1, dev: 3, vendorId: '0000', productId: '0000', name: null, vendor: null, manufacturer: null, type: null, deviceClass: '00', speedMbps: 480, removable: 'removable', serial: null, ...o });

const drive = (o: Partial<StorageDrive>): StorageDrive => ({ name: 'sdb', device: '/dev/sdb', kind: 'usb', interface: 'USB', model: 'Samsung SSD 990 PRO 1TB', brand: 'Samsung', serial: 'S6Z1', size: 1e12, removable: true, temp: null, smart: 'unknown', raid: null, partitions: [{ name: 'sdb1', label: null, fsType: 'ext4', mount: '/mnt/scratch', size: 1e12, used: null, available: null, raid: null }], ...o });

describe('classifyUsb', () => {
  it('never lists root hubs, hubs or devices on fixed (built-in) ports', () => {
    expect(classifyUsb(usb({ vendorId: '1d6b', productId: '0003', name: '3.0 root hub', type: 'Hub' }))).toBeNull();
    expect(classifyUsb(usb({ vendorId: '05e3', productId: '0610', name: 'USB2.1 Hub', deviceClass: '09' }))).toBeNull();
    expect(classifyUsb(usb({ vendorId: '30c9', productId: '0014', name: 'Integrated Camera', type: 'Camera', removable: 'fixed' }))).toBeNull();
    // Unknown device, port placement unknown (no sysfs): not listed rather than guessed.
    expect(classifyUsb(usb({ vendorId: '1234', productId: '5678', name: 'Thing', removable: null }))).toBeNull();
  });

  it.each([
    [{ vendorId: '18d1', productId: '9302' }, 'accelerator', 'Coral USB Accelerator'],
    [{ vendorId: '1a6e', productId: '089a' }, 'accelerator', 'Coral USB Accelerator'],
    [{ vendorId: '1cf1', productId: '0030', name: 'ConBee II' }, 'zigbee', 'ConBee II'],
    [{ vendorId: '10c4', productId: 'ea60', name: 'Sonoff Zigbee 3.0 USB Dongle Plus' }, 'zigbee', 'Sonoff Zigbee 3.0 USB Dongle Plus'],
    [{ vendorId: '10c4', productId: 'ea60', name: 'SkyConnect v1.0' }, 'zigbee', 'SkyConnect v1.0'],
    [{ vendorId: '10c4', productId: 'ea60', name: 'CP2102N USB to UART Bridge Controller' }, 'serial', 'CP2102N USB to UART Bridge Controller'],
    [{ vendorId: '0658', productId: '0200' }, 'zwave', 'Z-Wave USB stick (Sigma Designs UZB)'],
    [{ vendorId: '1a86', productId: '55d4', name: 'Zooz 800 Z-Wave Stick' }, 'zwave', 'Zooz 800 Z-Wave Stick'],
    [{ vendorId: '0bda', productId: '2838', name: 'RTL2838UHIDIR' }, 'sdr', 'RTL2838 SDR receiver'],
    [{ vendorId: '051d', productId: '0002', name: 'Back-UPS XS 1500G FW:947.d10 .D USB FW:d10' }, 'ups', 'Back-UPS XS 1500G FW:947.d10 .D USB FW:d10'],
    [{ vendorId: '0764', productId: '0501', name: '' }, 'ups', 'CyberPower UPS'],
    [{ vendorId: '1050', productId: '0407', name: 'YubiKey OTP+FIDO+CCID' }, 'security-key', 'YubiKey OTP+FIDO+CCID'],
    [{ vendorId: '0bda', productId: '9210', name: 'RTL9210 NVME' }, 'storage', 'NVMe enclosure (Realtek RTL9210)'],
    [{ vendorId: '1058', productId: '25a2', name: 'Elements 25A2', type: 'Storage' }, 'storage', 'Elements 25A2'],
    [{ vendorId: '046d', productId: 'c52b', name: 'USB Receiver', type: 'Keyboard' }, 'usb', 'USB Receiver'],
  ] as const)('%o is %s', (ids, kind, name) => {
    const c = classifyUsb(usb(ids));
    expect(c?.kind).toBe(kind);
    expect(c?.name).toBe(name);
  });

  it('tells NVMe enclosures, flash sticks and portable drives apart', () => {
    expect(classifyUsb(usb({ vendorId: '152d', productId: '0583' }))?.form).toBe('nvme');
    expect(classifyUsb(usb({ vendorId: '0781', productId: '5581', name: 'Cruzer Blade', type: 'Storage' }))?.form).toBe('stick');
    expect(classifyUsb(usb({ vendorId: '0bc2', productId: '2344', name: 'One Touch HDD', type: 'Storage' }))?.form).toBe('portable');
  });
});

describe('detectPeripherals', () => {
  it('reports nothing when nothing is plugged in', () => {
    expect(detectPeripherals({})).toEqual([]);
    expect(detectPeripherals({ usb: [usb({ vendorId: '1d6b', productId: '0002', type: 'Hub' })], serial: [{ device: '/dev/ttyS0', name: null, manufacturer: null, vendorId: null, productId: null, type: 'onboard' }], thunderbolt: [{ name: '0-0', uuid: 'x', bus: 0, type: 'host', speed: 40 }], bluetooth: [{ name: 'Phone', manufacturer: null, macDevice: 'aa:bb', type: 'Phone', connected: false }] })).toEqual([]);
  });

  it('adds a USB serial port to the matching USB device (a Zigbee stick and its tty)', () => {
    const out = detectPeripherals({
      usb: [usb({ port: '1-4', vendorId: '10c4', productId: 'ea60', name: 'Sonoff Zigbee 3.0 USB Dongle Plus', speedMbps: 12 })],
      serial: [{ device: '/dev/ttyUSB0', name: 'Sonoff Zigbee 3.0 USB Dongle Plus', manufacturer: 'ITead', vendorId: '10c4', productId: 'EA60', type: 'usb' }],
    });
    expect(out).toEqual([{ id: 'usb:1-4', bus: 'usb', kind: 'zigbee', name: 'Sonoff Zigbee 3.0 USB Dongle Plus', vendor: null, vendorId: '10c4', productId: 'ea60', speedMbps: 12, path: '/dev/ttyUSB0' }]);
  });

  it('lists a USB serial port on its own when the USB list is unavailable', () => {
    const out = detectPeripherals({ serial: [{ device: '/dev/ttyACM0', name: 'ConBee II', manufacturer: 'dresden elektronik', vendorId: '1cf1', productId: '0030', type: 'usb' }] });
    expect(out).toMatchObject([{ id: 'tty:ttyACM0', bus: 'serial', kind: 'zigbee', path: '/dev/ttyACM0' }]);
  });

  it('joins an external drive to its block device by serial, never reporting the serial', () => {
    const out = detectPeripherals({ usb: [usb({ port: '2-3', vendorId: '0bda', productId: '9210', serial: 'S6Z1', speedMbps: 10000 })], drives: [drive({ name: 'sdc', serial: 'zzz' }), drive({ name: 'sdb', serial: 'S6Z1' })] });
    expect(out[0]).toMatchObject({ kind: 'storage', drive: 'sdb', path: '/mnt/scratch', form: 'nvme' });
    expect(JSON.stringify(out)).not.toContain('S6Z1');
  });

  it('pairs the only external drive with the only USB storage device when serials differ', () => {
    const out = detectPeripherals({ usb: [usb({ vendorId: '1058', productId: '25a2', name: 'Elements', type: 'Storage', serial: 'bridge' })], drives: [drive({ serial: 'disk', model: 'WDC WD20', partitions: [] })] });
    expect(out[0]).toMatchObject({ drive: 'sdb', path: null, form: 'portable' });
    expect(peripheralSpecs(out[0]!)).toContainEqual(['Mounted at', 'Not mounted']);
  });

  it('adds Thunderbolt devices (dock or eGPU, never the host controller) and connected Bluetooth devices', () => {
    const out = detectPeripherals({
      thunderbolt: [
        { name: '0-0', uuid: 'host', bus: 0, type: 'host', speed: 40 },
        { name: 'TS4', uuid: 'aa-bb', bus: 0, type: 'device', speed: 40 },
        { name: 'Razer Core X', uuid: 'cc-dd', bus: 0, type: 'device', speed: 40 },
      ],
      bluetooth: [{ name: 'MX Keys', manufacturer: 'Logitech', macDevice: 'AA:BB:CC:DD:EE:FF', type: 'Keyboard', connected: true }],
    });
    expect(out.map((p) => [p.id, p.kind, p.speedMbps])).toEqual([
      ['tb:0-aa-bb', 'dock', 40000],
      ['tb:0-cc-dd', 'egpu', 40000],
      ['bt:aa:bb:cc:dd:ee:ff', 'bluetooth', null],
    ]);
  });

  it('every demo peripheral passes the ingest schema, and the demo hosts carry the documented devices', () => {
    const by = (id: string) => DEMO_HOSTS.find((h) => h.id === id)!.hw.peripherals ?? [];
    expect(by('tiny-01').map((p) => p.kind)).toEqual(['accelerator', 'zigbee']);
    expect(by('forge').map((p) => [p.kind, p.drive])).toEqual([['storage', 'sdb']]);
    expect(by('atlas').map((p) => p.kind)).toEqual(['ups']);
    // Hosts that report none get none.
    for (const id of ['pi-witness', 'vault', 'edge-01', 'core-sw']) expect(by(id)).toEqual([]);
    const shape = telemetrySchema.shape.hw.unwrap().shape.peripherals;
    for (const h of DEMO_HOSTS) expect(shape.safeParse(h.hw.peripherals).success, h.id).toBe(true);
    expect(shape.safeParse([{ ...by('tiny-01')[0], id: '../../x y' }]).success).toBe(false);
  });
});

describe('presentation', () => {
  it('names the bus and speed', () => {
    expect([1.5, 12, 480, 5000, 10000, 20000, null].map((s) => busSpeed({ bus: 'usb', speedMbps: s }))).toEqual(['USB 1.1, 1.5 Mbit/s', 'USB 1.1, 12 Mbit/s', 'USB 2.0, 480 Mbit/s', 'USB 3.2 Gen 1, 5 Gbit/s', 'USB 3.2 Gen 2, 10 Gbit/s', 'USB 3.2 Gen 2×2, 20 Gbit/s', 'USB']);
    expect(busSpeed({ bus: 'thunderbolt', speedMbps: 40000 })).toBe('Thunderbolt, 40 Gbit/s');
  });

  it('spec card: type, vendor, ids, bus, port and the tty', () => {
    const p = DEMO_HOSTS.find((h) => h.id === 'tiny-01')!.hw.peripherals![1]!;
    expect(peripheralSpecs(p)).toEqual([
      ['Type', 'Zigbee coordinator'],
      ['Vendor', 'Silicon Labs'],
      ['Vendor / product ID', '10c4:ea60'],
      ['Bus', 'USB 1.1, 12 Mbit/s'],
      ['Port', '1-4'],
      ['Device', '/dev/ttyUSB0'],
    ]);
    const enclosure = DEMO_HOSTS.find((h) => h.id === 'forge')!.hw.peripherals![0]!;
    expect(connectionRows(enclosure)).toEqual([['Enclosure ID', '0bda:9210'], ['Bus', 'USB 3.2 Gen 2, 10 Gbit/s'], ['Port', '2-3']]);
  });

  it('parts list: one entry per peripheral, a USB accelerator once, external drives as their drive', () => {
    const tiny = DEMO_HOSTS.find((h) => h.id === 'tiny-01')!.hw.peripherals!;
    const parts = withPeripherals([{ id: 'cpu' }, { id: 'card:usb:18d1:9302' }], tiny);
    expect(parts.map((p) => p.id)).toEqual(['cpu', 'ext:usb:2-1', 'ext:usb:1-4']);
    const forge = DEMO_HOSTS.find((h) => h.id === 'forge')!.hw.peripherals!;
    expect(withPeripherals([{ id: 'drive:sdb' }], forge).map((p) => p.id)).toEqual(['drive:sdb']);
    const none = [{ id: 'cpu' }];
    expect(withPeripherals(none, undefined)).toBe(none);
  });
});

describe('3D dock', () => {
  const demo = (id: string) => DEMO_HOSTS.find((h) => h.id === id)!;
  const modelOf = (id: string): AssemblyModel => {
    const h = demo(id);
    const base = buildAssembly(resolveProfile(h).profile, h.hw);
    return fittedAssembly(`dock-${id}`, base, demoStorage(h.id, h.disks, () => 0.5))?.model ?? base;
  };

  it('adds nothing for a host without peripherals', () => {
    const m = modelOf('pi-witness');
    expect(dockedAssembly(m, undefined)).toEqual({ model: m, links: [], footprints: [] });
    expect(dockAssembly(m, []).model).toBe(m);
  });

  it.each(['tiny-01', 'forge', 'atlas'])('%s: each peripheral stands on a shelf beside the case, linked to it', (id) => {
    const m = modelOf(id);
    const peripherals = demo(id).hw.peripherals!;
    const { model, links, footprints } = dockAssembly(m, peripherals);
    const caseB = modelBounds(m);
    const pb = partBounds(model);
    const shelf = footprints[1]!;
    expect(footprints[0]).toEqual(caseB);
    // Beside the case, on the side to the right of the default camera, never inside it.
    const sideOf = { 0: shelf.min[0] - caseB.max[0], 90: caseB.min[2] - shelf.max[2], 180: caseB.min[0] - shelf.max[0], 270: shelf.min[2] - caseB.max[2] }[dockTurn(m.view)];
    expect(sideOf).toBeGreaterThan(0);
    expect(links).toHaveLength(peripherals.length);
    const within = (v: number, k: 0 | 2, lo: { min: number[]; max: number[] }) => v >= lo.min[k]! - 0.01 && v <= lo.max[k]! + 0.01;
    for (const p of peripherals) {
      const b = pb.get(shelfPartId(p))!;
      expect(b, p.id).toBeDefined();
      expect(b.min[1]).toBeGreaterThanOrEqual(shelf.max[1] - 0.01); // on the shelf, nothing floats or sinks
      for (const k of [0, 2] as const) expect(within(b.min[k]!, k, shelf) && within(b.max[k]!, k, shelf), `${p.id} on the shelf along ${k}`).toBe(true);
      const l = links.find((x) => x.part === shelfPartId(p))!;
      // Leaves the case on its face, ends at the device's connector.
      const start = l.points[0]!;
      expect([0, 2].some((k) => Math.abs(start[k]! - caseB.min[k]!) < 0.01 || Math.abs(start[k]! - caseB.max[k]!) < 0.01)).toBe(true);
      const end = l.points.at(-1)!;
      expect(Math.min(...[0, 2].map((k) => Math.max(0, b.min[k]! - end[k]!, end[k]! - b.max[k]!)))).toBeLessThan(0.6);
    }
    // The case itself is unchanged; only parts were added.
    expect(model.parts.slice(0, m.parts.length)).toEqual(m.parts);
  });

  it('an external drive is drawn as its drive part (its Storage panel opens on click)', () => {
    const { model } = dockAssembly(modelOf('forge'), demo('forge').hw.peripherals!);
    expect(model.parts.some((p) => p.id === 'drive:sdb')).toBe(true);
    expect(model.parts.some((p) => p.id === 'ext:usb:2-3')).toBe(false);
  });

  it('stands to the right of the default camera: +x from the front, behind a tower seen from its side', () => {
    expect(dockTurn(undefined)).toBe(0);
    expect(dockTurn([1, 0.3, 0.42])).toBe(90); // tower seen through its open side: shelf at the rear
    expect(dockTurn([-1, 0.5, 0.5])).toBe(270);
    expect(dockTurn([-0.4, 0.5, -1])).toBe(180);
    const tower = modelOf('forge');
    const { footprints } = dockAssembly(tower, demo('forge').hw.peripherals!);
    expect(footprints[1]!.max[2]).toBeLessThan(modelBounds(tower).min[2]);
  });

  it('every kind has geometry at a plausible real size, connector end at x = 0', () => {
    const kinds: Peripheral['kind'][] = ['storage', 'zigbee', 'zwave', 'sdr', 'accelerator', 'ups', 'security-key', 'dock', 'egpu', 'serial', 'bluetooth', 'usb'];
    for (const kind of kinds) {
      const { shapes, size } = deviceShapes({ id: 'usb:1-1', bus: 'usb', kind, name: 'Device', vendor: null, vendorId: null, productId: null, speedMbps: null, path: null });
      const b = boundsOf(shapes);
      expect(b.min[1], kind).toBeGreaterThanOrEqual(-0.01);
      expect(b.min[0], kind).toBeGreaterThan(-10);
      expect(size[0], kind).toBeGreaterThan(30);
      expect(size[0], kind).toBeLessThan(400);
    }
  });

  it('is cached per model and peripheral set', () => {
    const m = modelOf('atlas');
    const p = demo('atlas').hw.peripherals!;
    expect(dockedAssembly(m, p)).toBe(dockedAssembly(m, [...p]));
  });
});

// ---- Collector: sysfs + systeminformation, every source optional ----

vi.mock('systeminformation', () => ({
  // Only usb() exists: serialPorts, bluetoothDevices and thunderbolt are missing from this "version".
  usb: async () => [
    { id: '18d1:9302', bus: 2, deviceId: 4, name: 'Coral', type: 'Vendor Specific Class', vendor: 'Google Inc.', manufacturer: 'Google Inc.', serialNumber: null },
    { id: '30c9:0014', bus: 3, deviceId: 3, name: 'Integrated Camera', type: 'Camera', vendor: 'Luxvisions', manufacturer: 'x', serialNumber: null },
  ],
}));

const tmp: string[] = [];
afterEach(() => {
  for (const d of tmp.splice(0)) fs.rmSync(d, { recursive: true, force: true });
});

function sysfs(devices: Record<string, Record<string, string>>) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'labpal-usb-'));
  tmp.push(root);
  for (const [name, attrs] of Object.entries(devices)) {
    fs.mkdirSync(path.join(root, name));
    for (const [k, v] of Object.entries(attrs)) fs.writeFileSync(path.join(root, name, k), `${v}\n`);
  }
  fs.mkdirSync(path.join(root, '2-1:1.0')); // interfaces are not devices
  fs.mkdirSync(path.join(root, 'usb2'));
  return root;
}

describe('collector', () => {
  it('reads speed and port placement from sysfs and joins systeminformation names by bus and device', async () => {
    const { readUsbPorts, joinUsb } = await import('@/server/hosts/peripherals');
    const root = sysfs({
      '2-1': { idVendor: '18d1', idProduct: '9302', busnum: '2', devnum: '4', speed: '5000', removable: 'removable', bDeviceClass: '00' },
      '3-8': { idVendor: '30c9', idProduct: '0014', busnum: '3', devnum: '3', speed: '480', removable: 'fixed', bDeviceClass: 'ef', product: 'Integrated Camera' },
      '3-9': { idVendor: 'zzzz', idProduct: '0000' },
    });
    const ports = await readUsbPorts(root);
    expect(ports.map((p) => [p.port, p.speedMbps, p.removable])).toEqual([
      ['2-1', 5000, 'removable'],
      ['3-8', 480, 'fixed'],
    ]);
    const si = await import('systeminformation');
    const joined = joinUsb(ports, await si.usb());
    expect(detectPeripherals({ usb: joined }).map((p) => [p.id, p.name, p.speedMbps])).toEqual([['usb:2-1', 'Coral USB Accelerator', 5000]]);
    expect(await readUsbPorts(path.join(root, 'missing'))).toEqual([]);
  });

  it('works from systeminformation alone, and skips functions this version lacks', async () => {
    const { joinUsb, readPeripherals } = await import('@/server/hosts/peripherals');
    const si = await import('systeminformation');
    const alone = joinUsb([], await si.usb());
    expect(alone.map((u) => [u.vendorId, u.productId, u.removable])).toEqual([
      ['18d1', '9302', null],
      ['30c9', '0014', null],
    ]);
    // The camera's port placement is unknown without sysfs, so only the known accelerator is listed.
    expect(detectPeripherals({ usb: alone }).map((p) => p.kind)).toEqual(['accelerator']);
    await expect(readPeripherals(undefined)).resolves.toBeInstanceOf(Array);
  });
});
