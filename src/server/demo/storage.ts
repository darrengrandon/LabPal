import 'server-only';
import type { FolderCategory, MountScan } from '@/lib/hardware/scan';
import type { SmartInfo } from '@/lib/hardware/smart';
import type { StorageDrive, StoragePartition, StorageReport } from '@/lib/hardware/storage';

const GB = 1e9;
const TB = 1e12;

type Usage = { mount: string; size: number; frac: number }[];
type PartSpec = { name: string; size: number; fsType: string | null; label?: string; mount?: string; raid?: string };
type DriveSpec = Omit<StorageDrive, 'device' | 'partitions' | 'raid' | 'temp' | 'smart' | 'health'> & { temp: number | null; parts: PartSpec[]; raid?: string; hours?: number; wear?: number };
type ArraySpec = { name: string; level: string; size: number; mount: string };

/** Drives per demo host. Usage comes from the host's `disks` so both views agree. */
type FolderSpec = [name: string, category: FolderCategory, share: number];

/** What fills each demo mount, as shares of its used space; the remainder is "everything else". */
const FOLDERS: Record<string, Record<string, FolderSpec[]>> = {
  'pi-witness': { '/': [['usr', 'os', 0.46], ['var', 'os', 0.21], ['home', 'home', 0.12], ['opt', 'os', 0.06]], '/srv/data': [['docker', 'docker', 0.52], ['backups', 'backups', 0.33], ['homeassistant', 'other', 0.09]] },
  'tiny-01': { '/': [['var', 'os', 0.48], ['home', 'home', 0.2], ['usr', 'os', 0.17], ['opt', 'os', 0.05]] },
  vault: { '/volume1': [['media', 'media', 0.58], ['backups', 'backups', 0.24], ['files', 'files', 0.08], ['docker', 'docker', 0.05], ['photos', 'media', 0.04]] },
  atlas: { '/': [['var', 'os', 0.55], ['usr', 'os', 0.3]], '/srv/vm': [['images', 'other', 0.71], ['dump', 'backups', 0.19], ['template', 'other', 0.06]] },
  'edge-01': { '/': [['var', 'os', 0.44], ['usr', 'os', 0.29], ['opt', 'os', 0.17]] },
};

/** The demo File hub lives on the NAS. */
const FILES_ROOT: Record<string, string> = { vault: '/volume1/files' };

const SPECS: Record<string, { drives: DriveSpec[]; arrays?: ArraySpec[] }> = {
  'pi-witness': {
    drives: [
      { name: 'mmcblk0', kind: 'sd', interface: 'SD card', model: 'SanDisk Extreme microSDXC 64GB', brand: 'SanDisk', serial: '0x9a41c7d2', size: 64 * GB, removable: true, temp: null, parts: [{ name: 'mmcblk0p1', size: 0.54 * GB, fsType: 'vfat', label: 'bootfs', mount: '/boot/firmware' }, { name: 'mmcblk0p2', size: 63.4 * GB, fsType: 'ext4', label: 'rootfs', mount: '/' }] },
      { name: 'nvme0n1', kind: 'nvme', interface: 'NVMe (PCIe)', model: 'Samsung SSD 980 500GB', brand: 'Samsung', serial: 'S64DNX0T712345K', size: 500 * GB, removable: false, temp: 43, hours: 6140, wear: 4, parts: [{ name: 'nvme0n1p1', size: 500 * GB, fsType: 'ext4', label: 'data', mount: '/srv/data' }] },
    ],
  },
  'tiny-01': {
    drives: [{ name: 'nvme0n1', kind: 'nvme', interface: 'NVMe (PCIe)', model: 'SK hynix PC611 512GB', brand: 'SK hynix', serial: 'CN0A1B2C3D4E5F', size: 512 * GB, removable: false, temp: 46, parts: [{ name: 'nvme0n1p1', size: 0.5 * GB, fsType: 'vfat', mount: '/boot/efi' }, { name: 'nvme0n1p2', size: 511.5 * GB, fsType: 'ext4', mount: '/' }] }],
  },
  forge: {
    drives: [
      { name: 'nvme0n1', kind: 'nvme', interface: 'NVMe (PCIe)', model: 'WD_BLACK SN850X 2000GB', brand: 'WD', serial: '23110K800123', size: 2000 * GB, removable: false, temp: 49, hours: 3100, wear: 3, parts: [{ name: 'nvme0n1p1', size: 1 * GB, fsType: 'vfat', mount: '/boot/efi' }, { name: 'nvme0n1p2', size: 1_999 * GB, fsType: 'ext4', mount: '/' }] },
      // In a USB NVMe enclosure on the desk (see the host's peripherals).
      { name: 'sdb', kind: 'usb', interface: 'USB', model: 'Samsung SSD 990 PRO 1TB', brand: 'Samsung', serial: 'S6Z1NJ0W412345', size: 1000 * GB, removable: true, temp: 41, hours: 900, parts: [{ name: 'sdb1', size: 1000 * GB, fsType: 'ext4', label: 'scratch', mount: '/mnt/scratch' }] },
    ],
  },
  vault: {
    drives: [1, 2, 3, 4].map((i) => ({
      name: `sata${i}`,
      kind: 'hdd' as const,
      interface: 'SATA',
      model: 'WD Red Plus 12TB (WD120EFBX)',
      brand: 'Western Digital',
      serial: `5QG${i}H7KX`,
      size: 12 * TB,
      removable: false,
      temp: 35 + i,
      hours: 31_200 + i * 17,
      parts: [
        { name: `sata${i}p1`, size: 8.6 * GB, fsType: 'linux_raid_member', raid: 'md0' },
        { name: `sata${i}p2`, size: 2.1 * GB, fsType: 'linux_raid_member', raid: 'md1' },
        { name: `sata${i}p3`, size: 11.99 * TB, fsType: 'linux_raid_member', raid: 'md2' },
      ],
    })),
    arrays: [
      { name: 'md0', level: 'raid1', size: 8.6 * GB, mount: '/' },
      { name: 'md2', level: 'raid5', size: 35.9 * TB, mount: '/volume1' },
    ],
  },
  atlas: {
    drives: [
      ...[0, 1].map((i) => ({ name: `nvme${i}n1`, kind: 'nvme' as const, interface: 'NVMe (PCIe)', model: 'Samsung PM9A3 960GB', brand: 'Samsung', serial: `S64HNE0R60${i}123`, size: 960 * GB, removable: false, temp: 44 + i, hours: 18_400, wear: 7, parts: [{ name: `nvme${i}n1p1`, size: 0.5 * GB, fsType: 'vfat', mount: i === 0 ? '/boot/efi' : undefined }, { name: `nvme${i}n1p2`, size: 959 * GB, fsType: 'linux_raid_member', raid: 'md0' }] })),
      ...['sda', 'sdb', 'sdc', 'sdd'].map((n, i) => ({ name: n, kind: 'hdd' as const, interface: 'SATA', model: 'Seagate Exos 7E10 4TB', brand: 'Seagate', serial: `ZDH${i}A1B2`, size: 4 * TB, removable: false, temp: 38 + i, parts: [{ name: `${n}1`, size: 4 * TB, fsType: 'linux_raid_member', raid: 'md1' }] })),
    ],
    arrays: [
      { name: 'md0', level: 'raid1', size: 959 * GB, mount: '/' },
      { name: 'md1', level: 'raid10', size: 8 * TB, mount: '/srv/vm' },
    ],
  },
  'edge-01': {
    drives: [0, 1].map((i) => ({ name: `nvme${i}n1`, kind: 'nvme' as const, interface: 'NVMe (PCIe)', model: 'Micron 7450 PRO 480GB', brand: 'Micron', serial: `22413B${i}C4D5E`, size: 480 * GB, removable: false, temp: 40 + i, parts: [{ name: `nvme${i}n1p1`, size: 479 * GB, fsType: 'linux_raid_member', raid: 'md0' }] })),
    arrays: [{ name: 'md0', level: 'raid1', size: 479 * GB, mount: '/' }],
  },
};

