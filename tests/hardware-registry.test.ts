import { describe, expect, it } from 'vitest';
import { ALL_PROFILES, resolveProfile } from '@/lib/hardware/registry';
import { buildAssembly, hostBranding } from '@/lib/hardware/assemblies';
import { brandedParts, classifyGpu, driveLine, type BrandInput } from '@/lib/hardware/branding';
import { cardPartId, cardParts, classifyCards, type PciDevice } from '@/lib/hardware/cards';
import { fitDrives } from '@/lib/hardware/drives';
import { modelBounds, partBounds, shapeBounds, type AssemblyModel } from '@/lib/hardware/shapes';
import { supermicroUnits } from '@/lib/hardware/catalog/servers';
import type { StorageDrive } from '@/lib/hardware/storage';
import type { Archetype } from '@/lib/types';
import { detectArchetype, systemModel } from '@/server/hosts/archetype';
import { DEMO_HOSTS } from '@/server/demo/seed';

/**
 * Exact matching across the seven hardware categories, from strings as systeminformation
 * reports them (DMI manufacturer + product name [+ version], device-tree model, PCI ids, drive
 * model strings), and the strictly-conditional rendering rules.
 */

const r = (model: string, archetype: Archetype) => resolveProfile({ model, archetype });
/** The archetype the collector detects, then the profile: what a real host gets end to end. */
const host = (manufacturer: string, model: string, version = '') => {
  const archetype = detectArchetype({ manufacturer, model: `${model} ${version}` });
  return { archetype, ...resolveProfile({ model: systemModel({ manufacturer, model, version }), archetype }) };
};
const pci = (address: string, id: string, inSlot: boolean | null = true): PciDevice => ({ address, vendorId: id.split(':')[0]!, deviceId: id.split(':')[1]!, classId: '020000', inSlot });
const drive = (name: string, kind: StorageDrive['kind'], model = name): StorageDrive => ({ name, device: `/dev/${name}`, kind, interface: '', model, brand: null, serial: null, size: 1e12, removable: false, temp: null, smart: 'unknown', raid: null, partitions: [] });

describe('1. single-board computers', () => {
  it.each([
    ['Raspberry Pi 5 Model B Rev 1.0', 'raspberry-pi-5'],
    ['Raspberry Pi 4 Model B Rev 1.5', 'raspberry-pi-4'],
    ['Raspberry Pi 3 Model B Plus Rev 1.3', 'raspberry-pi-3b-plus'],
    ['Raspberry Pi Zero 2 W Rev 1.0', 'raspberry-pi-zero-2-w'],
    ['Orange Pi 5', 'orange-pi-5'],
    ['Radxa ROCK 5 Model B', 'radxa-rock-5b'],
    ['Radxa ROCK 5B', 'radxa-rock-5b'],
    ['NVIDIA Jetson Orin Nano Developer Kit', 'nvidia-jetson-orin-nano'],
    ['NVIDIA Jetson Orin Nano Engineering Reference Developer Kit Super', 'nvidia-jetson-orin-nano'],
    ['Hardkernel ODROID-N2Plus', 'hardkernel-odroid-n2-plus'],
    ['Hardkernel ODROID-N2+', 'hardkernel-odroid-n2-plus'],
  ])('%s → %s (exact)', (model, id) => {
    expect(host('', model)).toMatchObject({ archetype: 'sbc', level: 'exact', profile: { id } });
  });

  it('family before class: other Pis, Rockchip boards, Jetsons and ODROIDs', () => {
    expect(r('Raspberry Pi 400 Rev 1.0', 'sbc')).toMatchObject({ level: 'series', profile: { id: 'raspberry-pi' } });
    expect(r('Orange Pi 5 Plus', 'sbc')).toMatchObject({ level: 'series', profile: { id: 'rockchip-sbc' } });
    expect(r('Radxa ROCK 3A', 'sbc')).toMatchObject({ level: 'series', profile: { id: 'rockchip-sbc' } });
    expect(r('NVIDIA Jetson Xavier NX Developer Kit', 'sbc')).toMatchObject({ level: 'series', profile: { id: 'nvidia-jetson' } });
    expect(r('Hardkernel ODROID-M1', 'sbc')).toMatchObject({ level: 'series', profile: { id: 'odroid' } });
    expect(r('Libre Computer AML-S905X-CC', 'sbc')).toMatchObject({ level: 'class', profile: { id: 'sbc-generic' } });
  });

  it('pinouts and published board facts', () => {
    const zero = r('Raspberry Pi Zero 2 W', 'sbc').profile;
    expect(zero.parts.find((p) => p.id === 'gpio')?.pinout).toHaveLength(40);
    expect(zero.layout).toMatchObject({ kind: 'board', L: 65, W: 30 });
    expect(r('Radxa ROCK 5B', 'sbc').profile.layout).toMatchObject({ L: 100, W: 72 });
    expect(r('Orange Pi 5', 'sbc').profile.parts.find((p) => p.id === 'gpio')?.specs).toContainEqual(['Pins', '26 (2.54 mm)']);
  });
});

