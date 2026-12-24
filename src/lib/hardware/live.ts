import type { HostView } from '../types';
import { bytesStr, pct, rate } from '../format';
import type { HardwareProfile, PartDef } from './registry';

/**
 * Live telemetry per Inspector part. Pure: the host's latest report in, display rows out.
 * Rows only appear when the host reported the value; key readings that were not reported say so.
 */

export type LiveRow = [string, string];

export const SENSOR_UNAVAILABLE = 'Unavailable on this host';

export function linkSpeed(mbps: number | null | undefined) {
  if (!mbps) return null;
  return mbps >= 1000 ? `${Number((mbps / 1000).toFixed(1))} Gbit/s` : `${mbps} Mbit/s`;
}

const rateStr = (n: number) => rate(n).join(' ');

export function liveRows(part: PartDef, host: HostView): LiveRow[] {
  const t = host.telemetry;
  if (!t) return [];
  const hw = t.hw ?? {};
  const rows: LiveRow[] = [];
  switch (part.kind) {
    case 'cpu': {
      if (hw.cpu?.model) rows.push(['Model', hw.cpu.model]);
      if (hw.cpu?.cores) rows.push(['Cores', `${hw.cpu.sockets && hw.cpu.sockets > 1 ? `${hw.cpu.sockets} sockets, ` : ''}${hw.cpu.cores} cores, ${hw.cpu.threads} threads`]);
      if (hw.cpu?.ghz) rows.push(['Clock', `${hw.cpu.ghz.toFixed(2)} GHz${hw.cpu.maxGhz ? ` of ${hw.cpu.maxGhz} GHz` : ''}`]);
      rows.push(['Load', `${pct(t.cpu)} %`]);
      if (t.load !== null) rows.push(['Load average', t.load.toFixed(2)]);
      rows.push(['Temperature', t.temp !== null ? `${t.temp.toFixed(0)} °C` : SENSOR_UNAVAILABLE]);
      break;
    }
    case 'ram': {
      if (!t.memTotal) break;
      const used = t.memUsed;
      rows.push(['Installed', `${bytesStr(t.memTotal)}${hw.mem?.type ? ` ${hw.mem.type}` : ''}`]);
      rows.push(['Used', `${bytesStr(used)} (${pct((used / t.memTotal) * 100, 0)} %)`]);
      rows.push(['Free', bytesStr(Math.max(0, t.memTotal - used))]);
      if (hw.mem?.mhz) rows.push(['Speed', `${hw.mem.mhz} MT/s`]);
      if (hw.mem?.modules) rows.push(['Modules', String(hw.mem.modules)]);
      break;
    }
    case 'nic': {
      if (part.id === 'wifi' || part.id === 'sfp') break;
      const speed = linkSpeed(hw.nic?.mbps);
      rows.push(['Link', t.linkUp ? `Up${speed ? `, ${speed}` : ''}` : 'Down']);
      if (hw.nic?.iface) rows.push(['Interface', hw.nic.iface]);
      if (host.ip) rows.push(['Address', host.ip]);
      rows.push(['Receive', rateStr(t.rx)], ['Send', rateStr(t.tx)]);
      break;
    }
    case 'power': {
      if (hw.watts != null) rows.push(['Draw', `${hw.watts.toFixed(1)} W`]);
      if (hw.volts != null) rows.push(['Voltage', `${hw.volts.toFixed(2)} V`]);
      if (hw.watts == null && hw.volts == null) rows.push(['Power sensor', SENSOR_UNAVAILABLE]);
      break;
    }
    case 'cooling': {
      if (hw.fans?.length) for (const f of hw.fans) rows.push([f.label, `${f.rpm} rpm`]);
      else rows.push(['Fan speed', SENSOR_UNAVAILABLE]);
      break;
    }
    case 'storage': {
      for (const d of t.disks) rows.push([d.mount, `${bytesStr(d.used)} of ${bytesStr(d.size)} (${pct(d.size ? (d.used / d.size) * 100 : null, 0)} %)`]);
      break;
    }
  }
  return rows;
}

/** Thermal tint (0..1 towards --scene-heat) for CPU parts, from the host's heat. */
export function partTints(profile: HardwareProfile, host: HostView): Record<string, number> {
  const out: Record<string, number> = {};
  if (!host.heat) return out;
  for (const p of profile.parts) if (p.kind === 'cpu') out[p.id] = Math.min(1, host.heat) * 0.6;
  return out;
}

export type LedState = 'on' | 'off' | 'warn' | 'down';

/** LED colour per (part, role, index among that part's LEDs). */
export function ledStates(host: HostView, linkedPorts: number) {
  const t = host.telemetry;
  const down = host.status === 'down';
  const traffic = !!t && t.rx + t.tx > 1024;
  return (part: string, role: string, i: number): LedState => {
    if (down) return role === 'power' || role === 'status' ? 'down' : 'off';
    if (role === 'power') return 'on';
    if (role === 'status') return host.status === 'degraded' ? 'warn' : 'on';
    if (!t?.linkUp) return 'off';
    if (role === 'link') return part === 'ports' ? (i < linkedPorts ? 'on' : 'off') : 'on';
    if (role === 'activity' && part.startsWith('drive:')) {
      const d = t.storage?.drives.find((x) => `drive:${x.name}` === part);
      return d?.smart === 'failing' ? 'warn' : traffic ? 'on' : 'off';
    }
    if (role === 'activity') return traffic ? (part === 'bays' && host.status === 'degraded' && i === 0 ? 'warn' : 'on') : 'off';
    return 'off';
  };
}