export function demoStorage(hostId: string, disks: Usage, rand: () => number): StorageReport | undefined {
  const spec = SPECS[hostId];
  if (!spec) return undefined;
  const usage = (mount: string | undefined, size: number) => {
    if (!mount) return { used: null, available: null };
    const d = disks.find((x) => x.mount === mount);
    const frac = d ? d.frac : 0.12;
    const total = d ? d.size : size * 0.97;
    return { used: Math.round(total * frac), available: Math.round(total * (1 - frac)) };
  };
  const drives: StorageDrive[] = spec.drives.map(({ parts, raid, temp, hours, wear, ...d }) => ({
    ...d,
    device: `/dev/${d.name}`,
    raid: raid ?? null,
    temp: temp === null ? null : temp + Math.round((rand() - 0.5) * 2),
    smart: d.kind === 'sd' ? 'unknown' : 'ok',
    health: demoHealth(d.kind, temp, hours ?? 8000, wear ?? 2),
    partitions: parts.map((p): StoragePartition => ({ name: p.name, label: p.label ?? null, fsType: p.fsType, mount: p.mount ?? null, size: p.size, raid: p.raid ?? null, ...usage(p.mount, p.size) })),
  }));
  const arrays = (spec.arrays ?? []).map((a) => ({ name: a.name, level: a.level, size: a.size, mount: a.mount, members: drives.flatMap((d) => d.partitions.filter((p) => p.raid === a.name).map((p) => p.name)), degraded: false, ...usage(a.mount, a.size) }));
  const used = new Map([...drives.flatMap((d) => d.partitions), ...arrays].map((p) => [p.mount, p.used] as const));
  const scans: MountScan[] = Object.entries(FOLDERS[hostId] ?? {}).map(([mount, folders]) => {
    const total = used.get(mount) ?? 0;
    const listed = folders.map(([name, category, share]) => ({ name, category, bytes: Math.round(total * share), partial: false, denied: false }));
    return { mount, at: 0, folders: listed, rest: { bytes: Math.max(0, total - listed.reduce((a, f) => a + f.bytes, 0)), partial: false }, partial: false, skipped: null };
  });
  return { drives, arrays, scans, filesRoot: FILES_ROOT[hostId] ?? null };
}

/** SD cards do not report S.M.A.R.T., so the demo shows the unavailable state on them. */
function demoHealth(kind: StorageDrive['kind'], temp: number | null, hours: number, wear: number): SmartInfo {
  if (kind === 'sd') return { available: false, reason: 'unsupported' };
  const nvme = kind === 'nvme';
  return { available: true, passed: true, temp, hours, cycles: Math.round(hours / 190), wear: nvme ? wear : null, spare: nvme ? 100 : null, reallocated: nvme ? null : 0, pending: nvme ? null : 0, uncorrectable: nvme ? null : 0, mediaErrors: nvme ? 0 : null };
}