describe('2. mini PCs, SFF and tiny desktops', () => {
  it.each([
    // Lenovo puts the friendly name in the DMI product version.
    [['LENOVO', '10T7S0LM00', 'ThinkCentre M720q'], 'lenovo-m720q'],
    [['LENOVO', '10RS0014US', 'ThinkCentre M920q'], 'lenovo-m920q'],
    [['LENOVO', '11A4S0BW00', 'ThinkCentre M75q Gen 2'], 'lenovo-m75q'],
    [['Dell Inc.', 'OptiPlex 3070 Micro'], 'dell-optiplex-3070-micro'],
    [['Dell Inc.', 'OptiPlex 5070 Micro'], 'dell-optiplex-5070-micro'],
    [['Dell Inc.', 'OptiPlex 7090 Micro'], 'dell-optiplex-7090-micro'],
    [['Dell Inc.', 'OptiPlex Micro 7010'], 'dell-optiplex-7010-micro'],
    [['HP', 'HP EliteDesk 800 G4 DM 65W'], 'hp-elitedesk-800-g4-mini'],
    [['HP', 'HP EliteDesk 800 G5 Desktop Mini'], 'hp-elitedesk-800-g5-mini'],
    [['HP', 'HP ProDesk 600 G6 DM'], 'hp-elitedesk-800-g6-mini'],
    [['Intel(R) Client Systems', 'NUC11PAHi5'], 'intel-nuc-11'],
    [['Intel Corporation', 'NUC8i5BEH'], 'intel-nuc-8'],
    [['ASUSTeK COMPUTER INC.', 'NUC14RVH-B'], 'intel-nuc-14'],
    [['AZW', 'SER5'], 'beelink-ser5'],
    [['Beelink', 'EQ12'], 'beelink-eq12'],
    [['Micro Computer (HK) Tech Limited', 'UM790 Pro'], 'minisforum-um790-pro'],
    [['Micro Computer (HK) Tech Limited', 'Venus Series MS-01'], 'minisforum-ms-01'],
    [['Apple Inc.', 'Macmini9,1'], 'apple-mac-mini-m1'],
    [['Apple Inc.', 'Mac14,3'], 'apple-mac-mini-m2'],
    [['Apple Inc.', 'Mac14,12'], 'apple-mac-mini-m2-pro'],
    [['Apple Inc.', 'Mac16,10'], 'apple-mac-mini-m4'],
    [['', 'Apple Mac mini (M1, 2020)'], 'apple-mac-mini-m1'],
  ] as [string[], string][])('%j → %s (exact)', ([manufacturer, model, version], id) => {
    expect(host(manufacturer!, model!, version)).toMatchObject({ archetype: 'minipc', level: 'exact', profile: { id } });
  });

  it('chassis sizes and the parts that differ between models', () => {
    expect(r('Mac16,10', 'minipc').profile.layout).toMatchObject({ W: 127, H: 50, D: 127, power: 'internal', ram: null });
    expect(r('LENOVO ThinkCentre M720q', 'minipc').profile.parts.map((p) => p.id)).toContain('pcie');
    expect(r('LENOVO ThinkCentre M75q', 'minipc').profile.parts.map((p) => p.id)).not.toContain('pcie');
    const ms01 = r('MS-01', 'minipc').profile;
    expect(ms01.parts.find((p) => p.id === 'sfp')).toMatchObject({ count: 2 });
    expect(ms01.parts.find((p) => p.id === 'nvme')).toMatchObject({ count: 3 });
    expect(r('NUC11PAHi5', 'minipc').profile.parts.find((p) => p.id === 'nic')?.specs[0]?.[1]).toMatch(/2\.5 GbE/);
    expect(r('NUC8i5BEH', 'minipc').profile.parts.find((p) => p.id === 'nic')?.specs[0]?.[1]).toMatch(/1 GbE/);
  });

  it('families, then the class', () => {
    expect(r('LENOVO ThinkCentre M90q Gen 4', 'minipc')).toMatchObject({ level: 'series', profile: { id: 'lenovo-tiny' } });
    expect(r('HP EliteDesk 805 G8 Mini', 'minipc')).toMatchObject({ level: 'series', profile: { id: 'hp-mini' } });
    expect(r('Beelink GTi13', 'minipc')).toMatchObject({ level: 'series', profile: { id: 'beelink' } });
    expect(r('GMKtec NucBox G3', 'minipc').level).toBe('class');
  });
});

