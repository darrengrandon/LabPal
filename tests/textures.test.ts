import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import { FONT_FACES, createTextureCache, ensureFont, fontString, labelKey, layoutLabel, paintLabel, type FontEnv, type LabelSpec } from '@/lib/hardware/textures';
import { buildAssembly } from '@/lib/hardware/assemblies';
import { ALL_PROFILES } from '@/lib/hardware/registry';
import { fittedAssembly } from '@/lib/hardware/drives';
import { boundsOf, modelBounds, shapeBounds, type AssemblyModel, type Shape } from '@/lib/hardware/shapes';
import type { StorageReport } from '@/lib/hardware/storage';

const spec = (o: Partial<LabelSpec> = {}): LabelSpec => ({ role: 'nvidia', label: 'GeForce RTX 4070 Super', sub: '12 GB', w: 150, d: 18, size: 6, color: 'rgb(1, 2, 3)', ...o });
const profile = (id: string) => ALL_PROFILES.find((p) => p.id === id)!;
type Text = Extract<Shape, { t: 'text' }>;
const texts = (m: AssemblyModel, part?: string) => m.parts.filter((p) => part === undefined || p.id === part).flatMap((p) => p.shapes.filter((s): s is Text => s.t === 'text'));

describe('lettering layout', () => {
  it('brand roles set the case and spacing; intel and mono keep the case as reported', () => {
    expect(layoutLabel(spec()).lines[0]!.text).toBe('GEFORCE RTX 4070 SUPER');
    expect(layoutLabel(spec({ role: 'amd', label: 'Ryzen 9' })).lines[0]!.text).toBe('RYZEN 9');
    expect(layoutLabel(spec({ role: 'hairline', label: 'PowerEdge' })).lines[0]!.text).toBe('POWEREDGE');
    expect(layoutLabel(spec({ role: 'intel', label: 'Intel Core' })).lines[0]!.text).toBe('Intel Core');
    expect(layoutLabel(spec({ role: 'mono', label: 'BCM2712' })).lines[0]!.text).toBe('BCM2712');
    expect(layoutLabel(spec({ role: 'hairline' })).lines[0]!.letterSpacing).toBeGreaterThan(layoutLabel(spec({ role: 'intel' })).lines[0]!.letterSpacing);
    expect(fontString('nvidia', 40)).toBe('700 40px "LabPal Lettering Chakra Petch", sans-serif');
    expect(fontString('mono', 40)).toBe('500 40px "IBM Plex Mono", monospace');
  });

  it('a label alone is centred; with a sublabel a crisp rule sits between them, inside the plane', () => {
    const one = layoutLabel(spec({ sub: undefined }));
    expect(one.rule).toBeNull();
    expect(one.lines).toHaveLength(1);
    expect(one.lines[0]!.y).toBe(one.height / 2);
    const two = layoutLabel(spec());
    const [a, b] = two.lines as [(typeof two.lines)[0], (typeof two.lines)[0]];
    expect(a.y).toBeLessThan(two.rule!.y);
    expect(b.y).toBeGreaterThan(two.rule!.y);
    expect(two.rule!.y % 1).toBe(0.5); // centred on a pixel row
    expect(Number.isInteger(two.rule!.thickness)).toBe(true);
    const px = (l: typeof a) => Number(/ (\d+)px /.exec(l.font)![1]);
    expect(a.y - px(a) / 2).toBeGreaterThanOrEqual(0);
    expect(b.y + px(b) / 2).toBeLessThanOrEqual(two.height);
    expect(px(b)).toBeLessThan(px(a));
    for (const l of two.lines) expect(l.maxWidth).toBeLessThan(two.width);
  });

  it('canvas size follows the plane at 24 px/mm, capped for large planes', () => {
    expect(layoutLabel(spec({ w: 10, d: 5 }))).toMatchObject({ width: 240, height: 120 });
    const big = layoutLabel(spec({ w: 300, d: 40 }));
    expect(big.width).toBe(2048);
    expect(big.height).toBe(Math.round(40 * (2048 / 300)));
  });

  it('paints monochrome text and a pixel-aligned rule', () => {
    const calls: string[] = [];
    const ctx = {
      fillStyle: '' as unknown,
      font: '',
      textAlign: 'start' as CanvasTextAlign,
      textBaseline: 'alphabetic' as CanvasTextBaseline,
      letterSpacing: '0px',
      clearRect: () => calls.push('clear'),
      fillText: (t: string) => calls.push(`text:${t}:${ctx.font}:${String(ctx.fillStyle)}`),
      fillRect: (x: number, y: number, w: number, h: number) => calls.push(`rect:${[x, y, w, h].every(Number.isInteger)}`),
    };
    paintLabel(ctx, layoutLabel(spec()), 'rgb(1, 2, 3)');
    expect(calls[0]).toBe('clear');
    expect(calls.filter((c) => c.startsWith('text:'))).toHaveLength(2);
    expect(calls.every((c) => !c.startsWith('text:') || c.endsWith('rgb(1, 2, 3)'))).toBe(true);
    expect(calls).toContain('rect:true');
  });

  it('the cache key is the lettering: role, label, sublabel (and what changes the pixels)', () => {
    const k = labelKey(spec());
    expect(labelKey(spec())).toBe(k);
    for (const o of [{ role: 'amd' as const }, { label: 'X' }, { sub: '16 GB' }, { sub: undefined }, { color: 'rgb(0, 0, 0)' }, { w: 151 }]) expect(labelKey(spec(o))).not.toBe(k);
  });
});

