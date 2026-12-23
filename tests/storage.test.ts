import { describe, expect, it } from 'vitest';
import { brandOf, cleanModel, driveUsage, joinStorage, parseMdstat, partOf, type BlockIn, type FsIn, type LayoutIn } from '@/lib/hardware/storage';

const GB = 1e9;
const blk = (b: Partial<BlockIn> & { name: string }): BlockIn => ({ type: 'part', fsType: '', mount: '', size: 0, physical: '', label: '', model: '', serial: '', removable: false, protocol: '', device: '', ...b });
const lay = (l: Partial<LayoutIn> & { device: string }): LayoutIn => ({ type: '', name: '', vendor: '', size: 0, serialNum: '', interfaceType: '', smartStatus: 'unknown', temperature: null, ...l });
const fsz = (f: Partial<FsIn> & { fs: string; mount: string }): FsIn => ({ type: 'ext4', size: 0, used: 0, available: 0, ...f });

describe('parseMdstat', () => {
  const text = `Personalities : [raid1] [raid6] [raid5] [raid4]
md2 : active raid5 sata1p3[0] sata4p3[3] sata3p3[2] sata2p3[1]
      35134148352 blocks super 1.2 level 5, 64k chunk, algorithm 2 [4/4] [UUUU]

md1 : active raid1 sda2[0] sdb2[1](F)
      2097088 blocks [2/1] [U_]

md0 : active raid1 nvme0n1p2[0] nvme1n1p2[1]
      937560064 blocks super 1.2 [2/2] [UU]
      bitmap: 1/7 pages [4KB], 65536KB chunk

unused devices: <none>`;
  it('reads arrays, levels, members and degraded state', () => {
    expect(parseMdstat(text)).toEqual([
      { name: 'md2', level: 'raid5', members: ['sata1p3', 'sata4p3', 'sata3p3', 'sata2p3'], degraded: false },
      { name: 'md1', level: 'raid1', members: ['sda2', 'sdb2'], degraded: true },
      { name: 'md0', level: 'raid1', members: ['nvme0n1p2', 'nvme1n1p2'], degraded: false },
    ]);
  });
  it('empty or missing mdstat yields no arrays', () => {
    expect(parseMdstat('')).toEqual([]);
    expect(parseMdstat('Personalities :\nunused devices: <none>\n')).toEqual([]);
  });
});

describe('helpers', () => {
  it('partition → parent disk', () => {
    expect(['sda1', 'sdp1', 'sdaa3', 'nvme0n1p2', 'nvme0n10p1', 'mmcblk0p1', 'md2p1', 'sda'].map(partOf)).toEqual(['sda', 'sdp', 'sdaa', 'nvme0n1', 'nvme0n10', 'mmcblk0', 'md2', null]);
  });
  it('brands from vendor or model prefix; models lose udev underscores', () => {
    expect(brandOf('SKHynix_HFM512GD3HX015N')).toBe('SK hynix');
    expect(brandOf('Samsung SSD 990 PRO 2TB')).toBe('Samsung');
    expect(brandOf('WDC WD120EFBX-68B0EN0')).toBe('Western Digital');
    expect(brandOf('ST8000VN004-3CP101')).toBe('Seagate');
    expect(brandOf('CT1000P3SSD8')).toBe('Crucial');
    expect(brandOf('Whatever 9000', 'ATA')).toBeNull();
    expect(brandOf('X', 'Sabrent')).toBe('Sabrent');
    expect(cleanModel('SKHynix_HFM512GD3HX015N')).toBe('SKHynix HFM512GD3HX015N');
  });
});

