import 'server-only';
import { readdir, readFile } from 'node:fs/promises';
import path from 'node:path';

/**
 * Fans and power from Linux hwmon (`/sys/class/hwmon/hwmon*`): `fanN_input` (rpm), `fanN_label`,
 * `powerN_input` / `powerN_average` (microwatts), `inN_input` (millivolts, only with a label
 * naming the board supply). Read-only, a bounded number of small files; anything missing or
 * unreadable is skipped, so other platforms simply get nothing.
 *
 * The paths are runtime `/sys` paths, never project files: `turbopackIgnore` keeps Next's file
 * tracing from copying the whole project into the server build (see e2e/build.spec.ts).
 */
export type Hwmon = { fans: { label: string; rpm: number }[]; watts: number | null; volts: number | null };

const MAX_DEVICES = 16;
const MAX_FANS = 16;

async function read(file: string) {
  try {
    return (await readFile(/*turbopackIgnore: true*/ file, 'utf8')).trim();
  } catch {
    return null;
  }
}

export async function readHwmon(root = '/sys/class/hwmon'): Promise<Hwmon> {
  const out: Hwmon = { fans: [], watts: null, volts: null };
  let devices: string[];
  try {
    devices = (await readdir(/*turbopackIgnore: true*/ root)).filter((d) => /^hwmon\d+$/.test(d)).sort((a, b) => Number(a.slice(5)) - Number(b.slice(5))).slice(0, MAX_DEVICES);
  } catch {
    return out;
  }
  for (const dev of devices) {
    const dir = path.join(/*turbopackIgnore: true*/ root, dev);
    let files: string[];
    try {
      files = await readdir(/*turbopackIgnore: true*/ dir);
    } catch {
      continue;
    }
    const name = (await read(path.join(dir, 'name'))) ?? dev;
    for (const f of files.sort()) {
      const fan = /^fan(\d+)_input$/.exec(f);
      if (fan && out.fans.length < MAX_FANS) {
        const rpm = Number(await read(path.join(dir, f)));
        if (Number.isFinite(rpm) && rpm >= 0) {
          const label = (await read(path.join(dir, `fan${fan[1]}_label`))) ?? `${name} fan ${fan[1]}`;
          out.fans.push({ label: label.slice(0, 64), rpm });
        }
      }
      if (out.watts === null && /^power\d+_(input|average)$/.test(f)) {
        const uw = Number(await read(path.join(dir, f)));
        if (Number.isFinite(uw) && uw > 0) out.watts = Math.round(uw / 1e4) / 100;
      }
      const vin = /^in(\d+)_input$/.exec(f);
      if (vin && out.volts === null) {
        const label = (await read(path.join(dir, `in${vin[1]}_label`))) ?? '';
        if (/^(vin|vdd_?5v|ext5v|5v|vbus|input)/i.test(label)) {
          const mv = Number(await read(path.join(dir, f)));
          if (Number.isFinite(mv) && mv > 0) out.volts = Math.round(mv) / 1000;
        }
      }
    }
  }
  return out;
}