describe('lettering fonts', () => {
  const env = (load: () => Promise<unknown> = () => Promise.resolve([])) => {
    const log: string[] = [];
    const e: FontEnv = {
      fonts: { add: (f) => log.push(`add:${(f as unknown as { family: string }).family}`), load: (font) => (log.push(`load:${font}`), load()) },
      makeFace: (family, url, weight) => ({ family, url, weight }) as unknown as FontFace,
    };
    return { e, log };
  };

  it('registers the face once, then waits for document.fonts.load before reporting ready', async () => {
    const { e, log } = env();
    expect(await ensureFont('nvidia', e)).toBe(true);
    await ensureFont('nvidia', e);
    expect(log).toEqual(['add:LabPal Lettering Chakra Petch', 'load:700 32px "LabPal Lettering Chakra Petch", sans-serif']);
  });

  it('nothing is drawn until the font has loaded', async () => {
    let finish!: () => void;
    const { e } = env(() => new Promise<void>((r) => (finish = r)));
    const ready = vi.fn();
    const p = ensureFont('amd', e).then(ready);
    await Promise.resolve();
    expect(ready).not.toHaveBeenCalled();
    finish();
    await p;
    expect(ready).toHaveBeenCalledWith(true);
  });

  it('the app mono is loaded, not registered again; a failed load falls back', async () => {
    const { e, log } = env();
    await ensureFont('mono', e);
    expect(log).toEqual(['load:500 32px "IBM Plex Mono", monospace']);
    expect(await ensureFont('intel', env(() => Promise.reject(new Error('offline'))).e)).toBe(false);
    expect(await ensureFont('intel', null)).toBe(false);
  });

  it('every vendored face exists, is woff2, and its licence is recorded', () => {
    const dir = path.join(process.cwd(), 'public');
    const readme = fs.readFileSync(path.join(dir, 'fonts/README.md'), 'utf8');
    for (const f of Object.values(FONT_FACES).filter((x) => x.file)) {
      const file = path.join(dir, f.file!);
      expect(fs.readFileSync(file).subarray(0, 4).toString('latin1'), f.file).toBe('wOF2');
      const name = path.basename(f.file!);
      const row = readme.split('\n').find((l) => l.includes(name));
      expect(row, name).toMatch(/SIL OFL 1\.1, `(OFL-\w+\.txt)`/);
      const licence = /`(OFL-\w+\.txt)`/.exec(row!)![1]!;
      expect(fs.readFileSync(path.join(dir, 'fonts', licence), 'utf8')).toContain('SIL Open Font License, Version 1.1');
    }
  });
});

