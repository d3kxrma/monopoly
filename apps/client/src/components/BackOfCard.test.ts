import { describe, expect, it } from 'vitest';
import { houseSellRefund } from '@monopoly/shared';
import { isBuildAllowedForTurn } from './BackOfCard';

describe('houseSellRefund', () => {
  it('returns half of the house cost rounded down', () => {
    expect(houseSellRefund(50)).toBe(25);
    expect(houseSellRefund(100)).toBe(50);
    expect(houseSellRefund(150)).toBe(75);
    expect(houseSellRefund(200)).toBe(100);
    expect(houseSellRefund(75)).toBe(37);
  });

  it('clamps zero or negative costs to 0', () => {
    expect(houseSellRefund(0)).toBe(0);
    expect(houseSellRefund(-100)).toBe(0);
  });
});

describe('isBuildAllowedForTurn', () => {
  it('allows building only when the game has started and it is the player\'s turn', () => {
    expect(isBuildAllowedForTurn(true, 'p1', 'p1')).toBe(true);
    expect(isBuildAllowedForTurn(true, 'p2', 'p1')).toBe(false);
    expect(isBuildAllowedForTurn(false, 'p1', 'p1')).toBe(false);
    expect(isBuildAllowedForTurn(true, 'p1', false)).toBe(false);
  });
});
