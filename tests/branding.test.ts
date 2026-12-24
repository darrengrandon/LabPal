import { describe, expect, it } from 'vitest';
import { chassisFont, classifyCpu, classifyGpu, classifyRam, driveBranding } from '@/lib/hardware/branding';
import { capacityStr } from '@/lib/hardware/drives';

// Strings as systeminformation reports them on Linux (lspci names) and macOS.
describe('classifyGpu', () => {
  it('GeForce RTX: Founders Edition when NVIDIA built the card, partner coolers by tier', () => {
    const fe = classifyGpu({ vendor: 'NVIDIA Corporation', subVendor: 'NVIDIA Corporation', model: 'AD104 [GeForce RTX 4070 SUPER]', vramMb: 12282 });
    expect(fe).toMatchObject({ vendor: 'nvidia', line: 'founders', shroud: 'founders-passthrough', fans: 2, slots: 2, brand: 'GEFORCE RTX', model: '4070 SUPER', vram: '12 GB', font: 'nvidia', name: 'NVIDIA GeForce RTX 4070 SUPER Founders Edition' });
    // Spec change (task 74): the 4070 SUPER FE is blacked out (LanOC, eteknix reviews); the 4090 FE stays silver.
    expect(fe!.colourway.shroud).toBe('anodized');
    expect(classifyGpu({ vendor: 'NVIDIA Corporation', subVendor: 'NVIDIA Corporation', model: 'AD102 [GeForce RTX 4090]' })!.colourway.shroud).toBe('metal');
    expect(classifyGpu({ vendor: 'NVIDIA Corporation', subVendor: 'NVIDIA Corporation', model: 'AD102 [GeForce RTX 4090]', vramMb: 24564 })).toMatchObject({ shroud: 'founders-passthrough', slots: 3, lengthMm: 304, vram: '24 GB' });
    expect(classifyGpu({ vendor: 'NVIDIA Corporation', subVendor: 'Micro-Star International Co., Ltd. [MSI]', model: 'GeForce RTX 4090', vramMb: 24564 })).toMatchObject({ line: 'geforce', shroud: 'triple-fan', fans: 3, slots: 3 });
    expect(classifyGpu({ vendor: 'NVIDIA Corporation', subVendor: 'ASUSTeK Computer Inc.', model: 'GA106 [GeForce RTX 3060]', vramMb: 12288 })).toMatchObject({ shroud: 'dual-fan', fans: 2, model: '3060' });
    expect(classifyGpu({ vendor: 'NVIDIA Corporation', model: 'TU116 [GeForce GTX 1660 SUPER]' })).toMatchObject({ brand: 'GEFORCE GTX', model: '1660 SUPER', shroud: 'dual-fan', vram: null });
    expect(classifyGpu({ vendor: 'NVIDIA Corporation', model: 'GP108 [GeForce GT 1030]' })).toMatchObject({ shroud: 'blower', fans: 1, slots: 1 });
  });

  it('NVIDIA workstation cards are blowers; datacenter cards are passive', () => {
    expect(classifyGpu({ vendor: 'NVIDIA Corporation', model: 'GA102GL [RTX A6000]', vramMb: 49140 })).toMatchObject({ line: 'workstation', shroud: 'blower', fans: 1, brand: 'NVIDIA RTX', vram: '48 GB' });
    expect(classifyGpu({ vendor: 'NVIDIA Corporation', model: 'TU117GL [T400 4GB]' })).toMatchObject({ line: 'workstation', slots: 1 });
    expect(classifyGpu({ vendor: 'NVIDIA Corporation', model: 'TU104GL [Tesla T4]', vramMb: 15360 })).toMatchObject({ line: 'datacenter', shroud: 'passive-workstation', fans: 0, slots: 1, model: 'T4' });
    expect(classifyGpu({ vendor: 'NVIDIA Corporation', model: 'GA100 [A100 PCIe 80GB]' })).toMatchObject({ shroud: 'passive-workstation', slots: 2 });
  });

  it('Radeon: AMD reference designs, partner cards, Radeon Pro, Instinct', () => {
    expect(classifyGpu({ vendor: 'Advanced Micro Devices, Inc. [AMD/ATI]', subVendor: 'Advanced Micro Devices, Inc. [AMD/ATI]', model: 'Navi 31 [Radeon RX 7900 XT/7900 XTX/7900M]', vramMb: 24560 })).toMatchObject({ vendor: 'amd', line: 'radeon-reference', shroud: 'triple-fan', slots: 2.5, brand: 'RADEON', model: 'RX 7900 XT', font: 'amd' });
    expect(classifyGpu({ vendor: 'Advanced Micro Devices, Inc. [AMD/ATI]', subVendor: 'Sapphire Technology Limited', model: 'Navi 33 [Radeon RX 7600]', vramMb: 8176 })).toMatchObject({ line: 'radeon', shroud: 'dual-fan', vram: '8 GB' });
    expect(classifyGpu({ vendor: 'Advanced Micro Devices, Inc. [AMD/ATI]', model: 'Navi 31 [Radeon Pro W7900]' })).toMatchObject({ line: 'radeon-pro', shroud: 'blower', brand: 'RADEON PRO' });
    expect(classifyGpu({ vendor: 'Advanced Micro Devices, Inc. [AMD/ATI]', model: 'Aldebaran/MI200 [Instinct MI210]' })).toMatchObject({ line: 'instinct', fans: 0 });
  });

  it('Intel Arc: dual-fan Limited Edition, small single-fan A3xx and Pro', () => {
    expect(classifyGpu({ vendor: 'Intel Corporation', model: 'DG2 [Arc A770]', vramMb: 16032 })).toMatchObject({ vendor: 'intel', line: 'arc', shroud: 'dual-fan', brand: 'INTEL ARC', model: 'A770', font: 'intel' });
    expect(classifyGpu({ vendor: 'Intel Corporation', model: 'Battlemage G21 [Arc B580]' })).toMatchObject({ shroud: 'dual-fan', model: 'B580' });
    // Arc A380 cards are single-fan, dual-slot (there is no blower A380); A310 is half-height.
    expect(classifyGpu({ vendor: 'Intel Corporation', model: 'DG2 [Arc A380]' })).toMatchObject({ shroud: 'single-fan', slots: 2 });
    expect(classifyGpu({ vendor: 'Intel Corporation', model: 'DG2 [Arc Pro A40/A50]' })).toMatchObject({ brand: 'INTEL ARC PRO', model: 'A40' });
  });

  it('integrated, BMC and virtual adapters are not cards: nothing is drawn', () => {
    for (const g of [
      { vendor: 'Intel Corporation', model: 'Alder Lake-S GT1 [UHD Graphics 770]' },
      { vendor: 'Intel Corporation', model: 'Meteor Lake-P [Intel Arc Graphics]' },
      { vendor: 'Intel Corporation', model: 'Iris Xe Graphics' },
      { vendor: 'Advanced Micro Devices, Inc. [AMD/ATI]', model: 'Raphael' },
      { vendor: 'Advanced Micro Devices, Inc. [AMD/ATI]', model: 'Cezanne [Radeon Vega Series / Radeon Vega Mobile Series]' },
      { vendor: 'Apple', model: 'Apple M2 Pro' },
      { vendor: 'Broadcom', model: 'VideoCore VII' },
      { vendor: 'Matrox Electronics Systems Ltd.', model: 'Integrated Matrox G200eW3 Graphics Controller' },
      { vendor: 'ASPEED Technology, Inc.', model: 'ASPEED Graphics Family' },
      { vendor: 'VMware', model: 'SVGA II Adapter' },
      { vendor: 'Red Hat, Inc.', model: 'QXL paravirtual graphic card' },
      { vendor: 'NVIDIA Corporation', model: '' },
    ])
      expect(classifyGpu(g), g.model).toBeNull();
  });
});