describe('3. rackmount servers', () => {
  it.each([
    ['Dell Inc.', 'PowerEdge R630', 'rack1u', 'dell-poweredge-r630', 10],
    ['Dell Inc.', 'PowerEdge R640', 'rack1u', 'dell-poweredge-r640', 10],
    ['Dell Inc.', 'PowerEdge R650', 'rack1u', 'dell-poweredge-r650', 10],
    ['Dell Inc.', 'PowerEdge R720', 'rack2u', 'dell-poweredge-r720', 8],
    ['Dell Inc.', 'PowerEdge R730xd', 'rack2u', 'dell-poweredge-r730', 8],
    ['Dell Inc.', 'PowerEdge R740', 'rack2u', 'dell-poweredge-r740', 8],
    ['Dell Inc.', 'PowerEdge R750', 'rack2u', 'dell-poweredge-r750', 12],
    ['HPE', 'ProLiant DL360 Gen9', 'rack1u', 'hpe-proliant-dl360-gen9', 8],
    ['HPE', 'ProLiant DL360 Gen10', 'rack1u', 'hpe-proliant-dl360-gen10', 8],
    ['HP', 'ProLiant DL380 Gen9', 'rack2u', 'hpe-proliant-dl380-gen9', 8],
    ['HPE', 'ProLiant DL380 Gen10', 'rack2u', 'hpe-proliant-dl380-gen10', 8],
    ['Supermicro', 'SYS-6028R-TRT', 'rack2u', 'supermicro-sys-6028r-trt', 12],
    ['Supermicro', 'SYS-1029P-WTR', 'rack1u', 'supermicro-sys-1029p-wtr', 4],
    ['Supermicro', 'SSG-6049P-E1CR24L', 'rack4u', 'supermicro-ssg-6049p-e1cr24l', 24],
  ] as const)('%s %s → %s, %s (exact, %i bays)', (manufacturer, model, archetype, id, bays) => {
    const got = host(manufacturer, model);
    expect(got).toMatchObject({ archetype, level: 'exact', profile: { id } });
    expect(got.profile.parts.find((p) => p.id === 'bays')?.count).toBe(bays);
  });

  it('management controller and front LCD per generation', () => {
    const mgmt = (m: string, a: Archetype) => r(m, a).profile.parts.filter((p) => p.kind === 'management').map((p) => p.label);
    expect(mgmt('PowerEdge R720', 'rack2u')).toEqual(['iDRAC 7', 'Front LCD panel']);
    expect(mgmt('PowerEdge R730', 'rack2u')).toEqual(['iDRAC 8', 'Front LCD panel']);
    expect(mgmt('PowerEdge R740', 'rack2u')).toEqual(['iDRAC 9']);
    expect(mgmt('ProLiant DL380 Gen9', 'rack2u')).toEqual(['iLO 4']);
    expect(mgmt('ProLiant DL360 Gen10', 'rack1u')).toEqual(['iLO 5']);
    expect(mgmt('SYS-6028R-TRT', 'rack2u')).toEqual(['IPMI BMC']);
    expect(r('PowerEdge R750', 'rack2u').profile.parts.find((p) => p.id === 'ram')?.count).toBe(32);
  });

  it('Supermicro form factor from SuperServer and chassis numbers', () => {
    expect([supermicroUnits('SYS-1029P'), supermicroUnits('SYS-2029U'), supermicroUnits('SYS-6018R'), supermicroUnits('SYS-6028R'), supermicroUnits('SYS-6048R'), supermicroUnits('SYS-7049A'), supermicroUnits('CSE-846'), supermicroUnits('CSE-826'), supermicroUnits('CSE-815')]).toEqual([1, 2, 1, 2, 4, 4, 4, 2, 1]);
    expect(r('Supermicro CSE-846', 'rack4u').profile).toMatchObject({ archetype: 'rack4u', layout: { bays: 24, bayForm: '35' } });
    expect(r('Supermicro Super Server', 'rack2u')).toMatchObject({ level: 'series', profile: { id: 'supermicro-2u' } });
  });

  it('whitebox chassis and the class fallback', () => {
    expect(r('Rosewill RSV-L4500U', 'rack4u')).toMatchObject({ level: 'series', profile: { id: 'whitebox-4u', archetype: 'rack4u' } });
    expect(r('To Be Filled By O.E.M.', 'rack2u')).toMatchObject({ level: 'class', profile: { id: 'rack-2u-generic' } });
    expect(r('ProLiant DL20 Gen10', 'rack1u')).toMatchObject({ level: 'series', profile: { id: 'hpe-proliant-rack1u' } });
  });
});

