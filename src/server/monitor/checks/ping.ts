import 'server-only';
import { execFile } from 'node:child_process';
import { hostSchema, type PingConfig } from '@/lib/schemas';
import type { CheckResult } from './types';

/** Parses "time=12.3 ms" from iputils/busybox ping output. */
export function parsePingTime(out: string): number | null {
  const m = /time[=<]\s*([\d.]+)\s*ms/i.exec(out);
  return m ? Number(m[1]) : null;
}

/** ICMP via the system ping binary: execFile, no shell; host re-validated. */
export function checkPing(cfg: PingConfig, timeoutMs: number): Promise<CheckResult> {
  const host = hostSchema.parse(cfg.host);
  const secs = String(Math.max(1, Math.ceil(timeoutMs / 1000)));
  return new Promise((resolve) => {
    execFile('ping', ['-n', '-c', '1', '-W', secs, '--', host], { timeout: timeoutMs + 1000 }, (err, stdout, stderr) => {
      const t = parsePingTime(stdout);
      if (!err && t !== null) return resolve({ ok: true, latencyMs: Math.round(t * 10) / 10, message: 'Reply received' });
      const code = (err as NodeJS.ErrnoException | null)?.code;
      const reason =
        code === 'ENOENT'
          ? 'ping binary not available'
          : code === 'EPERM'
            ? 'ping not permitted (strip file caps / enable ping_group_range)'
            : stderr.trim().split('\n')[0] || 'No reply';
      resolve({ ok: false, latencyMs: null, message: reason });
    });
  });
}
