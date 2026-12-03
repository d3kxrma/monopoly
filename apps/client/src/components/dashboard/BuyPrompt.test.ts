import { describe, expect, it } from 'vitest';
import { canAffordProperty } from './BuyPrompt';

describe('canAffordProperty', () => {
  it('returns false when balance is less than tile price', () => {
    expect(canAffordProperty({ accountBalance: 199 }, { price: 200 })).toBe(false);
    expect(canAffordProperty({ accountBalance: 0 }, { price: 60 })).toBe(false);
  });

  it('returns true when balance equals tile price', () => {
    expect(canAffordProperty({ accountBalance: 200 }, { price: 200 })).toBe(true);
  });

  it('returns true when balance exceeds tile price', () => {
    expect(canAffordProperty({ accountBalance: 1500 }, { price: 200 })).toBe(true);
  });

  it('treats missing tile price as 0', () => {
    expect(canAffordProperty({ accountBalance: 0 }, {})).toBe(true);
    expect(canAffordProperty({ accountBalance: -10 }, {})).toBe(false);
  });

  it('returns false when player or tile is missing', () => {
    expect(canAffordProperty(undefined, { price: 200 })).toBe(false);
    expect(canAffordProperty({ accountBalance: 1500 }, undefined)).toBe(false);
    expect(canAffordProperty(undefined, undefined)).toBe(false);
  });
});