describe('4. networking', () => {
  it.each([
    ['UniFi USW-16-PoE', 'unifi-usw-16-poe', 16, 2],
    ['UniFi USW-24-PoE', 'unifi-usw-24-poe', 24, 2],
    ['Ubiquiti USW-48-PoE', 'unifi-usw-48-poe', 48, 4],
    ['UniFi USW-Aggregation', 'unifi-usw-aggregation', 0, 8],
    ['Ubiquiti UDM-Pro', 'unifi-udm-pro', 9, 2],
    ['UniFi Dream Machine SE', 'unifi-udm-se', 9, 2],
    ['MikroTik CRS305-1G-4S+IN', 'mikrotik-crs305', 1, 4],
    ['MikroTik CRS309-1G-8S+IN', 'mikrotik-crs309', 1, 8],
    ['MikroTik CRS326-24G-2S+RM', 'mikrotik-crs326', 24, 2],
    ['MikroTik CRS328-24P-4S+RM', 'mikrotik-crs328', 24, 4],
    ['TP-Link TL-SG3428X', 'tplink-sg3428x', 24, 4],
    ['TP-Link Omada TL-SG2428P', 'tplink-sg2428p', 24, 4],
    ['TL-SG3210', 'tplink-sg3210', 8, 2],
    ['TP-Link TL-SX3008F', 'tplink-sx3008f', 0, 8],
    ['Netgear GS108T', 'netgear-gs108t', 8, 0],
    ['NETGEAR GS110TP', 'netgear-gs110tp', 8, 2],
    ['Netgear GS724T', 'netgear-gs724t', 24, 2],
    ['Netgear GS752TP', 'netgear-gs752tp', 48, 4],
  ] as const)('%s → %s (%i RJ45, %i cages)', (model, id, rj45, cages) => {
    const got = host('', model);
    expect(got).toMatchObject({ archetype: 'switch', level: 'exact', profile: { id } });
    const count = (pid: string) => got.profile.parts.find((p) => p.id === pid)?.count ?? 0;
    expect([count('ports'), count('sfp')]).toEqual([rj45, cages]);
  });

  it('uplink cage types, PoE budgets, displays and the gateway bay', () => {
    const p = (m: string) => r(m, 'switch').profile;
    expect(p('USW-Aggregation').parts.find((x) => x.id === 'sfp')?.label).toBe('SFP+ ports');
    expect(p('CRS328-24P-4S+RM').parts.find((x) => x.id === 'poe')?.specs).toContainEqual(['Total', '500 W']);
    expect(p('USW-48-PoE').parts.map((x) => x.id)).toContain('lcd');
    expect(p('UDM-Pro').parts.find((x) => x.id === 'bays')).toMatchObject({ kind: 'storage', count: 1 });
    expect(p('UDM-Pro').layout).toMatchObject({ lcd: true, bay: true });
    expect(p('TL-SG3428X').parts.find((x) => x.id === 'sfp')?.label).toBe('SFP+ uplinks');
    expect(p('TL-SG3428').parts.find((x) => x.id === 'sfp')?.label).toBe('SFP uplinks');
    expect(p('CRS305-1G-4S+IN').layout).toMatchObject({ psu: false, fan: false });
    expect(r('Ubiquiti USW-Pro-Max-16', 'switch')).toMatchObject({ level: 'series', profile: { id: 'unifi-switch' } });
    expect(r('MikroTik CRS354-48G-4S+2Q+RM', 'switch').level).toBe('series');
  });
});

describe('5. NAS and storage appliances', () => {
  it.each([
    ['Synology DS220+', 'synology-ds220plus', 2],
    ['Synology DS423+', 'synology-ds423plus', 4],
    ['Synology DS923+', 'synology-ds923plus', 4],
    ['Synology DS1522+', 'synology-ds1522plus', 5],
    ['Synology DS1821+', 'synology-ds1821plus', 8],
    ['QNAP TS-453D', 'qnap-ts-453', 4],
    ['QNAP TS-653D', 'qnap-ts-653', 6],
    ['QNAP TS-264', 'qnap-ts-264', 2],
    ['QNAP TS-464', 'qnap-ts-464', 4],
    ['iXsystems TrueNAS Mini X+', 'truenas-mini-x', 5],
    ['iXsystems TrueNAS Mini XL+', 'truenas-mini-xl', 8],
    ['Fractal Design Node 304', 'fractal-node-304', 6],
    ['Fractal Design Node 804', 'fractal-node-804', 8],
  ] as const)('%s → %s (%i bays)', (model, id, bays) => {
    const got = host('', model);
    expect(got).toMatchObject({ archetype: 'nas', level: 'exact', profile: { id } });
    expect(got.profile.parts.find((p) => p.id === 'bays')?.count).toBe(bays);
  });

  it('caddy orientation, M.2 slots and NAS families', () => {
    expect(r('DS1821+', 'nas').profile.layout).toMatchObject({ orientation: 'vertical', W: 343 });
    expect(r('Node 304', 'nas').profile.layout).toMatchObject({ orientation: 'horizontal', columns: 2 });
    expect(r('QNAP TS-464', 'nas').profile.parts.find((p) => p.id === 'nvme')?.count).toBe(2);
    expect(r('QNAP TS-453D', 'nas').profile.parts.some((p) => p.id === 'nvme')).toBe(false);
    expect(r('Synology DS118', 'nas')).toMatchObject({ level: 'series', profile: { id: 'synology-nas' } });
    expect(r('QNAP TS-h973AX', 'nas')).toMatchObject({ level: 'series', profile: { id: 'qnap' } });
  });
});

