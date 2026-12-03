import { describe, expect, it } from 'vitest';
import { resolveSettledValue } from './useSettledState';

describe('resolveSettledValue', () => {
  it('holds the previous value while animations are running (settled = false)', () => {
    const prev = { balance: 1500 };
    const next = { balance: 1300 };
    expect(resolveSettledValue(prev, next, false)).toBe(prev);
  });

  it('flushes to the next value once animations settle (settled = true)', () => {
    const prev = { balance: 1500 };
    const next = { balance: 1300 };
    expect(resolveSettledValue(prev, next, true)).toBe(next);
  });

  it('bypasses deferral when bypass is true (e.g. initial load or resync)', () => {
    const prev = { balance: 1500 };
    const next = { balance: 1300 };
    expect(resolveSettledValue(prev, next, false, true)).toBe(next);
  });
});
