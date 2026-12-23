export function bytes(n: number | null | undefined, digits = 1): [string, string] {
  if (n === null || n === undefined || !Number.isFinite(n)) return ['—', ''];
  const units = ['B', 'KB', 'MB', 'GB', 'TB', 'PB'];
  let i = 0;
  let v = n;
  while (v >= 1024 && i < units.length - 1) {
    v /= 1024;
    i++;
  }
  return [v.toFixed(i === 0 ? 0 : v >= 100 ? 0 : digits), units[i]!];
}

export const bytesStr = (n: number | null | undefined) => bytes(n).join(' ').trim();

export function rate(n: number | null | undefined): [string, string] {
  if (n === null || n === undefined) return ['—', ''];
  const [v, u] = bytes(n * 8, 1);
  return [v, `${u.replace('B', 'b')}/s`];
}

export function pct(n: number | null | undefined, digits = 1): string {
  if (n === null || n === undefined || !Number.isFinite(n)) return '—';
  if (n >= 100) return '100';
  return n.toFixed(digits);
}

export function ms(n: number | null | undefined): string {
  if (n === null || n === undefined) return '—';
  return n < 10 ? n.toFixed(1) : String(Math.round(n));
}

export function duration(sec: number): string {
  if (!Number.isFinite(sec) || sec < 0) return '—';
  const d = Math.floor(sec / 86400);
  const h = Math.floor((sec % 86400) / 3600);
  const m = Math.floor((sec % 3600) / 60);
  if (d) return `${d}d ${h}h`;
  if (h) return `${h}h ${m}m`;
  if (m) return `${m}m`;
  return `${Math.floor(sec)}s`;
}

export function ago(ts: number | null | undefined, now = Date.now()): string {
  if (!ts) return 'never';
  const s = Math.round((now - ts) / 1000);
  if (s < 0) return `in ${duration(-s)}`;
  if (s < 5) return 'just now';
  return `${duration(s)} ago`;
}

const pad = (n: number) => String(n).padStart(2, '0');
export function dateTime(ts: number): string {
  const d = new Date(ts);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}
/** Same layout as dateTime, in UTC. Used before hydration, where the viewer's zone is unknown. */
export function dateTimeUTC(ts: number): string {
  const d = new Date(ts);
  return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())} ${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())}`;
}
/** UTC calendar date (YYYY-MM-DD), e.g. for UTC day buckets. */
export function dateUTC(ts: number): string {
  return dateTimeUTC(ts).slice(0, 10);
}
export function time(ts: number): string {
  const d = new Date(ts);
  return `${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
}

/** datetime-local input value */
export function toLocalInput(ts: number): string {
  const d = new Date(ts);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

export function meterLevel(p: number): 'ok' | 'high' | 'crit' {
  return p >= 90 ? 'crit' : p >= 75 ? 'high' : 'ok';
}