describe('texture cache', () => {
  const setup = () => {
    const made: string[] = [];
    const disposed: string[] = [];
    let resolve!: () => void;
    const gate = new Promise<void>((r) => (resolve = r));
    const cache = createTextureCache(
      async (s) => {
        made.push(s.label);
        await gate;
        return { id: s.label };
      },
      (t) => disposed.push(t.id),
    );
    return { cache, made, disposed, open: resolve };
  };

  it('identical lettering is drawn once and shared; disposed when the last user releases it', async () => {
    const { cache, made, disposed, open } = setup();
    const a = cache.acquire(spec());
    const b = cache.acquire(spec());
    open();
    expect(await a).toBe(await b);
    expect(made).toEqual(['GeForce RTX 4070 Super']);
    cache.release(spec());
    expect(disposed).toEqual([]);
    cache.release(spec());
    expect(disposed).toEqual(['GeForce RTX 4070 Super']);
    expect(cache.size).toBe(0);
    cache.release(spec()); // extra release: ignored
    expect(disposed).toHaveLength(1);
  });

  it('released while still drawing: disposed as soon as it is done; acquiring again draws anew', async () => {
    const { cache, made, disposed, open } = setup();
    const p = cache.acquire(spec());
    cache.release(spec());
    open();
    await p;
    await Promise.resolve();
    expect(disposed).toEqual(['GeForce RTX 4070 Super']);
    await cache.acquire(spec());
    expect(made).toHaveLength(2);
  });
});

