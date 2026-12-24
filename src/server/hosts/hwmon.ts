import 'server-only';
import { readdir, readFile } from 'node:fs/promises';
import path from 'node:path';

/**
 * Fans and power from Linux hwmon (`/sys/class/hwmon/hwmon*`): `fanN_input` (rpm), `fanN_label`,
 * `powerN_input` / `powerN_average` (microwatts), `inN_input` (millivolts, only with a label
 * naming the board supply), `tempN_input` (millidegrees) with the chip's driver `name`. Read-only, a bounded number of small files; anything missing or
 * unreadable is skipped, so other platforms simply get nothing.
 *
 * The paths are runtime `/sys` paths, never project files: `turbopackIgnore` keeps Next's file
 * tracing from copying the whole project into the server build (see e2e/build.spec.ts).
 */
export type Hwmon = { fans: { label: string; rpm: number }[]; temps: { chip: string; label: string; c: number }[]; watts: number | null; volts: number | null };

const MAX_DEVICES = 16;
const MAX_FANS = 16;
const MAX_TEMPS = 32;

async function read(file: string) {
  try {
    return (await readFile(/*turbopackIgnore: true*/ file, 'utf8')).trim();
  } catch {
    return null;
  }
}

const CPU_CHIP = /^(coretemp|k10temp|zenpower|fam15h_power|cpu_thermal|soc_thermal|x86_pkg_temp|thinkpad|dell_smm)/i;
const CPU_LABEL = /package|tctl|tdie|cpu/i;

/** Picks the primary CPU temperature (°C) from hwmon readings without misreporting NVMe/NIC chips. Pure. */
export function pickCpuTemp(temps: { chip: string; label: string; c: number }[] | undefined): number | null {
  if (!temps?.length) return null;
  const valid = temps.filter((t) => Number.isFinite(t.c) && t.c > 0 && t.c < 150);
  const cpu = valid.filter((t) => CPU_CHIP.test(t.chip));
  if (cpu.length) return (cpu.find((t) => CPU_LABEL.test(t.label)) ?? cpu[0]!).c;
  const acpi = valid.find((t) => /^acpitz/i.test(t.chip));
  return acpi ? acpi.c : null;
}

const DEFAULT_HWMON_ROOTS = ['/host/sys/class/hwmon', '/sys/class/hwmon'] as const;

export async function readHwmon(root?: string): Promise<Hwmon> {
  const roots = root ? [root] : DEFAULT_HWMON_ROOTS;
  for (const r of roots) {
    const out = await readHwmonDir(r);
    if (out.fans.length || out.temps.length || out.watts !== null || out.volts !== null) return out;
  }
  return { fans: [], temps: [], watts: null, volts: null };
}

async function readHwmonDir(root: string): Promise<Hwmon> {
  const out: Hwmon = { fans: [], temps: [], watts: null, volts: null };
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
      const temp = /^temp(\d+)_input$/.exec(f);
      if (temp && out.temps.length < MAX_TEMPS) {
        const mc = Number(await read(path.join(dir, f)));
        if (Number.isFinite(mc) && mc > -40_000 && mc < 150_000) {
          const label = (await read(path.join(dir, `temp${temp[1]}_label`))) ?? '';
          out.temps.push({ chip: name.slice(0, 32), label: label.slice(0, 64), c: Math.round(mc / 100) / 10 });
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
