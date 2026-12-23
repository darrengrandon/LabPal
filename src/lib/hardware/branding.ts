import type { Mat } from './shapes';
import type { StorageDrive } from './storage';

/**
 * Brand-accurate but procedural: systeminformation's vendor / model strings → visual profiles
 * the assemblies draw from primitives (no model files). Pure functions; colourways are material
 * keys (matte tokens in globals.css), never colours. Only detected parts get a profile:
 * integrated and virtual GPUs return null, so no card is drawn for them.
 */

/** Lettering family for printed labels (task 55 maps these to fonts). */
export type FontRole = 'nvidia' | 'amd' | 'intel' | 'mono' | 'hairline';

export type GpuShroud = 'blower' | 'dual-fan' | 'triple-fan' | 'founders-passthrough' | 'passive-workstation';
export type GpuLine = 'founders' | 'geforce' | 'workstation' | 'datacenter' | 'radeon-reference' | 'radeon' | 'radeon-pro' | 'instinct' | 'arc' | 'generic';

export type GpuProfile = {
  vendor: 'nvidia' | 'amd' | 'intel' | 'other';
  line: GpuLine;
  shroud: GpuShroud;
  fans: 0 | 1 | 2 | 3;
  /** Card length in mm and thickness in expansion slots. */
  lengthMm: number;
  slots: 1 | 2 | 2.5 | 3;
  colourway: { shroud: Mat; accent: Mat; backplate: Mat };
  /** Silkscreen: series wordmark, model, memory. */
  brand: string;
  model: string;
  vram: string | null;
  /** Display name for the parts list. */
  name: string;
  font: FontRole;
};

export type GpuInput = { vendor: string; subVendor?: string; model: string; vramMb?: number | null };

const INTEGRATED = /\b(uhd|hd graphics|iris|xe graphics|radeon(\(tm\))? graphics|vega \d+ graphics|radeon vega|renoir|cezanne|rembrandt|raphael|phoenix|hawk point|strix|lucienne|barcelo|picasso|raven|granite ridge|videocore|v3d|mali|adreno|apple m\d|apple gpu)\b/i;
const VIRTUAL = /\b(vmware|svga|qxl|virtio|bochs|cirrus|llvmpipe|microsoft basic|hyper-v|parallels|virtualbox|matrox|aspeed|mga g200|g200e)\b/i;

const vramStr = (mb: number | null | undefined) => (mb && mb >= 512 ? `${Number((mb / 1024).toFixed(mb % 1024 ? 1 : 0))} GB` : null);

/** Tier (last two digits of the model number) → class: 90/80 top, 70 upper, 60 and below mid. */
const tierOf = (n: number) => n % 100;

