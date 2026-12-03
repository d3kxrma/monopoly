import { describe, expect, it } from 'vitest';
import type { GameState } from '@monopoly/shared';
import { getCardRevealView } from './CardReveal';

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
  },
  players: {
    p1: {
      name: 'Alice',
      currentTile: 7,
      color: 'red',
      accountBalance: 1500,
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

describe('getCardRevealView', () => {
  it('shows the drawn card to the active player (owner), other players, and spectators', () => {
    const state = makeState();
    const card = { id: 'card.reward', message: 'card.reward', reward: 100 };
    state.turnInfo.pendingCardApply = {
      playerId: 'p1',
      deckType: 'chance',
      card,
    };

    expect(getCardRevealView(state, 'p1', true)).toEqual({
      mode: 'apply',
      deckType: 'chance',
      card,
      drawerName: 'Alice',
      isOwner: true,
    });
    expect(getCardRevealView(state, 'p2', true)).toEqual({
      mode: 'apply',
      deckType: 'chance',
      card,
      drawerName: 'Alice',
      isOwner: false,
    });
    expect(getCardRevealView(state, false, true)).toEqual({
      mode: 'apply',
      deckType: 'chance',
      card,
      drawerName: 'Alice',
      isOwner: false,
    });
  });

  it('hides card prompts until move animations have settled', () => {
    const state = makeState();
    state.turnInfo.pendingCardApply = {
      playerId: 'p1',
      deckType: 'chest',
      card: { id: 'card.tax', message: 'card.tax', penalty: 50 },
    };
    expect(getCardRevealView(state, 'p1', false)).toBeNull();
    expect(getCardRevealView(state, 'p2', false)).toBeNull();
  });

  it('shows the face-down draw prompt only to the active player', () => {
    const state = makeState();
    state.turnInfo.pendingCardDraw = { playerId: 'p1', deckType: 'chest' };

    expect(getCardRevealView(state, 'p1', true)).toEqual({ mode: 'draw', deckType: 'chest' });
    expect(getCardRevealView(state, 'p2', true)).toBeNull();
    expect(getCardRevealView(state, false, true)).toBeNull();
  });
});
