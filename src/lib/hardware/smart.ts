/**
 * S.M.A.R.T. from `smartctl --json`. Pure: the runner (server) passes the parsed JSON and the
 * exit status. smartctl's exit status is a bit mask: bit 0 = bad command line, bit 1 = the device
 * could not be opened (usually permissions), bit 3 = the disk reports it is failing.
 */

export type SmartUnavailableReason = 'missing' | 'permission' | 'unsupported' | 'error';

export type SmartInfo =
  | {
      available: true;
      /** Overall self-assessment: true = passed, false = failing, null = not reported. */
      passed: boolean | null;
      temp: number | null;
      hours: number | null;
      cycles: number | null;
      /** NVMe "percentage used" of rated endurance. */
      wear: number | null;
      /** NVMe available spare, percent. */
      spare: number | null;
      reallocated: number | null;
      pending: number | null;
      uncorrectable: number | null;
      mediaErrors: number | null;
    }
  | { available: false; reason: SmartUnavailableReason };

type Attr = { id?: number; raw?: { value?: number } };
type Json = {
  smartctl?: { messages?: { string?: string; severity?: string }[] };
  smart_status?: { passed?: boolean };
  temperature?: { current?: number };
  power_on_time?: { hours?: number };
  power_cycle_count?: number;
  ata_smart_attributes?: { table?: Attr[] };
  nvme_smart_health_information_log?: { percentage_used?: number; available_spare?: number; media_errors?: number; temperature?: number; power_on_hours?: number; power_cycles?: number };
};

const num = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) && v >= 0 ? v : null);

export function parseSmartctl(json: unknown, exitCode: number): SmartInfo {
  const j = (json && typeof json === 'object' ? json : {}) as Json;
  const msgs = (j.smartctl?.messages ?? []).map((m) => m.string ?? '').join('\n');
  if (exitCode & 2 || exitCode & 1) {
    if (/permission denied|operation not permitted|requires root|must be root/i.test(msgs)) return { available: false, reason: 'permission' };
    if (/unsupported|unknown usb bridge|not support|unable to detect device type/i.test(msgs)) return { available: false, reason: 'unsupported' };
    if (!j.smart_status && !j.temperature) return { available: false, reason: 'error' };
  }
  const nv = j.nvme_smart_health_information_log;
  const attrs = j.ata_smart_attributes?.table ?? [];
  const attr = (id: number) => num(attrs.find((a) => a.id === id)?.raw?.value);
  const passed = typeof j.smart_status?.passed === 'boolean' ? j.smart_status.passed : null;
  const info: SmartInfo = {
    available: true,
    passed: exitCode & 8 ? false : passed,
    temp: num(j.temperature?.current) ?? num(nv?.temperature),
    hours: num(j.power_on_time?.hours) ?? num(nv?.power_on_hours),
    cycles: num(j.power_cycle_count) ?? num(nv?.power_cycles),
    wear: num(nv?.percentage_used),
    spare: num(nv?.available_spare),
    reallocated: attr(5),
    pending: attr(197),
    uncorrectable: attr(198),
    mediaErrors: num(nv?.media_errors),
  };
  // A device that answered but reported nothing at all does not support S.M.A.R.T.
  const values = [info.temp, info.hours, info.cycles, info.wear, info.spare, info.reallocated, info.pending, info.uncorrectable, info.mediaErrors];
  if (info.passed === null && values.every((v) => v === null)) return { available: false, reason: 'unsupported' };
  return info;
}

/** Device paths smartctl may be given: /dev/<name>, nothing else. */
export const SMART_DEVICE = /^\/dev\/[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/;

export const SMART_REASON_TEXT: Record<SmartUnavailableReason, string> = {
  missing: 'Unavailable on this host (smartmontools is not installed)',
  permission: 'smartctl needs root or the disk group to read this drive',
  unsupported: 'this drive or its adapter does not report S.M.A.R.T.',
  error: 'smartctl could not read this drive',
};