describe('joinStorage', () => {
  it('this laptop: one NVMe, ESP + root, loops and zram ignored', () => {
    const r = joinStorage({
      layout: [lay({ device: '/dev/nvme0n1', type: 'NVMe', name: 'SKHynix_HFM512GD3HX015N', size: 512110190592, interfaceType: 'PCIe', serialNum: 'SN123' })],
      blocks: [
        blk({ name: 'nvme0n1', type: 'disk', size: 512110190592, physical: 'SSD', protocol: 'nvme', device: '/dev/nvme0n1' }),
        blk({ name: 'zram0', type: 'disk', fsType: 'swap', mount: '[SWAP]', size: 8226430976, physical: 'SSD', device: '/dev/zram0' }),
        blk({ name: 'loop0', type: 'loop', fsType: 'squashfs', mount: '/snap/bare/5', size: 4096 }),
        blk({ name: 'nvme0n1p1', fsType: 'vfat', mount: '/boot/efi', size: 209715200, protocol: 'nvme', device: '/dev/nvme0n1' }),
        blk({ name: 'nvme0n1p5', fsType: 'ext4', mount: '/', size: 511899074560, label: 'kubuntu_2604', protocol: 'nvme', device: '/dev/nvme0n1' }),
      ],
      fs: [fsz({ fs: '/dev/nvme0n1p5', mount: '/', size: 502717620224, used: 171795533824, available: 305346428928 }), fsz({ fs: 'efivarfs', type: 'efivarfs', mount: '/sys/firmware/efi/efivars', size: 251804, used: 139588 }), fsz({ fs: '/dev/nvme0n1p1', type: 'vfat', mount: '/boot/efi', size: 205520896, used: 8445952, available: 197074944 })],
    });
    expect(r.arrays).toEqual([]);
    expect(r.drives).toHaveLength(1);
    const d = r.drives[0]!;
    expect(d).toMatchObject({ name: 'nvme0n1', kind: 'nvme', interface: 'NVMe (PCIe)', model: 'SKHynix HFM512GD3HX015N', brand: 'SK hynix', serial: 'SN123', smart: 'unknown', raid: null });
    expect(d.partitions.map((p) => [p.name, p.mount, p.label, p.used])).toEqual([
      ['nvme0n1p1', '/boot/efi', null, 8445952],
      ['nvme0n1p5', '/', 'kubuntu_2604', 171795533824],
    ]);
    expect(driveUsage(d)).toEqual({ used: 8445952 + 171795533824, available: 197074944 + 305346428928 });
  });

  it('Raspberry Pi 5: microSD boot + NVMe HAT, eMMC recognised by its boot partitions', () => {
    const r = joinStorage({
      layout: [lay({ device: '/dev/mmcblk0', type: 'SD', name: 'SC64G', size: 64 * GB }), lay({ device: '/dev/nvme0n1', type: 'NVMe', name: 'Samsung SSD 980 500GB', size: 500 * GB, temperature: 41 })],
      blocks: [
        blk({ name: 'mmcblk0', type: 'disk', size: 64 * GB, removable: false }),
        blk({ name: 'mmcblk0p1', fsType: 'vfat', mount: '/boot/firmware', size: 0.5 * GB, label: 'bootfs' }),
        blk({ name: 'mmcblk0p2', fsType: 'ext4', mount: '/', size: 63.5 * GB, label: 'rootfs' }),
        blk({ name: 'nvme0n1', type: 'disk', size: 500 * GB, physical: 'SSD', protocol: 'nvme' }),
        blk({ name: 'nvme0n1p1', fsType: 'ext4', mount: '/srv/data', size: 500 * GB, label: 'data' }),
      ],
      fs: [fsz({ fs: '/dev/mmcblk0p2', mount: '/', size: 62 * GB, used: 20 * GB, available: 42 * GB }), fsz({ fs: '/dev/nvme0n1p1', mount: '/srv/data', size: 490 * GB, used: 100 * GB, available: 390 * GB })],
    });
    expect(r.drives.map((d) => [d.name, d.kind, d.interface, d.temp])).toEqual([
      ['mmcblk0', 'sd', 'SD card', null],
      ['nvme0n1', 'nvme', 'NVMe (PCIe)', 41],
    ]);
    expect(r.drives[0]!.partitions.map((p) => p.label)).toEqual(['bootfs', 'rootfs']);
    const emmc = joinStorage({ layout: [], blocks: [blk({ name: 'mmcblk1', type: 'disk', size: 32 * GB }), blk({ name: 'mmcblk1boot0', type: 'disk', size: 4e6 }), blk({ name: 'mmcblk1boot1', type: 'disk', size: 4e6 })], fs: [] });
    expect(emmc.drives.map((d) => [d.name, d.kind])).toEqual([['mmcblk1', 'emmc']]);
  });

  it('NAS: four HDDs, system RAID 1 and data RAID 5 joined to members and mounts', () => {
    const disks = ['sda', 'sdb', 'sdc', 'sdd'];
    const r = joinStorage({
      layout: disks.map((n) => lay({ device: `/dev/${n}`, type: 'HD', name: 'WDC WD120EFBX-68B0EN0', size: 12e12, interfaceType: 'SATA', smartStatus: 'Ok', temperature: 36 })),
      blocks: [
        ...disks.flatMap((n) => [blk({ name: n, type: 'disk', size: 12e12, physical: 'HDD', protocol: 'sata' }), blk({ name: `${n}1`, fsType: 'linux_raid_member', size: 8e9 }), blk({ name: `${n}3`, fsType: 'linux_raid_member', size: 11.99e12 })]),
        blk({ name: 'md0', type: 'raid1', fsType: 'ext4', mount: '/', size: 8e9 }),
        blk({ name: 'md2', type: 'raid5', fsType: 'btrfs', mount: '/volume1', size: 35.97e12 }),
      ],
      fs: [fsz({ fs: '/dev/md0', mount: '/', size: 8e9, used: 2e9, available: 6e9 }), fsz({ fs: '/dev/md2', type: 'btrfs', mount: '/volume1', size: 35.97e12, used: 22e12, available: 13.97e12 })],
      md: parseMdstat('md0 : active raid1 sda1[0] sdb1[1] sdc1[2] sdd1[3]\n  8e9 blocks [4/4] [UUUU]\nmd2 : active raid5 sda3[0] sdb3[1] sdc3[2] sdd3[3]\n  x blocks [4/4] [UUUU]\n'),
    });
    expect(r.drives.map((d) => [d.name, d.kind, d.smart, d.brand])).toEqual(disks.map((n) => [n, 'hdd', 'ok', 'Western Digital']));
    expect(r.drives[2]!.partitions.map((p) => [p.name, p.raid, p.mount])).toEqual([
      ['sdc1', 'md0', null],
      ['sdc3', 'md2', null],
    ]);
    expect(r.arrays).toEqual([
      { name: 'md0', level: 'raid1', members: ['sda1', 'sdb1', 'sdc1', 'sdd1'], size: 8e9, mount: '/', used: 2e9, available: 6e9, degraded: false },
      { name: 'md2', level: 'raid5', members: ['sda3', 'sdb3', 'sdc3', 'sdd3'], size: 35.97e12, mount: '/volume1', used: 22e12, available: 13.97e12, degraded: false },
    ]);
    // Members carry no direct usage; the array does.
    expect(driveUsage(r.drives[0]!)).toBeNull();
  });

  it('USB sticks and SATA SSDs; swap is not a mount', () => {
    const r = joinStorage({
      layout: [lay({ device: '/dev/sdb', type: 'SSD', name: 'SanDisk 3.2Gen1', interfaceType: 'USB', size: 64 * GB }), lay({ device: '/dev/sda', type: 'SSD', name: 'CT1000MX500SSD1', interfaceType: 'SATA', size: 1000 * GB, smartStatus: 'Predicted Failure' })],
      blocks: [blk({ name: 'sda', type: 'disk', size: 1000 * GB, physical: 'SSD', protocol: 'sata' }), blk({ name: 'sda2', fsType: 'swap', mount: '[SWAP]', size: 8 * GB }), blk({ name: 'sdb', type: 'disk', size: 64 * GB, protocol: 'usb', removable: true })],
      fs: [],
    });
    expect(r.drives.map((d) => [d.name, d.kind, d.interface, d.removable, d.smart])).toEqual([
      ['sda', 'ssd', 'SATA', false, 'failing'],
      ['sdb', 'usb', 'USB', true, 'unknown'],
    ]);
    expect(r.drives[0]!.partitions[0]).toMatchObject({ name: 'sda2', fsType: 'swap', mount: null });
  });
});