export function classifyGpu(g: GpuInput): GpuProfile | null {
  const model = g.model.replace(/\s+/g, ' ').trim();
  const vendorStr = `${g.vendor} ${model}`;
  const sub = g.subVendor ?? '';
  if (!model || VIRTUAL.test(vendorStr) || INTEGRATED.test(model)) return null;
  const vram = vramStr(g.vramMb);
  const base = { vram };

  if (/nvidia/i.test(vendorStr) || /\b(geforce|quadro|tesla|rtx|gtx)\b/i.test(model)) {
    const clean = model.replace(/^nvidia\s+/i, '').replace(/^(ad|ga|tu|gb)\d+\w*\s*\[(.*)\]$/i, '$2');
    if (/\b(tesla|a100|h100|h200|b100|b200|l40s?|l4|a40|a30|a16|a10|a2|t4)\b/i.test(clean) && !/\b(rtx|quadro|geforce)\b/i.test(clean)) {
      const short = /\b(t4|l4|a2)\b/i.test(clean);
      return { ...base, vendor: 'nvidia', line: 'datacenter', shroud: 'passive-workstation', fans: 0, lengthMm: short ? 168 : 267, slots: short ? 1 : 2, colourway: { shroud: 'metalDark', accent: 'metal', backplate: 'metalDark' }, brand: 'NVIDIA', model: clean.replace(/^tesla\s+/i, ''), name: `NVIDIA ${clean}`, font: 'nvidia' };
    }
    if (/\b(quadro|rtx a\d{3,4}|rtx \d{4} ada|t\d{3,4}\b|rtx pro)/i.test(clean)) {
      const small = /\b(t4\d0|t[46]00|t1000|a[24]000|2000 ada|4000 sff)\b/i.test(clean);
      return { ...base, vendor: 'nvidia', line: 'workstation', shroud: 'blower', fans: 1, lengthMm: small ? 168 : 267, slots: small ? 1 : 2, colourway: { shroud: 'chassis', accent: 'metal', backplate: 'metalDark' }, brand: 'NVIDIA RTX', model: clean.replace(/^(quadro|nvidia)\s+/i, ''), name: `NVIDIA ${clean}`, font: 'nvidia' };
    }
    const rtx = /\b(rtx|gtx|gt)\s*(\d{3,4})\s*(ti super|ti|super)?\b/i.exec(clean);
    const num = rtx ? Number(rtx[2]) : 0;
    const series = rtx ? rtx[1]!.toUpperCase() : 'GEFORCE';
    const suffix = rtx?.[3] ? ` ${rtx[3].toUpperCase()}` : '';
    const modelLabel = rtx ? `${num}${suffix}` : clean.replace(/^geforce\s+/i, '');
    const name = `NVIDIA ${clean.startsWith('GeForce') || /^geforce/i.test(clean) ? clean : `GeForce ${clean}`}`;
    const t = tierOf(num);
    const gen = Math.floor(num / 1000);
    if (series === 'GT' || (num > 0 && num < 1000)) return { ...base, vendor: 'nvidia', line: 'geforce', shroud: 'blower', fans: 1, lengthMm: 170, slots: 1, colourway: { shroud: 'chassis', accent: 'metalDark', backplate: 'metalDark' }, brand: `GEFORCE ${series}`, model: modelLabel, name, font: 'nvidia' };
    const founders = /nvidia/i.test(sub) && series === 'RTX' && gen >= 3;
    if (founders) {
      const top = t >= 80;
      return { ...base, vendor: 'nvidia', line: 'founders', shroud: 'founders-passthrough', fans: 2, lengthMm: top ? 304 : t >= 70 ? 244 : 242, slots: t >= 90 ? 3 : 2, colourway: { shroud: 'metal', accent: 'metalDark', backplate: 'metal' }, brand: 'GEFORCE RTX', model: modelLabel, name: `${name} Founders Edition`, font: 'nvidia' };
    }
    const big = t >= 80 || (t === 70 && /ti|super/i.test(suffix));
    return { ...base, vendor: 'nvidia', line: 'geforce', shroud: big ? 'triple-fan' : 'dual-fan', fans: big ? 3 : 2, lengthMm: big ? 320 : 250, slots: big ? 3 : 2, colourway: { shroud: 'chassis', accent: 'metalDark', backplate: 'metalDark' }, brand: `GEFORCE ${series}`, model: modelLabel, name, font: 'nvidia' };
  }

  if (/\b(amd|ati|advanced micro)\b/i.test(vendorStr) || /\bradeon|instinct|firepro\b/i.test(model)) {
    const clean = model.replace(/^(amd|ati)\s+/i, '').replace(/^.*\[(.*)\]$/, '$1').replace(/^amd\s+/i, '');
    if (/\binstinct|mi\d{2,3}\b/i.test(clean)) return { ...base, vendor: 'amd', line: 'instinct', shroud: 'passive-workstation', fans: 0, lengthMm: 267, slots: 2, colourway: { shroud: 'metalDark', accent: 'metal', backplate: 'metalDark' }, brand: 'AMD INSTINCT', model: clean.replace(/^(amd\s+)?instinct\s+/i, ''), name: `AMD ${clean}`, font: 'amd' };
    if (/\b(radeon pro|firepro|pro w\d{4})\b/i.test(clean)) return { ...base, vendor: 'amd', line: 'radeon-pro', shroud: 'blower', fans: 1, lengthMm: 280, slots: 2, colourway: { shroud: 'metal', accent: 'metalDark', backplate: 'metalDark' }, brand: 'RADEON PRO', model: clean.replace(/^.*?(pro\s+)/i, '').toUpperCase(), name: `AMD ${clean}`, font: 'amd' };
    const rx = /\brx\s*(\d{3,4})\s*(xtx|xt|gre)?\b/i.exec(clean);
    const num = rx ? Number(rx[1]) : 0;
    const t = tierOf(num);
    const reference = /\b(amd|ati)\b/i.test(sub);
    // RX 6800 / 7900: the hundreds digit is the tier; the RX 9000 series moved it (9070, 9060).
    const big = num >= 9000 ? t >= 70 : num >= 1000 && Math.floor(num / 100) % 10 >= 8;
    const modelLabel = rx ? `RX ${num}${rx[2] ? ` ${rx[2].toUpperCase()}` : ''}` : clean.replace(/^radeon\s+/i, '');
    return { ...base, vendor: 'amd', line: reference ? 'radeon-reference' : 'radeon', shroud: big ? 'triple-fan' : 'dual-fan', fans: big ? 3 : 2, lengthMm: big ? (reference ? 287 : 320) : reference ? 204 : 250, slots: big ? (reference ? 2.5 : 3) : 2, colourway: { shroud: reference ? 'metalDark' : 'chassis', accent: reference ? 'metal' : 'metalDark', backplate: 'metalDark' }, brand: 'RADEON', model: modelLabel, name: `AMD Radeon ${modelLabel}`, font: 'amd' };
  }

  if (/\bintel\b/i.test(vendorStr) || /\barc\b/i.test(model)) {
    const arc = /\barc\s*(pro\s+)?([ab]\d{2,3}m?)\b/i.exec(model);
    if (!arc) return null; // anything else from Intel is integrated
    const pro = !!arc[1];
    const sku = arc[2]!.toUpperCase();
    const small = pro || /^A3/.test(sku);
    return { ...base, vendor: 'intel', line: 'arc', shroud: small ? 'blower' : 'dual-fan', fans: small ? 1 : 2, lengthMm: small ? 170 : 272, slots: small ? 1 : 2, colourway: { shroud: 'chassis', accent: 'plasticLight', backplate: 'metalDark' }, brand: pro ? 'INTEL ARC PRO' : 'INTEL ARC', model: sku, name: `Intel Arc ${pro ? 'Pro ' : ''}${sku}`, font: 'intel' };
  }

  return { ...base, vendor: 'other', line: 'generic', shroud: 'dual-fan', fans: 2, lengthMm: 240, slots: 2, colourway: { shroud: 'chassis', accent: 'metalDark', backplate: 'metalDark' }, brand: g.vendor.split(/\s/)[0]?.toUpperCase() ?? '', model, name: `${g.vendor} ${model}`.trim(), font: 'mono' };
}

