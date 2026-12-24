import 'server-only';
import fs from 'node:fs';
import type { DB } from './db';
import { getSetting, setSetting } from './db/settings';
import { env } from './env';
import { getDocker } from './docker';
import { getScheduler } from './runtime';
import { lastPrune } from './retention';
import { execRunner, type Runner } from './hosts/smart';
import { assertAllowedHost } from './net/egress';
import { shared } from './global';
import { bounded } from '@/lib/timeout';
import { compareVersions } from '@/lib/version';
import { REPO, REPO_URL } from '@/lib/project';
import pkg from '../../package.json';

export type CheckLevel = 'ok' | 'warn' | 'error' | 'info';
export type SelfCheckItem = { id: string; label: string; level: CheckLevel; summary: string; detail?: string };
export type SelfCheck = { at: number; version: string; items: SelfCheckItem[] };

export const VERSION: string = pkg.version;

type Deps = { now?: () => number; run?: Runner; statfs?: (p: string) => { bavail: number; bsize: number } | null };

const defaultStatfs = (p: string) => {
  try {
    const s = fs.statfsSync(p);
    return { bavail: Number(s.bavail), bsize: Number(s.bsize) };
  } catch {
    return null;
  }
};

const gb = (n: number) => `${(n / 1e9).toFixed(n < 10e9 ? 1 : 0)} GB`;

/** Database: a real write (the self-check time), the data directory writable, space left. */
function database(db: DB, now: number, statfs: NonNullable<Deps['statfs']>): SelfCheckItem {
  const dir = env().dataDir;
  try {
    setSetting(db, 'selfCheckAt', now);
    if (getSetting(db, 'selfCheckAt') !== now) throw new Error('the value read back differs');
    fs.accessSync(dir, fs.constants.W_OK);
  } catch (e) {
    return { id: 'database', label: 'Database', level: 'error', summary: 'Cannot write to the database', detail: `${(e as Error).message}. Check that the data directory (${dir}) is writable by the LabPal user and not mounted read-only.` };
  }
  const mode = String(db.$client.pragma('journal_mode', { simple: true }));
  const s = statfs(dir);
  const free = s ? s.bavail * s.bsize : null;
  const low = free !== null && free < 1e9;
  return {
    id: 'database',
    label: 'Database',
    level: low ? 'warn' : 'ok',
    summary: low ? `Writable, but only ${gb(free!)} free` : 'Writable',
    detail: `SQLite, ${mode.toUpperCase()} journal, in ${dir}${free !== null ? `; ${gb(free)} free` : ''}.`,
  };
}

/** smartmontools: needed for drive health; optional. */
async function smart(run: Runner): Promise<SelfCheckItem> {
  if (env().demo) return { id: 'smart', label: 'Drive health (smartmontools)', level: 'info', summary: 'Demo mode: drive health is simulated' };
  const r = await bounded(run('smartctl', ['--version']), 5000, { code: 2, stdout: '', missing: false });
  if (r.missing) return { id: 'smart', label: 'Drive health (smartmontools)', level: 'warn', summary: 'smartctl is not installed', detail: 'Drive health and temperatures are unavailable on this host. Install smartmontools (Linux: apt install smartmontools; Windows: winget install smartmontools).' };
  const line = r.stdout.split('\n').find((l) => /^smartctl \d/.test(l));
  if (!line) return { id: 'smart', label: 'Drive health (smartmontools)', level: 'warn', summary: 'smartctl did not run', detail: 'It is installed but did not report a version within 5 seconds.' };
  return { id: 'smart', label: 'Drive health (smartmontools)', level: 'ok', summary: line.split(/\s+/).slice(0, 2).join(' '), detail: 'Reading drives needs root or the disk group; drives it cannot read show "permission" in Storage.' };
}

/** Docker: reachable through the socket or a socket proxy; actions are a separate opt-in. */
async function docker(db: DB): Promise<SelfCheckItem> {
  const e = env();
  const where = 'socketPath' in e.dockerTarget ? e.dockerTarget.socketPath : `tcp://${e.dockerTarget.host}:${e.dockerTarget.port}`;
  const actions = getSetting(db, 'dockerActions') ? 'container actions on' : 'container actions off';
  if (e.demo) return { id: 'docker', label: 'Docker', level: 'info', summary: 'Demo mode: containers are simulated', detail: actions };
  const ok = await getDocker().available();
  return ok
    ? { id: 'docker', label: 'Docker', level: 'ok', summary: `Reachable at ${where}`, detail: `${actions[0]!.toUpperCase()}${actions.slice(1)}.` }
    : { id: 'docker', label: 'Docker', level: 'warn', summary: `Not reachable at ${where}`, detail: 'Container views and Docker monitors are off. Mount the socket read-only, or point DOCKER_HOST at a socket proxy (deploy/socket-proxy.yml).' };
}

