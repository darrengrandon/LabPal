import 'server-only';
export type SchedMonitor = { id: number; intervalSec: number; enabled: boolean };

export type SchedulerOptions = {
  load: () => SchedMonitor[];
  run: (id: number) => Promise<unknown>;
  tickMs?: number;
  maxConcurrent?: number;
  now?: () => number;
  onError?: (id: number, e: unknown) => void;
};

/**
 * Lightweight in-process scheduler.
 * - One timer; every tick reloads the monitor list (edits apply within one tick).
 * - A monitor never overlaps itself; next run = start of last run + interval.
 * - Global concurrency cap so a burst of slow checks cannot pile up.
 */
export class Scheduler {
  private timer: ReturnType<typeof setInterval> | null = null;
  private nextAt = new Map<number, number>();
  private running = new Set<number>();
  private lastTick: number | null = null;
  private opts: Required<Omit<SchedulerOptions, 'onError'>> & Pick<SchedulerOptions, 'onError'>;

  constructor(opts: SchedulerOptions) {
    this.opts = { tickMs: 1000, maxConcurrent: 8, now: Date.now, ...opts };
  }

  start() {
    if (this.timer) return;
    this.timer = setInterval(() => this.tick(), this.opts.tickMs);
    this.tick();
  }

  stop() {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
  }

  get isRunning() {
    return this.timer !== null;
  }

  inFlight() {
    return this.running.size;
  }

  /** When the last tick ran (null before the first): the Self-Check's liveness signal. */
  get lastTickAt() {
    return this.lastTick;
  }

  get tickMs() {
    return this.opts.tickMs;
  }

  /** Schedule a monitor to run on the next tick. */
  runSoon(id: number) {
    this.nextAt.set(id, 0);
  }

  tick() {
    const now = this.opts.now();
    this.lastTick = now;
    const list = this.opts.load();
    const live = new Set<number>();
    for (const m of list) {
      if (!m.enabled) continue;
      live.add(m.id);
      if (!this.nextAt.has(m.id)) this.nextAt.set(m.id, now); // new monitor: run now
    }
    for (const id of [...this.nextAt.keys()]) if (!live.has(id)) this.nextAt.delete(id);

    const due = list
      .filter((m) => live.has(m.id) && !this.running.has(m.id) && (this.nextAt.get(m.id) ?? 0) <= now)
      .sort((a, b) => (this.nextAt.get(a.id) ?? 0) - (this.nextAt.get(b.id) ?? 0));

    for (const m of due) {
      if (this.running.size >= this.opts.maxConcurrent) break;
      this.running.add(m.id);
      this.nextAt.set(m.id, now + m.intervalSec * 1000);
      this.opts
        .run(m.id)
        .catch((e) => this.opts.onError?.(m.id, e))
        .finally(() => this.running.delete(m.id));
    }
  }
}