describe('classifyCpu', () => {
  it('EPYC and Xeon in a rack server get the 1U passive heatsink and their series on the IHS', () => {
    expect(classifyCpu('AMD EPYC 7763 64-Core Processor', 'server')).toEqual({ vendor: 'amd', family: 'epyc', cooler: '1u-passive', ihsBrand: 'AMD EPYC', ihsModel: '7763', font: 'amd' });
    expect(classifyCpu('Intel(R) Xeon(R) Gold 6230 CPU @ 2.10GHz', 'server')).toEqual({ vendor: 'intel', family: 'xeon', cooler: '1u-passive', ihsBrand: 'INTEL XEON', ihsModel: 'Gold 6230', font: 'intel' });
    expect(classifyCpu('Intel Xeon® Silver 4214', 'server').ihsModel).toBe('Silver 4214');
  });

  it('Ryzen: a 9-series X part in a tower gets an AIO block, others an air tower; embedded parts stay bare', () => {
    expect(classifyCpu('AMD Ryzen 9 7950X 16-Core Processor', 'tower')).toMatchObject({ family: 'ryzen', cooler: 'aio-block', ihsBrand: 'RYZEN 9', ihsModel: '7950X', font: 'amd' });
    expect(classifyCpu('AMD Ryzen 5 5600G with Radeon Graphics', 'tower')).toMatchObject({ cooler: 'tower-air', ihsBrand: 'RYZEN 5' });
    expect(classifyCpu('AMD Ryzen Embedded R1600', 'nas')).toMatchObject({ cooler: 'bare-ihs', ihsBrand: 'RYZEN EMBEDDED', ihsModel: 'R1600' });
    expect(classifyCpu('AMD Ryzen Threadripper PRO 5995WX 64-Cores', 'tower')).toMatchObject({ family: 'threadripper', cooler: 'aio-block', ihsBrand: 'THREADRIPPER PRO', ihsModel: '5995WX' });
  });

  it('Intel Core and Core Ultra', () => {
    expect(classifyCpu('Intel Core i7-10700T', 'minipc')).toMatchObject({ family: 'core', cooler: 'bare-ihs', ihsBrand: 'INTEL CORE', ihsModel: 'i7-10700T', font: 'intel' });
    expect(classifyCpu('13th Gen Intel(R) Core(TM) i9-13900K', 'tower')).toMatchObject({ cooler: 'aio-block', ihsModel: 'i9-13900K' });
    expect(classifyCpu('Intel(R) Core(TM) Ultra 7 155H', 'minipc')).toMatchObject({ family: 'core-ultra', ihsModel: '7 155H' });
    expect(classifyCpu('Intel N100', 'minipc')).toMatchObject({ family: 'intel', ihsBrand: 'INTEL' });
  });

  it('Apple M-series and the Pi 5 are SoCs, lettered in mono', () => {
    expect(classifyCpu('Apple M2 Pro', 'minipc')).toEqual({ vendor: 'apple', family: 'apple-m', cooler: 'sbc-soc', ihsBrand: '', ihsModel: 'M2 PRO', font: 'mono' });
    expect(classifyCpu('ARM Cortex-A76', 'sbc')).toMatchObject({ vendor: 'arm', cooler: 'sbc-soc', font: 'mono' });
    expect(classifyCpu('Broadcom BCM2712', 'sbc')).toMatchObject({ vendor: 'broadcom', ihsModel: 'BCM2712', cooler: 'sbc-soc' });
    expect(classifyCpu('', 'other')).toMatchObject({ family: 'x86', cooler: 'bare-ihs' });
  });
});

