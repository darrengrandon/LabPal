import type { FontRole } from './shapes';

/**
 * Expansion cards from PCI / USB ids: network cards, SAS HBAs and RAID controllers, Edge TPUs.
 * Pure; the collector reads the ids (Linux sysfs, systeminformation's USB list) and this module
 * names them. Only physical functions are reported (virtual functions are dropped by the
 * collector), one entry per card (multi-port cards expose a function per port).
 *
 * `inSlot` tells cards in a physical slot from controllers on the mainboard: true / false when the
 * firmware describes its slots, null when it does not (then the device is treated as a card).
 */

export type PciDevice = { address: string; vendorId: string; deviceId: string; classId: string; inSlot: boolean | null };
export type UsbDevice = { vendorId: string; productId: string };

export type Cage = 'SFP+' | 'SFP28' | 'SFP56' | 'QSFP+' | 'QSFP28' | 'RJ45' | 'SFF-8087' | 'SFF-8643' | 'SFF-8654' | null;

export type CardProfile = {
  /** Stable id: the PCI address without the function, or "usb:<vid>:<pid>". */
  id: string;
  kind: 'nic' | 'hba' | 'raid' | 'accelerator';
  vendor: string;
  family: string;
  /** Display name, e.g. "Mellanox ConnectX-4 Lx". */
  name: string;
  /** Typical retail cards built on this controller. */
  cards?: string;
  ports: number;
  cage: Cage;
  speed: string | null;
  form: 'pcie' | 'm2' | 'usb';
  pcie: string | null;
  lowProfile: boolean;
  lengthMm: number;
  /** Drawn in a slot: a card in a physical slot, or of unknown placement. */
  addIn: boolean;
  font: FontRole;
};

type Entry = Omit<CardProfile, 'id' | 'addIn' | 'font' | 'form'> & { form?: CardProfile['form'] };

const nic = (vendor: string, family: string, ports: number, cage: Cage, speed: string, pcie: string, cards?: string): Entry => ({ kind: 'nic', vendor, family, name: `${vendor} ${family}`, ports, cage, speed, pcie, lowProfile: true, lengthMm: 168, ...(cards ? { cards } : {}) });
const hba = (family: string, cage: Cage, ports: number, pcie: string, cards: string, raid = false): Entry => ({ kind: raid ? 'raid' : 'hba', vendor: 'Broadcom / LSI', family, name: `${raid ? 'LSI MegaRAID' : 'LSI SAS HBA'} ${family}`, ports, cage, speed: family.startsWith('SAS2') ? '6 Gbit/s SAS' : family.startsWith('SAS38') ? '12 Gbit/s SAS, NVMe' : '12 Gbit/s SAS', pcie, lowProfile: true, lengthMm: 168, cards });

/** vendor:device (lower-case hex, no 0x). */
const PCI: Record<string, Entry> = {
  // Mellanox / NVIDIA ConnectX (physical functions only).
  '15b3:1003': nic('Mellanox', 'ConnectX-3', 2, 'SFP+', '10 / 40 GbE', 'PCIe 3.0 ×8', 'MCX311A, MCX312A/B, MCX354A'),
  '15b3:1007': nic('Mellanox', 'ConnectX-3 Pro', 2, 'SFP+', '10 / 40 GbE', 'PCIe 3.0 ×8', 'MCX312C, MCX314A'),
  '15b3:1013': nic('Mellanox', 'ConnectX-4', 2, 'QSFP28', '25 – 100 GbE', 'PCIe 3.0 ×16', 'MCX414A, MCX416A'),
  '15b3:1015': nic('Mellanox', 'ConnectX-4 Lx', 2, 'SFP28', '10 / 25 GbE', 'PCIe 3.0 ×8', 'MCX4121A, MCX4111A'),
  '15b3:1017': nic('Mellanox', 'ConnectX-5', 2, 'SFP28', '10 / 25 / 100 GbE', 'PCIe 3.0 ×16', 'MCX512A, MCX516A'),
  '15b3:1019': nic('Mellanox', 'ConnectX-5 Ex', 2, 'QSFP28', '100 GbE', 'PCIe 4.0 ×16', 'MCX516A-CDAT'),
  '15b3:101b': nic('Mellanox', 'ConnectX-6', 2, 'QSFP28', '100 / 200 GbE', 'PCIe 4.0 ×16', 'MCX653106A'),
  '15b3:101d': nic('Mellanox', 'ConnectX-6 Dx', 2, 'SFP56', '25 / 50 / 100 GbE', 'PCIe 4.0 ×16', 'MCX623102A, MCX623106A'),
  '15b3:101f': nic('Mellanox', 'ConnectX-6 Lx', 2, 'SFP28', '10 / 25 GbE', 'PCIe 4.0 ×8', 'MCX631102A'),
  // Intel 10 GbE.
  '8086:10fb': nic('Intel', 'X520 (82599ES)', 2, 'SFP+', '10 GbE', 'PCIe 2.0 ×8', 'X520-DA2'),
  '8086:1528': nic('Intel', 'X540', 2, 'RJ45', '10GBASE-T', 'PCIe 2.1 ×8', 'X540-T2'),
  '8086:1563': nic('Intel', 'X550', 2, 'RJ45', '10GBASE-T', 'PCIe 3.0 ×4', 'X550-T2'),
  '8086:1572': nic('Intel', 'X710', 2, 'SFP+', '10 GbE', 'PCIe 3.0 ×8', 'X710-DA2, X710-DA4'),
  // Broadcom / LSI SAS.
  '1000:0072': hba('SAS2008', 'SFF-8087', 2, 'PCIe 2.0 ×8', 'LSI 9211-8i, Dell H200 / H310, IBM M1015'),
  '1000:0086': hba('SAS2308', 'SFF-8087', 2, 'PCIe 3.0 ×8', 'LSI 9207-8e'),
  '1000:0087': hba('SAS2308', 'SFF-8087', 2, 'PCIe 3.0 ×8', 'LSI 9207-8i, 9217-8i'),
  '1000:0097': hba('SAS3008', 'SFF-8643', 2, 'PCIe 3.0 ×8', 'LSI 9300-8i, Dell HBA330'),
  '1000:00af': hba('SAS3408', 'SFF-8643', 2, 'PCIe 3.1 ×8', 'Broadcom HBA 9400-8i'),
  '1000:00ac': hba('SAS3416', 'SFF-8643', 4, 'PCIe 3.1 ×8', 'Broadcom HBA 9400-16i'),
  '1000:00e6': hba('SAS3808', 'SFF-8654', 1, 'PCIe 4.0 ×8', 'Broadcom HBA 9500-8i'),
  '1000:005b': hba('SAS2208', 'SFF-8087', 2, 'PCIe 3.0 ×8', 'LSI 9271-8i, Dell PERC H710', true),
  '1000:005d': hba('SAS3108', 'SFF-8643', 2, 'PCIe 3.0 ×8', 'LSI 9361-8i, Dell PERC H730', true),
  // Google Coral (Global Unichip), M.2 or Mini PCIe.
  '1ac1:089a': { kind: 'accelerator', vendor: 'Google', family: 'Coral Edge TPU', name: 'Coral Edge TPU (M.2 / Mini PCIe)', ports: 0, cage: null, speed: '4 TOPS (int8)', pcie: 'PCIe 2.0 ×1', lowProfile: true, lengthMm: 30, form: 'm2' },
};

