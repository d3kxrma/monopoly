import { describe, expect, it } from 'vitest';
import {
  calculateIncomeTaxPercent,
  calculateNetWorth,
  tileState,
  type GameState,
} from '@monopoly/shared';
import { getIncomeTaxSummary } from './IncomeTaxModal';

const makeState = (overrides: Partial<GameState> = {}): GameState => ({
  boardState: {
    gameStarted: true,
    players: ['p1'],
    finishedPlayers: {},
    currentPlayer: { id: 'p1', hasMoved: true },
    logs: [],
    diceValue: { dice1: 2, dice2: 2 },
    ownedProps: {},
    winner: null,
    auction: null,
  },
  players: {
    p1: {
      name: 'Alice',
      currentTile: 4,
      color: 'red',
      accountBalance: 1500,
      isJail: false,
      jailRounds: 0,
      getOutOfJailCards: 0,
    },
  },
  turnInfo: { pendingTaxChoice: true },
  loaded: true,
  ...overrides,
});

describe('IncomeTaxModal net worth calculation', () => {
  it('computes net worth from cash only', () => {
    const state = makeState();
    expect(calculateNetWorth(state, 'p1', tileState)).toBe(1500);
    expect(getIncomeTaxSummary(state, 'p1', tileState)).toEqual({
      flatAmount: 200,
      percent: 10,
      netWorth: 1500,
      percentAmount: 150,
    });
  });

  it('includes unmortgaged and mortgaged property prices plus houses and hotels', () => {
    const state = makeState();
    // Tile 1: price 60, houseCost 50 (2 houses = 100)
    // Tile 3: price 60, houseCost 50 (hotel = 5 houses = 250)
    // Tile 5: railroad price 200 (mortgaged still counts at printed price)
    state.boardState.ownedProps = {
      1: {
        id: 'p1', color: 'red', houses: 2, mortgaged: false,
      },
      3: {
        id: 'p1', color: 'red', houses: 5, mortgaged: false,
      },
      5: {
        id: 'p1', color: 'red', houses: 0, mortgaged: true,
      },
    };
    const expectedNetWorth = 1500 + 60 + 100 + 60 + 250 + 200;
    expect(calculateNetWorth(state, 'p1', tileState)).toBe(expectedNetWorth);
    expect(calculateIncomeTaxPercent(expectedNetWorth, 10)).toBe(Math.floor(expectedNetWorth * 0.1));
    const summary = getIncomeTaxSummary(state, 'p1', tileState);
    expect(summary.netWorth).toBe(expectedNetWorth);
    expect(summary.percentAmount).toBe(217);
  });

  it('clamps negative cash to 0 and handles unknown player', () => {
    const state = makeState();
    state.players.p1.accountBalance = -50;
    expect(calculateNetWorth(state, 'p1', tileState)).toBe(0);
    expect(calculateNetWorth(state, 'missing', tileState)).toBe(0);
    expect(getIncomeTaxSummary(state, false, tileState).netWorth).toBe(0);
  });
});
