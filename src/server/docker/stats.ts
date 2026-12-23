import 'server-only';
/** Subset of the Docker stats payload we use. */
export type RawStats = {
  cpu_stats?: { cpu_usage?: { total_usage?: number; percpu_usage?: number[] }; system_cpu_usage?: number; online_cpus?: number };
  precpu_stats?: { cpu_usage?: { total_usage?: number }; system_cpu_usage?: number };
  memory_stats?: { usage?: number; limit?: number; stats?: { inactive_file?: number; total_inactive_file?: number; cache?: number } };
};

/** CPU % the same way `docker stats` computes it. */
export function cpuPercent(s: RawStats): number | null {
  const cur = s.cpu_stats;
  const pre = s.precpu_stats;
  if (!cur?.cpu_usage?.total_usage || !cur.system_cpu_usage || !pre?.system_cpu_usage) return null;
  const cpuDelta = cur.cpu_usage.total_usage - (pre.cpu_usage?.total_usage ?? 0);
  const sysDelta = cur.system_cpu_usage - pre.system_cpu_usage;
  const cpus = cur.online_cpus || cur.cpu_usage.percpu_usage?.length || 1;
  if (sysDelta <= 0 || cpuDelta < 0) return 0;
  return (cpuDelta / sysDelta) * cpus * 100;
}

/** Memory used minus page cache (matches `docker stats`). */
export function memUsage(s: RawStats): { used: number; limit: number } | null {
  const m = s.memory_stats;
  if (!m?.usage) return null;
  const cache = m.stats?.inactive_file ?? m.stats?.total_inactive_file ?? m.stats?.cache ?? 0;
  return { used: Math.max(0, m.usage - cache), limit: m.limit ?? 0 };
}
