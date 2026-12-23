import { describe, expect, it } from 'vitest';
import { dayStatus, uptimePercent } from '@/server/monitor/uptime';
import { inMaintenance, parseIds } from '@/server/monitor/maintenance';

describe('uptime math', () => {
  it('excludes pending and maintenance', () => {
    expect(uptimePercent({ up: 99, down: 1, pending: 50, maintenance: 10 })).toBeCloseTo(99);
  });
  it('null without data', () => {
    expect(uptimePercent({})).toBeNull();
    expect(uptimePercent({ pending: 3 })).toBeNull();
  });
  it('day classification', () => {
    expect(dayStatus({ up: 1000 })).toBe('up');
    expect(dayStatus({ up: 97, down: 3 })).toBe('degraded');
    expect(dayStatus({ up: 50, down: 50 })).toBe('down');
    expect(dayStatus({})).toBe('none');
  });
});

describe('maintenance windows', () => {
  const w = [{ startsAt: 100, endsAt: 200, monitorIds: [1] }, { startsAt: 500, endsAt: 600, monitorIds: [] }];
  it('applies to listed monitors inside the window only', () => {
    expect(inMaintenance(w, 1, 150)).toBe(true);
    expect(inMaintenance(w, 2, 150)).toBe(false);
    expect(inMaintenance(w, 1, 200)).toBe(false);
    expect(inMaintenance(w, 1, 99)).toBe(false);
  });
  it('empty id list covers every monitor', () => {
    expect(inMaintenance(w, 77, 550)).toBe(true);
  });
  it('parses ids defensively', () => {
    expect(parseIds('[1,"x",2.5,3]')).toEqual([1, 3]);
    expect(parseIds('nope')).toEqual([]);
  });
});