describe('ingest schema', () => {
  it('accepts a storage report and bounds it', async () => {
    const { telemetrySchema } = await import('@/lib/schemas');
    const { demoStorage } = await import('@/server/demo/storage');
    const base = { cpu: 1, memUsed: 1, memTotal: 2, temp: null, rx: 0, tx: 0, linkUp: true, uptimeSec: 1, load: null, disks: [] };
    for (const id of ['pi-witness', 'tiny-01', 'vault', 'atlas', 'edge-01']) {
      const storage = demoStorage(id, [{ mount: '/', size: 1e11, frac: 0.5 }], () => 0.5)!;
      expect(telemetrySchema.safeParse({ ...base, storage }).success, id).toBe(true);
    }
    const bad = demoStorage('vault', [], () => 0.5)!;
    bad.drives[0]!.name = '../../etc';
    expect(telemetrySchema.safeParse({ ...base, storage: bad }).success).toBe(false);
    expect(telemetrySchema.safeParse(base).success).toBe(true);
  });

  it('demo drives: RAID members point at arrays that exist, usage follows disks', async () => {
    const { demoStorage } = await import('@/server/demo/storage');
    const r = demoStorage('vault', [{ mount: '/volume1', size: 32e12, frac: 0.5 }], () => 0.5)!;
    expect(r.drives).toHaveLength(4);
    expect(r.drives.every((d) => d.kind === 'hdd')).toBe(true);
    const names = new Set(r.arrays.map((a) => a.name));
    for (const p of r.drives.flatMap((d) => d.partitions)) if (p.raid && p.raid !== 'md1') expect(names.has(p.raid)).toBe(true);
    expect(r.arrays.find((a) => a.mount === '/volume1')).toMatchObject({ level: 'raid5', used: 16e12, available: 16e12, members: ['sata1p3', 'sata2p3', 'sata3p3', 'sata4p3'] });
    expect(demoStorage('core-sw', [], () => 0.5)).toBeUndefined();
    const pi = demoStorage('pi-witness', [], () => 0.5)!;
    expect(pi.drives.map((d) => d.kind)).toEqual(['sd', 'nvme']);
  });
});
