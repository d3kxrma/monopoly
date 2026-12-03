import type { GameState, DiceValue, Die } from '@monopoly/shared';
import { recordTransaction, sendToLog } from './text';

// Roll two dice server-side (the only source of truth for a roll).
export const rollDice = (): DiceValue => {
  const rollOne = (): Die => Math.floor(Math.random() * 6) + 1;
  return { dice1: rollOne(), dice2: rollOne() };
};

// Money for passing GO.
export const START_BONUS = 200;

// Advance a player `steps` tiles forward, granting the pass-GO bonus on wrap.
export const movePlayer = (state: GameState, playerId: string, steps: number): void => {
  const player = state.players[playerId];
  if (!player) return;
  const from = player.currentTile;
  if (from + steps < 40) {
    player.currentTile = from + steps;
  } else {
    player.currentTile = from + steps - 40;
    player.accountBalance += START_BONUS;
    recordTransaction(state, playerId, START_BONUS, 'tx.passGo');
    // `price` is extra for the client's effects; the log text doesn't use it.
    sendToLog(state, 'log.passedStart', { name: player.name, price: START_BONUS });
  }
};
