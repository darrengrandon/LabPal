/**
 * When alerts go out: quiet hours and re-notification. Pure (time and settings are arguments),
 * shared by the runner and the settings UI.
 */

/** "HH:MM", 24-hour. */
export const HHMM = /^([01][0-9]|2[0-3]):[0-5][0-9]$/;

export type QuietHours = { enabled: boolean; start: string; end: string; timeZone: string };
export const QUIET_DEFAULT: QuietHours = { enabled: false, start: '22:00', end: '07:00', timeZone: 'UTC' };

/** A monitor's own rule: inherit the global quiet hours, never be quiet, or its own window. */
export type MonitorQuiet = { mode: 'inherit' } | { mode: 'off' } | { mode: 'custom'; start: string; end: string };

const minutes = (hhmm: string) => Number(hhmm.slice(0, 2)) * 60 + Number(hhmm.slice(3, 5));

/** Valid IANA time zone for `Intl` (and so for the server's clock maths). */
export function isTimeZone(tz: string): boolean {
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: tz });
    return tz.length > 0;
  } catch {
    return false;
  }
}

/** Minutes since local midnight in `timeZone`. */
export function localMinutes(now: number, timeZone: string): number {
  const parts = new Intl.DateTimeFormat('en-GB', { timeZone, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).formatToParts(now);
  const get = (t: string) => Number(parts.find((p) => p.type === t)?.value ?? 0);
  return get('hour') * 60 + get('minute');
}

/** Whether `now` falls in [start, end) local time; the window may wrap past midnight. start = end is empty. */
export function inWindow(now: number, start: string, end: string, timeZone: string): boolean {
  const s = minutes(start);
  const e = minutes(end);
  if (s === e) return false;
  const m = localMinutes(now, timeZone);
  return s < e ? m >= s && m < e : m >= s || m < e;
}

/** The quiet window that applies to a monitor right now. */
export function isQuiet(now: number, global: QuietHours, own: MonitorQuiet): boolean {
  if (own.mode === 'off') return false;
  if (own.mode === 'custom') return inWindow(now, own.start, own.end, global.timeZone);
  return global.enabled && inWindow(now, global.start, global.end, global.timeZone);
}

export type AlertKindOut = 'down' | 'up' | 'reminder';

export type AlertState = {
  /** The monitor's status after this check. */
  status: 'pending' | 'up' | 'down' | 'maintenance';
  /** What this check changed, if anything. */
  transition: 'down' | 'up' | null;
  /** The last state an alert went out for (not suppressed), or null if none yet. */
  alerted: 'down' | 'up' | null;
  /** When that alert (or the last reminder) went out. */
  lastAlertAt: number | null;
  /** Minutes between reminders while down; 0 = no reminders. */
  renotifyMin: number;
  quiet: boolean;
  now: number;
};

/**
 * What to do after a check:
 * - `send`: deliver this kind now.
 * - `suppress`: record it as held for quiet hours (nothing sent).
 *
 * Outside quiet hours, a state that was held back goes out late ("down" if the monitor is still
 * down; "up" if it recovered after a "down" went out), so quiet hours delay alerts, never lose
 * them. A recovery from a down that nobody was told about is not announced. Reminders repeat
 * while down at the monitor's interval, counted from the last alert, and are never sent in quiet
 * hours (nor recorded: they would only repeat).
 */
export function alertDecision(s: AlertState): { send: AlertKindOut | null; suppress: AlertKindOut | null } {
  const none = { send: null, suppress: null };
  if (s.quiet) {
    if (s.transition === 'down') return { send: null, suppress: 'down' };
    if (s.transition === 'up' && s.alerted === 'down') return { send: null, suppress: 'up' };
    return none;
  }
  if (s.status === 'down') {
    if (s.alerted !== 'down') return { send: 'down', suppress: null };
    if (s.renotifyMin > 0 && s.lastAlertAt !== null && s.now - s.lastAlertAt >= s.renotifyMin * 60_000) return { send: 'reminder', suppress: null };
    return none;
  }
  if (s.status === 'up' && s.alerted === 'down') return { send: 'up', suppress: null };
  return none;
}

/** The re-notification choices offered in the monitor form (minutes; 0 = off). */
export const RENOTIFY_CHOICES = [0, 15, 30, 60, 120, 360, 720, 1440] as const;