describe('lettering on the models', () => {
  const tower = profile('tower-generic');
  const forge = {
    cpu: { model: 'AMD Ryzen 9 7950X 16-Core Processor' },
    mem: { type: 'DDR5', vendor: 'G Skill Intl', part: 'F5-6000J3038F32G' },
    gpus: [
      { vendor: 'NVIDIA Corporation', subVendor: 'NVIDIA Corporation', model: 'AD104 [GeForce RTX 4070 SUPER]', vramMb: 12282 },
      { vendor: 'Advanced Micro Devices, Inc. [AMD/ATI]', model: 'Raphael', vramMb: null },
    ],
  };

  it('the GPU edge carries authentic brand lettering facing the side window', () => {
    // Spec change (Phase 8): real RTX 4070 SUPER Founders Edition side edge reads
    // "GeForce RTX" only; the full model and VRAM stay on the backplate and Inspector drawer.
    const [side, back] = texts(buildAssembly(tower, forge), 'gpu');
    expect(side).toMatchObject({ text: 'GeForce RTX', font: 'nvidia', face: '+x' });
    expect(side?.sub).toBeUndefined();
    expect(back).toMatchObject({ text: 'RTX 4070 SUPER', sub: '12 GB', font: 'nvidia' });
    const intel = texts(buildAssembly(tower, { gpus: [{ vendor: 'Intel Corporation', model: 'DG2 [Arc A770]', vramMb: 16384 }] }), 'gpu');
    expect(intel[0]).toMatchObject({ text: 'INTEL ARC A770', sub: '16 GB', font: 'intel' });
  });

  it('the CPU model is printed on the cooler: AIO pump cap or the air tower top', () => {
    expect(texts(buildAssembly(tower, forge), 'cpu')[0]).toMatchObject({ text: 'RYZEN 9', sub: '7950X', font: 'amd', face: '+x' });
    const air = texts(buildAssembly(tower, { cpu: { model: 'Intel(R) Core(TM) i5-12400' } }), 'cpu')[0]!;
    expect(air).toMatchObject({ text: 'INTEL CORE', sub: 'i5-12400', font: 'intel' });
    expect(air.face).toBeUndefined();
  });

  it('nothing is lettered that was not reported', () => {
    const m = buildAssembly(tower, {});
    expect(texts(m, 'gpu')).toEqual([]);
    expect(texts(m, 'cpu')).toEqual([]);
  });

  it('the Pi 5 SoC lid, rackmount bezels and switch bezel', () => {
    expect(texts(buildAssembly(profile('raspberry-pi-5')), 'soc')[0]).toMatchObject({ text: 'BCM2712', font: 'mono' });
    const ears = texts(buildAssembly(profile('dell-poweredge-r740'))).filter((t) => t.font === 'hairline');
    expect(ears.map((t) => t.text)).toEqual(['Dell', 'R740']);
    expect(texts(buildAssembly(profile('unifi-usw-24-poe'))).find((t) => t.font === 'hairline')).toMatchObject({ text: 'UniFi Switch 24 PoE', face: '+z' });
  });

  it('drives carry model and capacity in the mono, on their outward face', () => {
    const storage = {
      drives: [{ name: 'nvme0n1', device: '/dev/nvme0n1', kind: 'nvme', interface: 'NVMe', model: 'WD_BLACK SN850X 2000GB', brand: 'WD', serial: null, size: 2e12, removable: false, temp: null, smart: 'ok', health: null, raid: null, partitions: [] }],
      arrays: [],
      scans: [],
    } as unknown as StorageReport;
    const fitted = fittedAssembly('t', buildAssembly(tower, forge), storage)!;
    expect(texts(fitted.model, 'drive:nvme0n1')[0]).toMatchObject({ text: 'WD_BLACK SN850X 2000GB', sub: '2 TB', font: 'mono', face: '+x' });
  });

  it('every lettering plane lies on its part, never floating off it', () => {
    const models: AssemblyModel[] = [...ALL_PROFILES.map((p) => buildAssembly(p)), buildAssembly(tower, forge)];
    for (const m of models)
      for (const part of m.parts) {
        const solid = part.shapes.filter((s) => s.t !== 'text');
        const host = solid.length ? boundsOf(solid) : modelBounds(m);
        for (const t of part.shapes.filter((s) => s.t === 'text')) {
          const b = shapeBounds(t);
          for (let k = 0; k < 3; k++) {
            expect(b.min[k]!, `${part.id} ${t.text}`).toBeGreaterThanOrEqual(host.min[k]! - 0.1);
            expect(b.max[k]!, `${part.id} ${t.text}`).toBeLessThanOrEqual(host.max[k]! + 0.1);
          }
        }
      }
  });
});

describe('drive label ink', () => {
  it('follows the largest surface on the labelled side, not the outermost small part', async () => {
    const { driveLabel } = await import('@/lib/hardware/drives');
    const { box } = await import('@/lib/hardware/shapes');
    const drive = { name: 'nvme0n1', kind: 'nvme', model: 'X', brand: null, size: 1e12 } as unknown as Parameters<typeof driveLabel>[1];
    // M.2 stick on a vertical board: green PCB, dark packages, a light screw sticking out furthest.
    const label = driveLabel([box([0.4, 0, 0], [0.8, 22, 80], 'pcb'), box([1.4, 0, -4], [1.2, 13, 15], 'package'), box([1.6, 0, 39], [1.6, 5, 5], 'metal')], drive)!;
    expect(label).toMatchObject({ face: '+x', m: 'silk' });
    expect(driveLabel([box([0, 10, 0], [101.6, 20, 147], 'label')], drive)).toMatchObject({ m: 'plastic', rot: 90 });
  });
});

describe('brand safety', () => {
  it('ships no vendor logo images: lettering is canvas text, public/ holds only the app icons, fonts and model notes', () => {
    const root = path.resolve(__dirname, '..', 'public');
    const walk = (d: string): string[] => fs.readdirSync(d, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(path.join(d, e.name)) : [path.relative(root, path.join(d, e.name))]));
    const images = walk(root).filter((f) => /\.(png|jpe?g|gif|webp|avif|svg|ico)$/i.test(f));
    expect(images.sort()).toEqual(['icon-192.png', 'icon-512.png', 'icon.svg']);
  });
});
