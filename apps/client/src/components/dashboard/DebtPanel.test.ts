import { describe, expect, it } from 'vitest';
import type { GameState } from '@monopoly/shared';
import { getVisibleDebt } from './DebtPanel';

const makeState = (): GameState => ({
  boardState: {
    gameStarted: true,
    players: ['p1', 'p2'],
    finishedPlayers: {},
    currentPlayer: { id: 'p1', hasMoved: true },
    logs: [],
    diceValue: { dice1: 3, dice2: 4 },
    ownedProps: {},
    winner: null,
    auction: null,
    pendingDebts: [
      {
        debtorId: 'p1',
        creditorId: 'p2',
        amount: 400,
        reason: 'rent',
      },
    ],
  },
  players: {
    p1: {
      name: 'Alice',
      currentTile: 7,
      color: 'red',
      accountBalance: 120,
      isJail: false,
      jailRounds: 0,
      getOutOfJailCards: 0,
    },
    p2: {
      name: 'Bob',
      currentTile: 0,
      color: 'blue',
      accountBalance: 1500,
      isJail: false,
      jailRounds: 0,
      getOutOfJailCards: 0,
    },
  },
  turnInfo: {},
  loaded: true,
});

describe('getVisibleDebt', () => {
  it('hides the debt panel while move animations are still running', () => {
    const state = makeState();
    expect(getVisibleDebt(state, 'p1', false)).toBeNull();
  });

  it('shows the pending debt once move animations have settled', () => {
    const state = makeState();
    expect(getVisibleDebt(state, 'p1', true)).toEqual({
      debtorId: 'p1',
      creditorId: 'p2',
      amount: 400,
      reason: 'rent',
    });
  });

  it('returns null for players without a debt or spectators', () => {
    const state = makeState();
    expect(getVisibleDebt(state, 'p2', true)).toBeNull();
    expect(getVisibleDebt(state, false, true)).toBeNull();
  });
});
