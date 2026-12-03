import { describe, expect, it } from 'vitest';
import { formatGameDuration } from './GameTimer';

describe('formatGameDuration', () => {
  it('formats zero and negative durations as 00:00', () => {
    expect(formatGameDuration(0)).toBe('00:00');
    expect(formatGameDuration(-5000)).toBe('00:00');
    expect(formatGameDuration(999)).toBe('00:00');
  });

  it('formats durations under an hour as MM:SS', () => {
    expect(formatGameDuration(5_000)).toBe('00:05');
    expect(formatGameDuration(65_000)).toBe('01:05');
    expect(formatGameDuration(3_599_000)).toBe('59:59');
  });

  it('formats durations of an hour or more as HH:MM:SS', () => {
    expect(formatGameDuration(3_600_000)).toBe('01:00:00');
    expect(formatGameDuration(3_661_000)).toBe('01:01:01');
    expect(formatGameDuration(36_000_000)).toBe('10:00:00');
  });
});