/** Scheduler: its last tick shows checks are running. */
function scheduler(now: number): SelfCheckItem {
  const s = getScheduler();
  if (!s || !s.isRunning) return { id: 'scheduler', label: 'Monitor scheduler', level: 'error', summary: 'Not running', detail: 'Checks and alerts are not running. Restart LabPal; if it persists, see the server log.' };
  const at = s.lastTickAt;
  const age = at === null ? null : now - at;
  const stale = age === null || age > Math.max(30_000, s.tickMs * 30);
  return {
    id: 'scheduler',
    label: 'Monitor scheduler',
    level: stale ? 'error' : 'ok',
    summary: at === null ? 'Has not ticked yet' : stale ? `Last tick ${Math.round(age! / 1000)} s ago` : 'Running',
    detail: `${s.inFlight()} check${s.inFlight() === 1 ? '' : 's'} in flight.`,
  };
}

function retention(db: DB, now: number): SelfCheckItem {
  const days = getSetting(db, 'retentionDays');
  const last = lastPrune();
  if (!last) return { id: 'retention', label: 'History retention', level: 'info', summary: `${days} days; first cleanup runs a minute after start` };
  const ago = Math.round((now - last.at) / 60_000);
  const stale = now - last.at > 3 * 3600_000;
  return {
    id: 'retention',
    label: 'History retention',
    level: stale ? 'warn' : 'ok',
    summary: `${last.days} days; last cleanup ${ago < 1 ? 'just now' : `${ago} min ago`}`,
    detail: `Removed ${last.heartbeats} check results, ${last.events} events, ${last.incidents} incidents and ${last.notifications} notification records.`,
  };
}

/** Everything but the release check. Never throws; each check reports its own failure. */
export async function runSelfCheck(db: DB, deps: Deps = {}): Promise<SelfCheck> {
  const now = (deps.now ?? Date.now)();
  const guard = async (id: string, label: string, f: () => Promise<SelfCheckItem> | SelfCheckItem): Promise<SelfCheckItem> => {
    try {
      return await f();
    } catch (e) {
      return { id, label, level: 'error', summary: 'Check failed', detail: (e as Error).message };
    }
  };
  const items = await Promise.all([
    guard('database', 'Database', () => database(db, now, deps.statfs ?? defaultStatfs)),
    guard('scheduler', 'Monitor scheduler', () => scheduler(now)),
    guard('smart', 'Drive health (smartmontools)', () => smart(deps.run ?? execRunner)),
    guard('docker', 'Docker', () => docker(db)),
    guard('retention', 'History retention', () => retention(db, now)),
  ]);
  return { at: now, version: VERSION, items };
}

// ---- Release check (opt-in) ----

export type UpdateStatus =
  | { state: 'off' }
  | { state: 'demo'; current: string }
  | { state: 'current'; current: string; latest: string; checkedAt: number }
  | { state: 'available'; current: string; latest: string; url: string; checkedAt: number }
  | { state: 'failed'; current: string; error: string; checkedAt: number };

const cache = shared('updateCheck', (): { at: number; status: UpdateStatus | null } => ({ at: 0, status: null }));
const CACHE_MS = 6 * 3600_000;
const RELEASES = `https://api.github.com/repos/${REPO}/releases/latest`;

/**
 * Latest GitHub release vs this version. Only when the admin turned it on; demo mode never asks.
 * One request per 6 hours at most, 5 s timeout, no cookies or identifiers beyond the user agent
 * GitHub requires; a failure is a status, never an exception.
 */
export async function checkForUpdate(db: DB, deps: { fetchImpl?: typeof fetch; now?: () => number; force?: boolean; guard?: (host: string) => Promise<void> } = {}): Promise<UpdateStatus> {
  if (!getSetting(db, 'updateCheck')) return { state: 'off' };
  if (env().demo) return { state: 'demo', current: VERSION };
  const now = (deps.now ?? Date.now)();
  if (!deps.force && cache.status && now - cache.at < CACHE_MS) return cache.status;
  let status: UpdateStatus;
  try {
    await (deps.guard ?? ((h: string) => assertAllowedHost(h, false)))('api.github.com');
    const res = await (deps.fetchImpl ?? fetch)(RELEASES, { headers: { accept: 'application/vnd.github+json', 'user-agent': 'LabPal' }, redirect: 'error', signal: AbortSignal.timeout(5000) });
    if (!res.ok) throw new Error(res.status === 404 ? 'no published release yet' : `GitHub answered HTTP ${res.status}`);
    const body = (await res.json()) as { tag_name?: unknown; html_url?: unknown };
    const latest = typeof body.tag_name === 'string' ? body.tag_name.replace(/^v/, '') : '';
    const cmp = compareVersions(latest, VERSION);
    if (cmp === null) throw new Error('the latest release has no version tag');
    const url = typeof body.html_url === 'string' && body.html_url.startsWith(`${REPO_URL}/`) ? body.html_url : `${REPO_URL}/releases`;
    status = cmp > 0 ? { state: 'available', current: VERSION, latest, url, checkedAt: now } : { state: 'current', current: VERSION, latest, checkedAt: now };
  } catch (e) {
    status = { state: 'failed', current: VERSION, error: (e as Error).message || 'request failed', checkedAt: now };
  }
  cache.at = now;
  cache.status = status;
  return status;
}

/** Only for tests. */
export const resetUpdateCache = () => {
  cache.at = 0;
  cache.status = null;
};