// ---- CPU ----

export type CpuCooler = '1u-passive' | 'tower-air' | 'aio-block' | 'bare-ihs' | 'sbc-soc';
export type CpuFamily = 'xeon' | 'core' | 'core-ultra' | 'intel' | 'epyc' | 'threadripper' | 'ryzen' | 'amd' | 'apple-m' | 'broadcom' | 'arm' | 'x86';

export type CpuProfile = {
  vendor: 'intel' | 'amd' | 'apple' | 'broadcom' | 'arm' | 'generic';
  family: CpuFamily;
  cooler: CpuCooler;
  /** Printed on the heat spreader (or the SoC package). */
  ihsBrand: string;
  ihsModel: string;
  font: FontRole;
};

/** Where the CPU sits decides the cooler as much as the CPU does. */
export type ChassisKind = 'server' | 'switch' | 'tower' | 'minipc' | 'nas' | 'sbc' | 'other';

export function classifyCpu(rawModel: string, chassis: ChassisKind): CpuProfile {
  const model = rawModel.replace(/\((r|tm)\)|[®™]/gi, '').replace(/\s+\d+-cores?\b/i, '').replace(/\s+(cpu|processor)\b.*$/i, '').replace(/\s+@.*$/, '').replace(/\s+/g, ' ').trim();
  const cooler = (hot: boolean): CpuCooler => (chassis === 'server' ? '1u-passive' : chassis === 'tower' ? (hot ? 'aio-block' : 'tower-air') : chassis === 'sbc' ? 'sbc-soc' : 'bare-ihs');
  let m: RegExpExecArray | null;
  if ((m = /\bxeon\s*(.*)$/i.exec(model))) return { vendor: 'intel', family: 'xeon', cooler: cooler(false), ihsBrand: 'INTEL XEON', ihsModel: m[1]!.trim(), font: 'intel' };
  if ((m = /\bcore\s*ultra\s*(\d)\s*(\w+)?/i.exec(model))) return { vendor: 'intel', family: 'core-ultra', cooler: cooler(/k\b/i.test(m[2] ?? '') && m[1] === '9'), ihsBrand: 'INTEL CORE ULTRA', ihsModel: `${m[1]} ${m[2] ?? ''}`.trim(), font: 'intel' };
  if ((m = /\bcore\s*(i[3579])[- ]?(\w+)/i.exec(model))) return { vendor: 'intel', family: 'core', cooler: cooler(m[1]!.toLowerCase() === 'i9' && /k/i.test(m[2]!)), ihsBrand: 'INTEL CORE', ihsModel: `${m[1]!.toLowerCase()}-${m[2]!.toUpperCase()}`, font: 'intel' };
  if (/\bintel\b|celeron|pentium|atom|\bn\d{2,3}\b/i.test(model)) return { vendor: 'intel', family: 'intel', cooler: cooler(false), ihsBrand: 'INTEL', ihsModel: model.replace(/^intel\s*/i, ''), font: 'intel' };
  if ((m = /\bepyc\s*(.*)$/i.exec(model))) return { vendor: 'amd', family: 'epyc', cooler: cooler(false), ihsBrand: 'AMD EPYC', ihsModel: m[1]!.trim(), font: 'amd' };
  if ((m = /\bthreadripper\s*(pro\s*)?(.*)$/i.exec(model))) return { vendor: 'amd', family: 'threadripper', cooler: cooler(true), ihsBrand: m[1] ? 'THREADRIPPER PRO' : 'THREADRIPPER', ihsModel: m[2]!.trim(), font: 'amd' };
  if ((m = /\bryzen\s*(embedded\s*)?(\d|\w+)?\s*(.*)$/i.exec(model))) {
    const tier = m[2] ?? '';
    const rest = m[3]!.trim();
    return { vendor: 'amd', family: 'ryzen', cooler: cooler(tier === '9' && /x/i.test(rest)), ihsBrand: m[1] ? 'RYZEN EMBEDDED' : `RYZEN ${tier}`.trim(), ihsModel: m[1] ? `${tier} ${rest}`.trim() : rest, font: 'amd' };
  }
  if (/\b(amd|athlon|opteron)\b/i.test(model)) return { vendor: 'amd', family: 'amd', cooler: cooler(false), ihsBrand: 'AMD', ihsModel: model.replace(/^amd\s*/i, ''), font: 'amd' };
  if ((m = /\bapple\s*(m\d+\s*(pro|max|ultra)?)/i.exec(model))) return { vendor: 'apple', family: 'apple-m', cooler: 'sbc-soc', ihsBrand: '', ihsModel: m[1]!.toUpperCase().replace(/\s+/g, ' '), font: 'mono' };
  if ((m = /\b(bcm\d{4})\b/i.exec(model)) || /broadcom/i.test(model)) return { vendor: 'broadcom', family: 'broadcom', cooler: chassis === 'sbc' ? 'sbc-soc' : cooler(false), ihsBrand: 'BROADCOM', ihsModel: m?.[1]?.toUpperCase() ?? '', font: 'mono' };
  if (/\b(arm|cortex|neoverse|graviton|ampere|altra|rockchip|allwinner|amlogic)\b/i.test(model) || chassis === 'sbc') return { vendor: 'arm', family: 'arm', cooler: chassis === 'sbc' ? 'sbc-soc' : cooler(false), ihsBrand: '', ihsModel: model, font: 'mono' };
  return { vendor: 'generic', family: 'x86', cooler: cooler(false), ihsBrand: '', ihsModel: model, font: 'mono' };
}

