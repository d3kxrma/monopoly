import { describe, expect, it } from 'vitest';
import type { Transaction } from '@monopoly/shared';
import { formatSignedDelta, getLatestTransactionByPlayer } from './transactionDelta';

describe('transactionDelta helpers', () => {
  it('extracts the most recent transaction for each player', () => {
    const txs: Transaction[] = [
      { id: '1', time: '12:00:00', playerId: 'p1', amount: 200, balanceAfter: 1700, reason: 'tx.passGo' },
      { id: '2', time: '12:00:05', playerId: 'p2', amount: -50, balanceAfter: 1450, reason: 'tx.rent' },
      { id: '3', time: '12:00:10', playerId: 'p1', amount: -60, balanceAfter: 1640, reason: 'tx.buyProperty' },
    ];
    const latest = getLatestTransactionByPlayer(txs);
    expect(Object.keys(latest)).toEqual(['p1', 'p2']);
    expect(latest.p1.id).toBe('3');
    expect(latest.p1.amount).toBe(-60);
    expect(latest.p2.id).toBe('2');
    expect(latest.p2.amount).toBe(-50);
  });

  it('returns an empty map when there are no transactions', () => {
    expect(getLatestTransactionByPlayer(undefined)).toEqual({});
    expect(getLatestTransactionByPlayer([])).toEqual({});
  });

  it('formats signed positive and negative deltas', () => {
    const fmt = (n: number) => `${n} ₴`;
    expect(formatSignedDelta(200, fmt)).toBe('+200 ₴');
    expect(formatSignedDelta(-50, fmt)).toBe('-50 ₴');
  });
});