describe('classifyRam', () => {
  it('enthusiast kits by part number get heat spreaders; server and OEM modules are bare PCBs', () => {
    expect(classifyRam('G Skill Intl', 'F5-6000J3038F16G', 'DDR5')).toEqual({ style: 'heatspreader', brand: 'G.SKILL', spreader: 'metalDark', font: 'mono' });
    expect(classifyRam('Corsair', 'CMK32GX4M2B3200C16', 'DDR4')).toMatchObject({ style: 'heatspreader', brand: 'CORSAIR' });
    expect(classifyRam('Kingston', 'KF560C36-16', 'DDR5')).toMatchObject({ style: 'heatspreader', brand: 'KINGSTON FURY' });
    expect(classifyRam('Samsung', 'M393A4K40DB3-CWE', 'DDR4 RDIMM')).toMatchObject({ style: 'bare', brand: 'SAMSUNG', spreader: 'pcb' });
    expect(classifyRam('Corsair', 'CMK32GX4M2B3200C16', 'DDR4 ECC')).toMatchObject({ style: 'bare' }); // ECC wins
    expect(classifyRam(null, null, null)).toEqual({ style: 'bare', brand: null, spreader: 'pcb', font: 'mono' });
  });
});

describe('driveBranding and chassis lettering', () => {
  it('drive forms, accents and capacity', () => {
    expect(driveBranding({ kind: 'nvme', brand: 'Samsung', model: 'Samsung SSD 980 500GB', size: 500e9 }, capacityStr)).toMatchObject({ form: 'm2', brand: 'SAMSUNG', label: 'Samsung SSD 980 500GB', accent: 'labelDark', font: 'mono', line: 'Samsung 980' });
    expect(driveBranding({ kind: 'hdd', brand: 'WD', model: 'WDC WD80EFZZ', size: 8e12 }, capacityStr)).toMatchObject({ form: '35', accent: 'labelRed', line: 'WD Red Plus', sub: capacityStr(8e12) });
    // An unknown model keeps the plain sticker of its form.
    expect(driveBranding({ kind: 'hdd', brand: null, model: 'ACME 4TB', size: 4e12 }, capacityStr)).toMatchObject({ form: '35', accent: 'label', line: null });
    expect(driveBranding({ kind: 'sd', brand: null, model: '', size: 64e9 }, capacityStr)).toMatchObject({ form: 'sd', label: 'Drive' });
  });
  it('rackmount servers and switches use the hairline grotesque', () => {
    expect(chassisFont('server')).toBe('hairline');
    expect(chassisFont('switch')).toBe('hairline');
    expect(chassisFont('tower')).toBe('mono');
  });
});

