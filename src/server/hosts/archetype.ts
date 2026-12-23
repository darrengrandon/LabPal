import 'server-only';
import type { Archetype } from '@/lib/types';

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

  if (/raspberry pi|rock ?pi|rock ?\d|orange ?pi|odroid|jetson|pine64|rockpro|radxa|banana ?pi|libre computer|le potato/.test(s)) return 'sbc';
  if (/synology|qnap|truenas|asustor|terramaster|ugreen nas|\bnas\b|ds\d{3,4}\+?|unraid/.test(s)) return 'nas';
  if (/switch|unifi|usw-|edgeswitch|mikrotik crs|netgear gs/.test(s)) return 'switch';

  const rackModel = /poweredge r(\d)\d{2}|proliant dl(\d)\d{2}|supermicro|thinksystem sr(\d)\d{2}|ucs c(\d)\d{2}/.exec(s);
  if (rackModel || chassis.includes('rack')) {
    const series = Number(rackModel?.slice(1).find(Boolean) ?? 0);
    // Dell R6xx / HPE DL3[6]x = 1U, R7xx / DL38x = 2U, R9xx = 4U
    if (/dl38\d|poweredge r7|sr6\d{2}/.test(s)) return 'rack2u';
    if (/poweredge r9|sr8\d{2}|sr9\d{2}/.test(s)) return 'rack4u';
    if (series >= 7) return 'rack2u';
    return 'rack1u';
  }

  if (/optiplex.*(micro|tiny|mff)|thinkcentre.*(tiny|m\d{2,3}q)|elitedesk.*(mini|dm)|prodesk.*(mini|dm)|\bnuc|mini ?pc|beelink|minisforum|gmktec|mac ?mini|asus pn\d|zotac zbox|chuwi|trigkey|acemagic/.test(s))
    return 'minipc';
  if (/mini pc|low profile|sealed-case|stick|lunch box|space-saving/.test(chassis)) return 'minipc';
  if (/tower|desktop|main server/.test(chassis)) return 'tower';
  if (/notebook|laptop|portable|convertible/.test(chassis)) return 'minipc';
  if (info.arch && /arm|aarch64/.test(info.arch) && !info.manufacturer) return 'sbc';
  return 'tower';
}

/** Stable host id from a hostname: lowercase, [a-z0-9-]. */
export function hostIdFrom(hostname: string): string {
  const id = hostname.toLowerCase().replace(/[^a-z0-9-]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 63);
  return id || 'host';
}
