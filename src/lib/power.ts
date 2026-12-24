import type { Archetype, HostView } from './types';

/**
 * Power draw and running cost per device and for the rack. Pure. Draw is the host's measured
 * reading (hwmon / a power sensor) when it reports one; otherwise an estimate from its class,
 * its CPU load and its drives, always labelled as an estimate. Cost needs a price per kWh from
 * Settings; without one only energy is shown.
 */

export type PowerSettings = { pricePerKwh: number | null; currency: string };
export const POWER_DEFAULT: PowerSettings = { pricePerKwh: null, currency: 'USD' };
export const CURRENCIES = ['USD', 'EUR', 'GBP', 'CAD', 'AUD', 'CHF', 'SEK', 'NOK', 'DKK', 'PLN', 'CZK', 'JPY', 'NZD', 'INR', 'BRL', 'ZAR'] as const;

/** Typical idle and full-load wall power by class (homelab examples, before drives). */
const CLASS_WATTS: Record<Archetype, [number, number]> = {
  sbc: [3, 8],
  minipc: [7, 35],
  nas: [15, 35],
  tower: [45, 220],
  rack1u: [90, 260],
  rack2u: [120, 380],
  rack4u: [160, 520],
  switch: [12, 30],
};

/** Per drive, spinning or idle: 3.5″ HDD, SATA SSD, NVMe. */
const DRIVE_WATTS = { hdd: 6, ssd: 1.5, nvme: 3, sd: 0.2, usb: 1, unknown: 2 } as const;

export type HostPower = { watts: number; source: 'measured' | 'estimated' };

export function hostPower(h: Pick<HostView, 'archetype' | 'status' | 'telemetry'>): HostPower | null {
  if (h.status === 'down') return null;
  const t = h.telemetry;
  const measured = t?.hw?.watts;
  if (typeof measured === 'number' && measured > 0) return { watts: measured, source: 'measured' };
  const [idle, max] = CLASS_WATTS[h.archetype] ?? CLASS_WATTS.minipc;
  const load = Math.max(0, Math.min(1, (t?.cpu ?? 10) / 100));
  // Wall power rises faster than linearly at low load (boost clocks), then flattens.
  let w = idle + (max - idle) * Math.sqrt(load) * 0.85;
  for (const d of t?.storage?.drives ?? []) w += DRIVE_WATTS[d.kind as keyof typeof DRIVE_WATTS] ?? DRIVE_WATTS.unknown;
  return { watts: Math.round(w * 10) / 10, source: 'estimated' };
}

const HOURS_DAY = 24;
const DAYS_MONTH = 365.25 / 12;
const DAYS_YEAR = 365.25;

export type Cost = { kwhDay: number; kwhMonth: number; kwhYear: number; day: number | null; month: number | null; year: number | null };

export function energyCost(watts: number, pricePerKwh: number | null): Cost {
  const kwhDay = (watts * HOURS_DAY) / 1000;
  const price = pricePerKwh !== null && pricePerKwh >= 0 ? pricePerKwh : null;
  return { kwhDay, kwhMonth: kwhDay * DAYS_MONTH, kwhYear: kwhDay * DAYS_YEAR, day: price === null ? null : kwhDay * price, month: price === null ? null : kwhDay * DAYS_MONTH * price, year: price === null ? null : kwhDay * DAYS_YEAR * price };
}

export type PowerRow = { id: string; name: string; power: HostPower | null; cost: Cost | null };

export function rackPower(hosts: HostView[], s: PowerSettings) {
  const rows: PowerRow[] = hosts.map((h) => {
    const power = hostPower(h);
    return { id: h.id, name: h.name, power, cost: power ? energyCost(power.watts, s.pricePerKwh) : null };
  });
  const watts = rows.reduce((a, r) => a + (r.power?.watts ?? 0), 0);
  const estimated = rows.filter((r) => r.power?.source === 'estimated').length;
  return { rows, total: { watts: Math.round(watts * 10) / 10, cost: energyCost(watts, s.pricePerKwh), estimated, measured: rows.filter((r) => r.power?.source === 'measured').length } };
}

/** Money in the chosen currency, fixed locale so server and client render the same text. */
export function money(n: number, currency: string) {
  const small = Math.abs(n) < 10 && currency !== 'JPY';
  return new Intl.NumberFormat('en-US', { style: 'currency', currency, minimumFractionDigits: small ? 2 : 0, maximumFractionDigits: small ? 2 : 0 }).format(n);
}

export const kwh = (n: number) => `${n >= 100 ? Math.round(n) : n.toFixed(1)} kWh`;