// ---- Memory ----

export type RamProfile = { style: 'heatspreader' | 'bare'; brand: string | null; spreader: Mat; font: FontRole };

const RAM_BRANDS: [RegExp, string, 'heatspreader' | 'bare'][] = [
  [/^f[345]-/i, 'G.SKILL', 'heatspreader'],
  [/^cm[a-z]\d/i, 'CORSAIR', 'heatspreader'],
  [/^(kf|hx)\d/i, 'KINGSTON FURY', 'heatspreader'],
  [/^(kvr|ksm|kcp|ktd|kth)/i, 'KINGSTON', 'bare'],
  [/^bl\d/i, 'CRUCIAL BALLISTIX', 'heatspreader'],
  [/^cp\d+g/i, 'CRUCIAL PRO', 'heatspreader'],
  [/^ct\d/i, 'CRUCIAL', 'bare'],
  [/^(tf|tdtc|tlz|ted)/i, 'TEAMGROUP', 'heatspreader'],
  [/^pv[e]?\d/i, 'PATRIOT VIPER', 'heatspreader'],
  [/^ax[45]u/i, 'XPG', 'heatspreader'],
  [/^m[34]\d{2}/i, 'SAMSUNG', 'bare'],
  [/^hm[a-z]/i, 'SK HYNIX', 'bare'],
  [/^mta/i, 'MICRON', 'bare'],
];

