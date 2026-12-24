import 'server-only';
import type { Archetype } from '@/lib/types';
import { supermicroUnits } from '@/lib/hardware/catalog/servers';

export type HardwareInfo = {
  manufacturer?: string;
  model?: string;
  chassisType?: string;
  arch?: string;
  hostname?: string;
};

/** Picks a 3D archetype from DMI / device-tree strings. Pure. */
export function detectArchetype(info: HardwareInfo): Archetype {
  const s = `${info.manufacturer ?? ''} ${info.model ?? ''}`.toLowerCase();
  const chassis = (info.chassisType ?? '').toLowerCase();

  if (/raspberry pi|rock ?pi|rock ?\d|orange ?pi|odroid|hardkernel|jetson|pine64|rockpro|radxa|banana ?pi|libre computer|le potato/.test(s)) return 'sbc';
  if (/synology|qnap|truenas|asustor|terramaster|ugreen nas|\bnas\b|ds\d{3,4}\+?|unraid|\bts-\d{3}|fractal.*node|node (304|804)/.test(s)) return 'nas';
  if (/switch|unifi|usw-|\budm\b|dream machine|edgeswitch|mikrotik|\bcrs\d{3}|tl-s[gx]\d{4}|omada|netgear (gs|ms|xs)\d/.test(s)) return 'switch';

  const smc = /supermicro|super ?server|\b(sys|cse)-\d/.test(s) ? supermicroUnits(s) : null;
  if (smc) return smc === 4 ? 'rack4u' : smc === 2 ? 'rack2u' : 'rack1u';

  const rackModel = /poweredge r(\d)\d{2}|proliant dl(\d)\d{2}|supermicro|thinksystem sr(\d)\d{2}|ucs c(\d)\d{2}/.exec(s);
  if (rackModel || chassis.includes('rack')) {
    const series = Number(rackModel?.slice(1).find(Boolean) ?? 0);
    // Dell R6xx / HPE DL3[6]x = 1U, R7xx / DL38x = 2U, R9xx = 4U
    if (/dl38\d|poweredge r7|sr6\d{2}/.test(s)) return 'rack2u';
    if (/poweredge r9|sr8\d{2}|sr9\d{2}/.test(s)) return 'rack4u';
    if (series >= 7) return 'rack2u';
    return 'rack1u';
  }

  if (/optiplex.*\b(tower|mt|mini[- ]?tower)\b/.test(s)) return 'tower';
  if (/\boptiplex\b|thinkcentre.*(tiny|m\d{2,3}q)|elitedesk.*(mini|dm)|prodesk.*(mini|dm)|\bnuc|mini ?pc|beelink|\bazw\b|minisforum|\bum\d{3}\b|\bms-01\b|gmktec|mac ?mini|macmini\d|\bmac1(4,3|4,12|6,10|6,11)\b|asus pn\d|zotac zbox|chuwi|trigkey|acemagic/.test(s))
    return 'minipc';
  if (/mini pc|low profile|sealed-case|stick|lunch box|space-saving|embedded/.test(chassis)) return 'minipc';
  if (/tower|desktop|main server/.test(chassis)) return 'tower';
  if (/notebook|laptop|portable|convertible/.test(chassis)) return 'minipc';
  if (info.arch && /arm|aarch64/.test(info.arch) && !info.manufacturer) return 'sbc';
  return 'tower';
}

const JUNK = /to be filled|o\.e\.m\.|default string|system (manufacturer|product name|version)|chassis manufacture|docker container|type1productconfigid|^(not specified|not applicable|unknown|none|n\/a|oem|tbd|empty|invalid|all series|0+|f{6,}|1\.0|x\.x)$/i;

/** Strips NUL/control characters, collapses whitespace, and returns `''` for OEM placeholder strings. Pure. */
export function cleanDmi(value: string | undefined): string {
  const s = (value ?? '').replace(/[\x00-\x1f\x7f]+/g, ' ').replace(/\s+/g, ' ').trim();
  return s && !JUNK.test(s) ? s : '';
}

/**
 * The model string a host reports: manufacturer, product name and, when it is a name rather than
 * a revision, the product version. Lenovo puts the friendly name there ("10T7S0LM00" /
 * "ThinkCentre M720q"); Pi revision codes and "1.0" style versions are left out. Pure.
 */
export function systemModel(sys: { manufacturer?: string; model?: string; version?: string; boardName?: string }): string {
  const mfr = cleanDmi(sys.manufacturer);
  const prod = cleanDmi(sys.model) || cleanDmi(sys.boardName);
  const parts = [mfr, prod].filter(Boolean);
  const version = cleanDmi(sys.version);
  if (version && /[a-z]{3,}/i.test(version) && !parts.some((p) => p.toLowerCase().includes(version.toLowerCase()))) parts.push(version);
  return parts.join(' ').replace(/\s+/g, ' ').trim();
}

/** Stable host id from a hostname: lowercase, [a-z0-9-]. */
export function hostIdFrom(hostname: string): string {
  const id = hostname.toLowerCase().replace(/[^a-z0-9-]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 63);
  return id || 'host';
}