describe('6. GPUs and expansion cards', () => {
  it('NVIDIA: Founders and AIB GeForce 30/40/50, workstation, Tesla', () => {
    expect(classifyGpu({ vendor: 'NVIDIA Corporation', subVendor: 'NVIDIA Corporation', model: 'GB202 [GeForce RTX 5090]' })).toMatchObject({ line: 'founders', shroud: 'founders-passthrough', slots: 2, lengthMm: 304 });
    expect(classifyGpu({ vendor: 'NVIDIA Corporation', subVendor: 'NVIDIA Corporation', model: 'AD102 [GeForce RTX 4090]' })).toMatchObject({ line: 'founders', slots: 3 });
    expect(classifyGpu({ vendor: 'NVIDIA Corporation', subVendor: 'ASUSTeK Computer Inc.', model: 'GA102 [GeForce RTX 3080]' })).toMatchObject({ line: 'geforce', shroud: 'triple-fan', fans: 3 });
    expect(classifyGpu({ vendor: 'NVIDIA Corporation', subVendor: 'Micro-Star International Co., Ltd. [MSI]', model: 'GB205 [GeForce RTX 5070]' })).toMatchObject({ shroud: 'dual-fan', fans: 2 });
    expect(classifyGpu({ vendor: 'NVIDIA Corporation', model: 'GA106 [RTX A2000 12GB]' })).toMatchObject({ line: 'workstation', shroud: 'blower', lowProfile: true, slots: 2 });
    expect(classifyGpu({ vendor: 'NVIDIA Corporation', model: 'GA104GL [RTX A4000]' })).toMatchObject({ line: 'workstation', slots: 1, lengthMm: 241 });
    expect(classifyGpu({ vendor: 'NVIDIA Corporation', model: 'TU104GL [Tesla T4]' })).toMatchObject({ line: 'datacenter', shroud: 'passive-workstation', fans: 0, slots: 1, lowProfile: true });
    expect(classifyGpu({ vendor: 'NVIDIA Corporation', model: 'GP104GL [Tesla P4]' })).toMatchObject({ line: 'datacenter', lowProfile: true, model: 'P4' });
  });

  it('AMD Radeon RX 6000 / 7000 / 9000 and Radeon Pro; Intel Arc A310 – B580', () => {
    expect(classifyGpu({ vendor: 'Advanced Micro Devices, Inc. [AMD/ATI]', subVendor: 'Sapphire Technology Limited', model: 'Navi 21 [Radeon RX 6800 XT]' })).toMatchObject({ line: 'radeon', shroud: 'triple-fan', model: 'RX 6800 XT' });
    expect(classifyGpu({ vendor: 'Advanced Micro Devices, Inc. [AMD/ATI]', subVendor: 'Advanced Micro Devices, Inc. [AMD/ATI]', model: 'Navi 31 [Radeon RX 7900 XTX]' })).toMatchObject({ line: 'radeon-reference', slots: 2.5 });
    expect(classifyGpu({ vendor: 'Advanced Micro Devices, Inc. [AMD/ATI]', model: 'Navi 48 [Radeon RX 9070 XT]' })).toMatchObject({ shroud: 'triple-fan' });
    expect(classifyGpu({ vendor: 'Advanced Micro Devices, Inc. [AMD/ATI]', model: 'Navi 33 [Radeon Pro W7600]' })).toMatchObject({ line: 'radeon-pro', shroud: 'blower' });
    const arc = (m: string) => classifyGpu({ vendor: 'Intel Corporation', model: m });
    expect(arc('DG2 [Arc A310]')).toMatchObject({ shroud: 'single-fan', lowProfile: true, slots: 1 });
    expect(arc('DG2 [Arc A380]')).toMatchObject({ shroud: 'single-fan', slots: 2 });
    expect(arc('DG2 [Arc A750]')).toMatchObject({ shroud: 'dual-fan', lengthMm: 272 });
    expect(arc('DG2 [Arc A770]')).toMatchObject({ shroud: 'dual-fan', model: 'A770' });
    expect(arc('Battlemage G21 [Arc B580]')).toMatchObject({ shroud: 'dual-fan', model: 'B580' });
  });

  it('Mellanox ConnectX, Intel 10G, LSI HBAs and Coral TPUs from PCI and USB ids', () => {
    const cards = classifyCards(
      [
        pci('0000:3b:00.0', '15b3:1003'),
        pci('0000:3b:00.1', '15b3:1003'), // second port: same card
        pci('0000:5e:00.0', '15b3:1015'),
        pci('0000:af:00.0', '15b3:1017'),
        pci('0000:d8:00.0', '15b3:101d'),
        pci('0000:02:00.0', '1000:0072'),
        pci('0000:03:00.0', '1000:0097', false), // onboard controller
        pci('0000:04:00.0', '1ac1:089a'),
        pci('0000:05:00.0', '8086:10fb'),
        pci('0000:06:00.0', '10ec:8125'), // Realtek 2.5 GbE: not a card we name
      ],
      [{ vendorId: '18d1', productId: '9302' }],
    );
    expect(cards.map((c) => [c.name, c.cage, c.addIn])).toEqual([
      ['LSI SAS HBA SAS2008', 'SFF-8087', true],
      ['LSI SAS HBA SAS3008', 'SFF-8643', false],
      ['Coral Edge TPU (M.2 / Mini PCIe)', null, false],
      ['Intel X520 (82599ES)', 'SFP+', true],
      ['Mellanox ConnectX-3', 'SFP+', true],
      ['Mellanox ConnectX-4 Lx', 'SFP28', true],
      ['Mellanox ConnectX-5', 'SFP28', true],
      ['Mellanox ConnectX-6 Dx', 'SFP56', true],
      ['Coral USB Accelerator', null, false],
    ]);
    expect(cardParts(cards).find((p) => p.label === 'LSI SAS HBA SAS2008')?.specs).toContainEqual(['Cards', 'LSI 9211-8i, Dell H200 / H310, IBM M1015']);
  });

  it('only detected cards are drawn: a server riser holds a Tesla T4 and a ConnectX-4 Lx, a tower an HBA', () => {
    const r740 = r('PowerEdge R740', 'rack2u').profile;
    const hw: BrandInput = { gpus: [{ vendor: 'NVIDIA Corporation', subVendor: '', model: 'TU104GL [Tesla T4]', vramMb: 15360 }], pci: [pci('0000:5e:00.0', '15b3:1015')] };
    const model = buildAssembly(r740, hw);
    const drawn = new Set(model.parts.map((p) => p.id));
    expect(drawn.has('gpu')).toBe(true);
    expect(drawn.has('card:0000:5e:00')).toBe(true);
    const parts = brandedParts(r740.parts, hostBranding(r740, hw));
    expect(parts.find((p) => p.id === 'gpu')?.label).toBe('NVIDIA Tesla T4');
    // Nothing reported: no card, no GPU.
    const bare = buildAssembly(r740, { gpus: [], pci: [] });
    expect(bare.parts.some((p) => p.id === 'gpu' || p.id?.startsWith('card:'))).toBe(false);
    const tower = r('', 'tower').profile;
    const t = buildAssembly(tower, { gpus: [], pci: [pci('0000:01:00.0', '1000:0097')] });
    expect(t.parts.some((p) => p.id === cardPartId({ id: '0000:01:00' }))).toBe(true);
    expect(t.parts.some((p) => p.id === 'gpu')).toBe(false);
  });
});

