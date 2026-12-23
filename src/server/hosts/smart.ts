import 'server-only';
import { execFile } from 'node:child_process';
import { parseSmartctl, SMART_DEVICE, type SmartInfo } from '@/lib/hardware/smart';

export type Runner = (file: string, args: string[]) => Promise<{ code: number; stdout: string; missing: boolean }>;

/** smartctl without a shell; it exits non-zero for warnings, so the code is returned, not thrown. */
export const execRunner: Runner = (file, args) =>
  new Promise((resolve) => {
    execFile(file, args, { timeout: 8000, maxBuffer: 1024 * 1024, env: { ...process.env, PATH: '/usr/sbin:/usr/bin:/sbin:/bin', LC_ALL: 'C' } }, (err, stdout) => {
      // A numeric code is smartctl's exit status; a string code (ENOENT, …) means it never ran.
      const code: unknown = err?.code;
      resolve({ code: typeof code === 'number' ? code : err ? 2 : 0, stdout: String(stdout), missing: code === 'ENOENT' });
    });
  });

/** S.M.A.R.T. for one drive. Never throws: a missing tool or a refused device is a reason. */
export async function readSmart(device: string, run: Runner = execRunner): Promise<SmartInfo> {
  if (!SMART_DEVICE.test(device)) return { available: false, reason: 'error' };
  const r = await run('smartctl', ['--json=c', '--info', '--health', '--attributes', '--nocheck=standby', device]);
  if (r.missing) return { available: false, reason: 'missing' };
  let json: unknown = null;
  try {
    json = JSON.parse(r.stdout);
  } catch {
    return { available: false, reason: r.code & 2 ? 'permission' : 'error' };
  }
  return parseSmartctl(json, r.code);
}