/** Coral USB Accelerator: before (1a6e) and after (18d1) its firmware loads. */
const USB: Record<string, Entry> = {
  '1a6e:089a': { kind: 'accelerator', vendor: 'Google', family: 'Coral Edge TPU', name: 'Coral USB Accelerator', ports: 0, cage: null, speed: '4 TOPS (int8)', pcie: null, lowProfile: true, lengthMm: 65, form: 'usb' },
  '18d1:9302': { kind: 'accelerator', vendor: 'Google', family: 'Coral Edge TPU', name: 'Coral USB Accelerator', ports: 0, cage: null, speed: '4 TOPS (int8)', pcie: null, lowProfile: true, lengthMm: 65, form: 'usb' },
};

const hex = (s: string) => s.toLowerCase().replace(/^0x/, '').padStart(4, '0');
/** "0000:01:00.1" → "0000:01:00" (one card, many functions). */
export const cardAddress = (address: string) => address.replace(/\.[0-7]$/, '');

const FONT: Record<string, FontRole> = { Intel: 'intel' };

/** Known cards among the PCI and USB devices, one per card, in address order. */
export function classifyCards(pci: PciDevice[] = [], usb: UsbDevice[] = []): CardProfile[] {
  const seen = new Set<string>();
  const out: CardProfile[] = [];
  for (const d of [...pci].sort((a, b) => a.address.localeCompare(b.address))) {
    const e = PCI[`${hex(d.vendorId)}:${hex(d.deviceId)}`];
    if (!e) continue;
    const id = cardAddress(d.address);
    if (seen.has(id)) continue;
    seen.add(id);
    out.push({ ...e, form: e.form ?? 'pcie', id, addIn: e.form !== 'm2' && d.inSlot !== false, font: FONT[e.vendor] ?? 'mono' });
  }
  for (const u of usb) {
    const e = USB[`${hex(u.vendorId)}:${hex(u.productId)}`];
    if (!e) continue;
    const id = `usb:${hex(u.vendorId)}:${hex(u.productId)}`;
    if (seen.has(id) || out.some((c) => c.form === 'usb' && c.family === e.family)) continue;
    seen.add(id);
    out.push({ ...e, form: 'usb', id, addIn: false, font: 'mono' });
  }
  return out;
}

export const cardPartId = (c: Pick<CardProfile, 'id'>) => `card:${c.id}`;
export const isCardPart = (id: string | null | undefined) => !!id && id.startsWith('card:');

const KIND_LABEL: Record<CardProfile['kind'], string> = { nic: 'Network card', hba: 'SAS host bus adapter', raid: 'RAID controller', accelerator: 'AI accelerator' };

/** Parts-list entries for the cards (`kind` maps to the Inspector's part kinds). */
export function cardParts(cards: CardProfile[]) {
  return cards.map((c) => ({
    id: cardPartId(c),
    kind: c.kind === 'nic' ? ('nic' as const) : c.kind === 'accelerator' ? ('expansion' as const) : ('storage' as const),
    label: c.name,
    sub: c.id,
    specs: [
      ['Type', KIND_LABEL[c.kind]],
      ...(c.cards ? ([['Cards', c.cards]] as [string, string][]) : []),
      ...(c.ports && c.cage ? ([['Ports', `${c.ports} × ${c.cage}${c.kind === 'nic' ? '' : ' (internal)'}`]] as [string, string][]) : []),
      ...(c.speed ? ([[c.kind === 'accelerator' ? 'Performance' : 'Speed', c.speed]] as [string, string][]) : []),
      ['Interface', c.form === 'usb' ? 'USB 3.0' : (c.pcie ?? 'PCIe')],
      ['Placement', c.form === 'usb' ? 'USB port' : c.form === 'm2' ? 'M.2 / Mini PCIe socket' : c.addIn ? 'PCIe slot' : 'On the mainboard'],
      ['Address', c.id],
    ] as [string, string][],
  }));
}