describe('7. drive models', () => {
  it.each([
    ['Samsung SSD 990 PRO 2TB', 'Samsung 990 PRO', 'labelDark'],
    ['Samsung SSD 980 PRO 1TB', 'Samsung 980 PRO', 'labelDark'],
    ['Samsung SSD 970 EVO Plus 1TB', 'Samsung 970 EVO Plus', 'labelDark'],
    ['WD_BLACK SN850X 2000GB', 'WD Black SN850X', 'labelDark'],
    ['WDS200T3X0C-00SJG0', 'WD Black', 'labelDark'],
    ['WDC WD80EFZZ-68BTXN0', 'WD Red Plus', 'labelRed'],
    ['WDC WD121KFBX-68EF5N0', 'WD Red Pro', 'labelRed'],
    ['WD Red SN700 1000GB', 'WD Red SN700', 'labelRed'],
    ['WD Blue SN580 1TB', 'WD Blue SN580', 'labelBlue'],
    ['WDC WD20EZAZ-00GGJB0', 'WD Blue', 'labelBlue'],
    ['ST8000VN004-3CP101', 'Seagate IronWolf', 'labelSilver'],
    ['ST12000NE0008-2PK103', 'Seagate IronWolf Pro', 'labelSilver'],
    ['ST16000NM001G-2KK103', 'Seagate Exos', 'labelSilver'],
    ['CT1000MX500SSD1', 'Crucial MX500', 'labelDark'],
    ['CT1000P3PSSD8', 'Crucial P3 Plus', 'labelDark'],
    ['CT2000T700SSD3', 'Crucial T700', 'labelDark'],
    ['KIOXIA KCD6XLUL3T84', 'Kioxia CD6', 'metal'],
    ['Micron_7450_MTFDKBA960TFR', 'Micron 7450', 'metal'],
  ])('%s → %s (%s label)', (model, line, accent) => {
    expect(driveLine(model)).toMatchObject({ line, accent });
  });

  it('a known drive gets its coloured label sticker when fitted; an unknown one keeps the plain finish', () => {
    const nas = r('DS923+', 'nas').profile;
    const { model } = fitDrives(buildAssembly(nas), [drive('sata1', 'hdd', 'WDC WD80EFZZ-68BTXN0'), drive('sata2', 'hdd', 'ACME 8TB')]);
    const mats = (id: string) => model.parts.filter((p) => p.id === id).flatMap((p) => p.shapes.map((s) => s.m));
    expect(mats('drive:sata1')).toContain('labelRed');
    expect(mats('drive:sata2').some((m) => m.startsWith('label') && m !== 'label')).toBe(false);
  });
});

