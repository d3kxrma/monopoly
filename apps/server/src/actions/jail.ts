import {
  hasPendingBlockers,
  recordTransaction,
  returnJailCardToDeck,
  sendToLog,
} from '../game';
import type { Room } from '../rooms';
import type { AppServer } from '../socket/types';
import { broadcastRoomUpdate } from './broadcast';

// Pay the $50 bail to leave jail (current player, on their turn, before rolling).
export const executePayBail = (
  io: AppServer,
  room: Room,
  playerId: string,
): string | undefined => {
  const { state } = room;
  const player = state.players[playerId];
  if (!player) return undefined;
  if (!player.isJail) return 'rejected.notInJail';
  if (state.boardState.currentPlayer.id !== playerId) return 'rejected.notYourTurn';
  if (state.boardState.currentPlayer.hasMoved || hasPendingBlockers(state)) {
    return 'rejected.alreadyRolled';
  }
  if (player.accountBalance < 50) {
    sendToLog(state, 'log.cantAffordBail', { name: player.name });
    broadcastRoomUpdate(io, room);
    return undefined;
  }
  player.accountBalance -= 50;
  recordTransaction(state, playerId, -50, 'tx.bail');
  player.isJail = false;
  player.jailRounds = 0;
  sendToLog(state, 'log.paidBail', { name: player.name });
  broadcastRoomUpdate(io, room);
  return undefined;
};

// Use a Get Out Of Jail Free card (current player, on their turn, before rolling).
export const executeUseJailCard = (
  io: AppServer,
  room: Room,
  playerId: string,
): string | undefined => {
  const { state } = room;
  const player = state.players[playerId];
  if (!player) return undefined;
  if (!player.isJail) return 'rejected.notInJail';
  if (state.boardState.currentPlayer.id !== playerId) return 'rejected.notYourTurn';
  if (state.boardState.currentPlayer.hasMoved || hasPendingBlockers(state)) {
    return 'rejected.alreadyRolled';
  }
  if (player.getOutOfJailCards < 1) return 'rejected.noJailCard';
  player.getOutOfJailCards -= 1;
  const deckOrigin = player.getOutOfJailCardDecks?.shift();
  if (deckOrigin) {
    returnJailCardToDeck(room.decks, deckOrigin, room.pack);
  }
  player.isJail = false;
  player.jailRounds = 0;
  sendToLog(state, 'log.usedJailCard', { name: player.name });
  broadcastRoomUpdate(io, room);
  return undefined;
};
