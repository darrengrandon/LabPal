import { describe, expect, it } from 'vitest';
import { applyCheck, type MonitorState } from '@/server/monitor/state';

const up: MonitorState = { status: 'up', failCount: 0 };

describe('retry threshold', () => {
  it('stays pending until retries are exhausted, then goes down once', () => {
    let s = up;
    const seen: string[] = [];
    for (let i = 0; i < 4; i++) {
      const r = applyCheck(s, false, 2, false);
      seen.push(`${r.beat}:${r.transition ?? '-'}`);
      s = r.next;
    }
    expect(seen).toEqual(['pending:-', 'pending:-', 'down:down', 'down:-']);
  });

  it('retries=0 goes down on the first failure', () => {
    expect(applyCheck(up, false, 0, false)).toMatchObject({ beat: 'down', transition: 'down' });
  });

  it('a success during pending resets without an alert', () => {
    const p = applyCheck(up, false, 2, false).next;
    expect(applyCheck(p, true, 2, false)).toEqual({ next: up, beat: 'up', transition: null });
  });

  it('recovery from down fires an up transition', () => {
    expect(applyCheck({ status: 'down', failCount: 5 }, true, 2, false).transition).toBe('up');
  });

  it('maintenance suppresses failures and transitions', () => {
    const r = applyCheck({ status: 'down', failCount: 3 }, false, 0, true);
    expect(r).toEqual({ next: { status: 'maintenance', failCount: 0 }, beat: 'maintenance', transition: null });
  });

  it('first check of a new (pending) monitor that succeeds does not alert', () => {
    expect(applyCheck({ status: 'pending', failCount: 0 }, true, 2, false).transition).toBeNull();
  });
});