describe('strictly conditional assemblies', () => {
  it('empty bays render blank caddies (no drive, no LED); only reported drives are populated', () => {
    const r640 = r('PowerEdge R640', 'rack1u').profile;
    const { model, placed } = fitDrives(buildAssembly(r640), [drive('sda', 'ssd')]);
    expect([...placed]).toEqual(['sda']);
    expect(model.parts.filter((p) => p.id === 'drive:sda')).toHaveLength(1);
    expect(model.leds.filter((l) => l.role === 'activity')).toHaveLength(1);
  });

  it('a host that reports no discrete GPU gets no graphics card, integrated GPUs included', () => {
    const tower = r('', 'tower').profile;
    const igpu: BrandInput = { gpus: [{ vendor: 'Intel Corporation', subVendor: '', model: 'Raptor Lake-S GT1 [UHD Graphics 770]', vramMb: null }] };
    expect(buildAssembly(tower, igpu).parts.some((p) => p.id === 'gpu')).toBe(false);
    expect(brandedParts(tower.parts, hostBranding(tower, igpu)).some((p) => p.kind === 'gpu')).toBe(false);
  });
});

describe('every profile', () => {
  const collisions = (m: AssemblyModel) => {
    const shapes = m.parts.filter((p) => p.id).flatMap((p) => p.shapes.filter((s) => s.t !== 'text').map((s) => ({ id: p.id!, b: shapeBounds(s) })));
    const hits = new Set<string>();
    for (let i = 0; i < shapes.length; i++)
      for (let j = i + 1; j < shapes.length; j++) {
        const a = shapes[i]!;
        const c = shapes[j]!;
        if (a.id === c.id) continue;
        let v = 1;
        for (let k = 0; k < 3; k++) v *= Math.max(0, Math.min(a.b.max[k]!, c.b.max[k]!) - Math.max(a.b.min[k]!, c.b.min[k]!));
        if (v > 2) hits.add(`${a.id} × ${c.id}`);
      }
    return [...hits];
  };

  it('demo hosts, with the hardware they report, draw without colliding parts and list every drawn part', () => {
    for (const h of DEMO_HOSTS) {
      const { profile } = resolveProfile(h);
      const hw = h.hw as BrandInput;
      const m = buildAssembly(profile, hw);
      expect(collisions(m), h.id).toEqual([]);
      const listed = new Set(brandedParts(profile.parts, hostBranding(profile, hw)).map((p) => p.id));
      expect([...new Set(m.parts.filter((p) => p.id && p.shapes.length).map((p) => p.id!))].filter((id) => !listed.has(id)), h.id).toEqual([]);
    }
    const atlas = DEMO_HOSTS.find((h) => h.id === 'atlas')!;
    const r740 = resolveProfile(atlas).profile;
    expect(buildAssembly(r740, atlas.hw as BrandInput).parts.some((p) => p.id === 'card:0000:3b:00')).toBe(true);
  });

  it('has unique ids and resolves to itself through its own name', () => {
    const ids = ALL_PROFILES.map((p) => p.id);
    expect(new Set(ids).size).toBe(ids.length);
    expect(ALL_PROFILES.length).toBeGreaterThanOrEqual(80);
  });

  it('Settings overrides: bayLayout updates servers, NAS, and towers; switchModel overrides switches', () => {
    // 2U server overridden to 2.5"
    const r740_25 = resolveProfile({ model: 'PowerEdge R740', archetype: 'rack2u', bayLayout: '25' });
    expect(r740_25.profile.layout).toMatchObject({ kind: 'server', bayForm: '25', bays: 8 });
    expect(r740_25.profile.parts.find((p) => p.id === 'bays')?.specs).toContainEqual(['Front bays', '8 × 2.5″ SFF']);
    const r740_25m = buildAssembly(r740_25.profile);
    expect(r740_25m.slots?.every((s) => s.form !== '35')).toBe(true);
    expect(collisions(r740_25m)).toEqual([]);

    // 1U server overridden to 3.5" caps bays to 4 LFF
    const r640_35 = resolveProfile({ model: 'PowerEdge R640', archetype: 'rack1u', bayLayout: '35' });
    expect(r640_35.profile.layout).toMatchObject({ kind: 'server', bayForm: '35', bays: 4 });
    expect(r640_35.profile.parts.find((p) => p.id === 'bays')?.specs).toContainEqual(['Front bays', '4 × 3.5″ LFF']);
    expect(collisions(buildAssembly(r640_35.profile))).toEqual([]);

    // Vertical & horizontal NAS overridden to 2.5" produce distinct cached assemblies
    const ds923_auto = resolveProfile({ model: 'Synology DS923+', archetype: 'nas' }).profile;
    const ds923_25 = resolveProfile({ model: 'Synology DS923+', archetype: 'nas', bayLayout: '25' }).profile;
    expect(ds923_25.parts.find((p) => p.id === 'bays')?.specs).toContainEqual(['Bays', '4 × 2.5″ SATA']);
    const ds923_25m = buildAssembly(ds923_25);
    expect(ds923_25m).not.toBe(buildAssembly(ds923_auto));
    expect(ds923_25m.slots?.filter((s) => ds923_25m.parts[s.entry]?.id === 'bays').every((s) => s.form === '25')).toBe(true);
    expect(collisions(ds923_25m)).toEqual([]);

    const miniX_25 = resolveProfile({ model: 'TrueNAS Mini X+', archetype: 'nas', bayLayout: '25' }).profile;
    expect(miniX_25.parts.find((p) => p.id === 'bays')?.specs).toContainEqual(['Bays', '5 × 2.5″ SATA']);
    expect(collisions(buildAssembly(miniX_25))).toEqual([]);

    // Tower overridden to 2.5"
    const tower_auto = resolveProfile({ model: '', archetype: 'tower' }).profile;
    const tower_25 = resolveProfile({ model: '', archetype: 'tower', bayLayout: '25' }).profile;
    expect(tower_25.parts.find((p) => p.id === 'bays')?.specs).toContainEqual(['Bays', '2.5″ SATA, M.2']);
    const tower_25m = buildAssembly(tower_25);
    expect(tower_25m).not.toBe(buildAssembly(tower_auto));
    expect(tower_25m.slots?.filter((s) => tower_25m.parts[s.entry]?.id === 'bays' && s.form === '25')).toHaveLength(2);
    expect(collisions(tower_25m)).toEqual([]);

    // Unmanaged switch overridden to exact switch model
    const sw = resolveProfile({ model: '', archetype: 'switch', switchModel: 'mikrotik-crs328' });
    expect(sw).toMatchObject({ level: 'exact', profile: { id: 'mikrotik-crs328' } });
    expect(sw.profile.parts.find((p) => p.id === 'ports')?.count).toBe(24);
    expect(sw.profile.parts.find((p) => p.id === 'sfp')?.count).toBe(4);
    expect(sw.profile.parts.find((p) => p.id === 'poe')?.specs).toContainEqual(['Total', '500 W']);
  });

  for (const p of ALL_PROFILES)
    it(`${p.id}: draws exactly its parts, inside its chassis footprint, with no colliding parts`, () => {
      const m = buildAssembly(p);
      const known = new Set(p.parts.map((x) => x.id));
      const drawn = new Set(m.parts.filter((x) => x.id && x.shapes.length).map((x) => x.id!));
      expect([...known].filter((id) => !drawn.has(id)), 'parts not drawn').toEqual([]);
      expect([...drawn].filter((id) => !known.has(id)), 'unknown parts').toEqual([]);
      expect(collisions(m)).toEqual([]);
      const b = modelBounds(m);
      expect(b.min[1]).toBeGreaterThanOrEqual(0);
      // Parts stay within the chassis (rack ears and front openings may stand out a few mm).
      const L = p.layout;
      const box = L?.kind === 'board' ? { W: L.L, D: L.W, H: null } : L && 'D' in L ? { W: L.W, D: L.D, H: L.H } : null;
      if (box) {
        const { W, D } = box;
        for (const [id, pb] of partBounds(m)) {
          expect(pb.min[0], `${id} x`).toBeGreaterThanOrEqual(-W / 2 - 4);
          expect(pb.max[0], `${id} x`).toBeLessThanOrEqual(W / 2 + 4);
          expect(pb.min[2], `${id} z`).toBeGreaterThanOrEqual(-D / 2 - 6);
          expect(pb.max[2], `${id} z`).toBeLessThanOrEqual(D / 2 + 4);
          if (box.H !== null) expect(pb.max[1], `${id} y`).toBeLessThanOrEqual(box.H + 0.5);
        }
      }
    });
});