export function classifyRam(vendor: string | null | undefined, part: string | null | undefined, type: string | null | undefined): RamProfile {
  const p = (part ?? '').trim();
  const server = /rdimm|lrdimm|registered|ecc/i.test(type ?? '');
  const hit = RAM_BRANDS.find(([re]) => re.test(p));
  const byVendor = (vendor ?? '').replace(/\b(intl|inc|technology|corp(oration)?|co|ltd)\b\.?/gi, '').replace(/\s+/g, ' ').trim().toUpperCase();
  const brand = hit?.[1] ?? (byVendor && !/^(unknown|undefined|0x|\d)/i.test(byVendor) ? byVendor.replace(/^G SKILL$/, 'G.SKILL') : null);
  const style = server ? 'bare' : (hit?.[2] ?? 'bare');
  return { style, brand, spreader: style === 'heatspreader' ? 'metalDark' : 'pcb', font: 'mono' };
}

// ---- Drives ----

export type DriveForm = 'm2' | '25' | '35' | 'sd' | 'usb';
export type DriveBranding = { form: DriveForm; brand: string | null; label: string; sub: string; accent: Mat; font: FontRole };

export function driveBranding(d: Pick<StorageDrive, 'kind' | 'brand' | 'model' | 'size'>, capacity: (n: number) => string): DriveBranding {
  const form: DriveForm = d.kind === 'nvme' ? 'm2' : d.kind === 'sd' || d.kind === 'emmc' ? 'sd' : d.kind === 'hdd' ? '35' : d.kind === 'usb' ? 'usb' : '25';
  const brand = d.brand ? d.brand.toUpperCase() : null;
  const label = (d.model || brand || 'Drive').replace(/\s+/g, ' ').trim();
  // Drive labels are stickers: HDDs a paper label, SSDs and NVMe a printed film over the package.
  const accent: Mat = form === '35' ? 'label' : form === 'm2' ? 'package' : 'plasticLight';
  return { form, brand, label, sub: capacity(d.size), accent, font: 'mono' };
}

// ---- Chassis lettering ----

/** Rackmount servers and switches: hairline uppercase on the bezel; everything else mono. */
export const chassisFont = (kind: ChassisKind): FontRole => (kind === 'server' || kind === 'switch' ? 'hairline' : 'mono');

// ---- Per-host branding (what the assemblies and the parts list use) ----

