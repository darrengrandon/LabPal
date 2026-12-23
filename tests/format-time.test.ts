import { describe, expect, it } from 'vitest';
import { dateTimeUTC, dateUTC } from '@/lib/format';

describe('UTC formatting', () => {
  it('ignores the process time zone', () => {
    const ts = Date.UTC(2026, 11, 23, 0, 30); // 2026-12-23 00:30 UTC
    expect(dateTimeUTC(ts)).toBe('2026-12-23 00:30');
    expect(dateUTC(ts)).toBe('2026-12-23');
  });
});