describe('branded tower assembly', async () => {
  const { buildAssembly } = await import('@/lib/hardware/assemblies');
  const { ALL_PROFILES } = await import('@/lib/hardware/registry');
  const { boundsOf, shapeBounds } = await import('@/lib/hardware/shapes');
  const tower = ALL_PROFILES.find((p) => p.id === 'tower-generic')!;
  const gpus = {
    founders: { vendor: 'NVIDIA Corporation', subVendor: 'NVIDIA Corporation', model: 'AD102 [GeForce RTX 4090]', vramMb: 24564 },
    triple: { vendor: 'NVIDIA Corporation', subVendor: 'MSI', model: 'GeForce RTX 4080 SUPER', vramMb: 16384 },
    dual: { vendor: 'Intel Corporation', model: 'DG2 [Arc A770]', vramMb: 16384 },
    blower: { vendor: 'NVIDIA Corporation', model: 'GA102GL [RTX A6000]', vramMb: 49152 },
    passive: { vendor: 'NVIDIA Corporation', model: 'GA100 [A100 PCIe 80GB]', vramMb: 81920 },
  };
  const overlap = (a: ReturnType<typeof shapeBounds>, b: ReturnType<typeof shapeBounds>) => {
    let v = 1;
    for (let i = 0; i < 3; i++) v *= Math.max(0, Math.min(a.max[i]!, b.max[i]!) - Math.max(a.min[i]!, b.min[i]!));
    return v;
  };
  const chassis = boundsOf(buildAssembly(tower).parts.filter((p) => p.id === null).flatMap((p) => p.shapes));

  for (const [name, gpu] of Object.entries(gpus))
    for (const cpu of ['AMD Ryzen 9 7950X 16-Core Processor', 'Intel Core i5-12400'])
      for (const mem of [{ type: 'DDR5', vendor: 'G Skill Intl', part: 'F5-6000J3038F16G' }, { type: 'DDR4', vendor: 'Samsung', part: 'M378A1K43EB2-CWE' }])
        it(`${name} card, ${cpu.split(' ')[2]} cooler, ${mem.vendor} memory: no collisions, inside the case`, () => {
          const model = buildAssembly(tower, { gpus: [gpu], cpu: { model: cpu }, mem });
          const shapes = model.parts.filter((p) => p.id).flatMap((p) => p.shapes.filter((s) => s.t !== 'text').map((s) => ({ id: p.id!, b: shapeBounds(s) })));
          const hits: string[] = [];
          for (let i = 0; i < shapes.length; i++)
            for (let j = i + 1; j < shapes.length; j++) {
              const a = shapes[i]!;
              const c = shapes[j]!;
              if (a.id !== c.id && overlap(a.b, c.b) > 2) hits.push(`${a.id} × ${c.id}`);
            }
          expect([...new Set(hits)]).toEqual([]);
          const all = boundsOf(model.parts.flatMap((p) => p.shapes));
          for (let k = 0; k < 3; k++) {
            expect(all.min[k]!).toBeGreaterThanOrEqual(chassis.min[k]! - 0.5);
            expect(all.max[k]!).toBeLessThanOrEqual(chassis.max[k]! + 0.5);
          }
        });

  it('only detected parts: integrated graphics only → no card; no adapter report → the profile card; same report → same model', () => {
    const none = buildAssembly(tower, { gpus: [{ vendor: 'Intel Corporation', model: 'Alder Lake-S GT1 [UHD Graphics 770]' }] });
    expect(none.parts.some((p) => p.id === 'gpu')).toBe(false);
    expect(buildAssembly(tower, {}).parts.some((p) => p.id === 'gpu')).toBe(true);
    const a = buildAssembly(tower, { gpus: [gpus.founders] });
    expect(buildAssembly(tower, { gpus: [{ ...gpus.founders }] })).toBe(a);
    expect(buildAssembly(tower, { gpus: [gpus.triple] })).not.toBe(a);
  });

  it('the parts list names the detected card, or drops it', async () => {
    const { brandingFor, brandedParts } = await import('@/lib/hardware/branding');
    const parts = brandedParts(tower.parts, brandingFor('tower', { gpus: [gpus.founders, gpus.dual], cpu: { model: 'AMD Ryzen 9 7950X' }, mem: { type: 'DDR5', vendor: 'G Skill Intl', part: 'F5-6000J3038F16G' } }));
    const gpu = parts.find((p) => p.id === 'gpu')!;
    expect(gpu.label).toBe('NVIDIA GeForce RTX 4090 Founders Edition');
    expect(gpu.specs).toEqual([['Memory', '24 GB'], ['Cooler', 'Flow-through, two fans'], ['Size', '304 mm, 3-slot'], ['Cards', '2'], ['Slot', 'PCIe ×16']]);
    expect(parts.find((p) => p.id === 'cpu')!.specs).toContainEqual(['Cooler', 'All-in-one liquid cooler']);
    expect(parts.find((p) => p.id === 'ram')!.specs).toContainEqual(['Modules', 'G.SKILL, with heat spreaders']);
    expect(brandedParts(tower.parts, brandingFor('tower', { gpus: [] })).some((p) => p.id === 'gpu')).toBe(false);
    expect(brandedParts(tower.parts, brandingFor('tower', undefined))).toEqual(tower.parts);
  });
});