/** What a host reported, narrowed to what branding reads (keeps this module free of app types). */
export type BrandInput = {
  cpu?: { model: string } | undefined;
  mem?: { type: string | null; vendor?: string | null; part?: string | null } | undefined;
  gpus?: GpuInput[] | undefined;
};

/**
 * `gpu`: undefined when the host did not report adapters (older agents: draw what the profile
 * has), null when it reported no discrete card (draw none), else the first discrete card.
 */
export type Branding = { chassis: ChassisKind; gpu?: GpuProfile | null; gpuCount: number; cpu?: CpuProfile; ram?: RamProfile };

export function brandingFor(chassis: ChassisKind, hw: BrandInput | undefined): Branding {
  const cards = hw?.gpus ? hw.gpus.map(classifyGpu).filter((g): g is GpuProfile => g !== null) : undefined;
  return {
    chassis,
    ...(cards ? { gpu: cards[0] ?? null } : {}),
    gpuCount: cards?.length ?? 0,
    ...(hw?.cpu?.model ? { cpu: classifyCpu(hw.cpu.model, chassis) } : {}),
    ...(hw?.mem ? { ram: classifyRam(hw.mem.vendor, hw.mem.part, hw.mem.type) } : {}),
  };
}

/** Stable key for caching an assembly built with this branding. */
export function brandingKey(b: Branding): string {
  const g = b.gpu === undefined ? '?' : b.gpu ? `${b.gpu.shroud}:${b.gpu.lengthMm}:${b.gpu.slots}:${b.gpu.brand}:${b.gpu.model}:${b.gpu.vram}` : '-';
  return [b.chassis, g, b.cpu ? `${b.cpu.cooler}:${b.cpu.ihsBrand}:${b.cpu.ihsModel}` : '?', b.ram ? `${b.ram.style}:${b.ram.brand}` : '?'].join('|');
}

const SHROUD_LABEL: Record<GpuShroud, string> = {
  blower: 'Blower, single radial fan',
  'dual-fan': 'Open air, two fans',
  'triple-fan': 'Open air, three fans',
  'founders-passthrough': 'Flow-through, two fans',
  'passive-workstation': 'Passive, cooled by chassis airflow',
};
const COOLER_LABEL: Record<CpuCooler, string> = {
  '1u-passive': 'Passive heatsink, chassis fans',
  'tower-air': 'Air tower cooler',
  'aio-block': 'All-in-one liquid cooler',
  'bare-ihs': 'Low-profile heatsink',
  'sbc-soc': 'System on a chip',
};

type PartLike = { id: string; kind: string; label: string; count?: number; specs: [string, string][] };

/**
 * The profile's parts with what the host reported: the graphics card named and described, or
 * removed when the host reported no discrete card; cooler and memory style added.
 */
export function brandedParts<P extends PartLike>(parts: P[], b: Branding): P[] {
  const out: P[] = [];
  for (const p of parts) {
    if (p.kind === 'gpu') {
      if (b.gpu === null) continue;
      if (b.gpu) {
        const g = b.gpu;
        out.push({ ...p, label: g.name, specs: [['Memory', g.vram ?? 'Not reported'], ['Cooler', SHROUD_LABEL[g.shroud]], ['Size', `${g.lengthMm} mm, ${g.slots}-slot`], ...(b.gpuCount > 1 ? [['Cards', String(b.gpuCount)] as [string, string]] : []), ...p.specs.filter(([k]) => k === 'Slot')] });
        continue;
      }
    }
    if (p.kind === 'cpu' && b.cpu) {
      out.push({ ...p, specs: [...p.specs.filter(([k]) => k !== 'Cooler'), ['Cooler', COOLER_LABEL[b.cpu.cooler]]] });
      continue;
    }
    if (p.kind === 'ram' && b.ram?.brand) {
      out.push({ ...p, specs: [...p.specs, ['Modules', `${b.ram.brand}${b.ram.style === 'heatspreader' ? ', with heat spreaders' : ''}`]] });
      continue;
    }
    out.push(p);
  }
  return out;
}
