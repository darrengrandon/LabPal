import { describe, expect, it } from 'vitest';
import { energyCost, hostPower, kwh, money, POWER_DEFAULT, rackPower } from '@/lib/power';
import type { HostView, Telemetry } from '@/lib/types';

const tele = (over: Partial<Telemetry> = {}): Telemetry => ({ cpu: 25, memUsed: 1, memTotal: 2, temp: null, rx: 0, tx: 0, linkUp: true, uptimeSec: 1, load: null, disks: [], ...over });
const host = (id: string, archetype: HostView['archetype'], telemetry: Telemetry | null, status: HostView['status'] = 'up') => ({ id, name: id, archetype, status, telemetry }) as HostView;
const drive = (kind: string) => ({ kind }) as never;

describe('hostPower', () => {
  it('uses the measured reading when the host reports one', () => {
    expect(hostPower(host('pi', 'sbc', tele({ hw: { watts: 5.3 } })))).toEqual({ watts: 5.3, source: 'measured' });
  });

  it('estimates from class, load and drives otherwise, and says so', () => {
    const idle = hostPower(host('nas', 'nas', tele({ cpu: 0 })))!;
    expect(idle).toEqual({ watts: 15, source: 'estimated' });
    const busy = hostPower(host('nas', 'nas', tele({ cpu: 100 })))!;
    expect(busy.watts).toBeCloseTo(15 + 20 * 0.85, 1);
    const withDisks = hostPower(host('nas', 'nas', tele({ cpu: 0, storage: { drives: [drive('hdd'), drive('hdd'), drive('nvme')], arrays: [] } })))!;
    expect(withDisks.watts).toBe(15 + 6 + 6 + 3);
    expect(hostPower(host('r740', 'rack2u', tele({ cpu: 25 })))!.watts).toBeGreaterThan(hostPower(host('pi', 'sbc', tele({ cpu: 25 })))!.watts * 10);
  });

  it('a down host draws nothing we can account for; no telemetry estimates at light load', () => {
    expect(hostPower(host('x', 'tower', tele(), 'down'))).toBeNull();
    expect(hostPower(host('x', 'minipc', null))?.source).toBe('estimated');
  });
});

describe('energyCost', () => {
  it('kWh and cost per day, month (365.25 / 12 days) and year', () => {
    const c = energyCost(100, 0.3);
    expect(c.kwhDay).toBeCloseTo(2.4);
    expect(c.day).toBeCloseTo(0.72);
    expect(c.month).toBeCloseTo(2.4 * 30.4375 * 0.3);
    expect(c.year).toBeCloseTo(2.4 * 365.25 * 0.3);
    expect(c.kwhYear).toBeCloseTo(876.6);
  });
  it('without a price: energy only, costs null', () => {
    expect(energyCost(10, null)).toMatchObject({ day: null, month: null, year: null, kwhDay: 0.24 });
  });
});

describe('rackPower', () => {
  it('sums the rack and counts measured and estimated devices', () => {
    const r = rackPower([host('pi', 'sbc', tele({ hw: { watts: 6 } })), host('r740', 'rack2u', tele({ cpu: 0 })), host('off', 'tower', tele(), 'down')], { pricePerKwh: 0.25, currency: 'EUR' });
    expect(r.rows.map((x) => [x.id, x.power?.watts ?? null])).toEqual([
      ['pi', 6],
      ['r740', 120],
      ['off', null],
    ]);
    expect(r.total).toMatchObject({ watts: 126, measured: 1, estimated: 1 });
    expect(r.total.cost.month).toBeCloseTo((126 * 24 * 30.4375 * 0.25) / 1000);
    expect(rackPower([], POWER_DEFAULT).total.cost.month).toBeNull();
  });
});

describe('formatting', () => {
  it('money in a fixed locale: cents under 10, whole units above', () => {
    expect(money(3.456, 'USD')).toBe('$3.46');
    expect(money(1234.5, 'EUR')).toBe('€1,235');
    expect(money(4.2, 'JPY')).toBe('¥4');
    expect(money(12.5, 'GBP')).toBe('£13');
  });
  it('kWh', () => {
    expect([kwh(2.44), kwh(876.6)]).toEqual(['2.4 kWh', '877 kWh']);
  });
});
