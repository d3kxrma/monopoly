import type { Player } from '@monopoly/shared';
import {
  applyPendingCard,
  eliminatePlayer,
  hasPendingBlockers,
  nextTurn,
  resolvePendingCardDraw,
  sendToLog,
} from '../game';
import { deleteRoom, getRooms, type Room } from '../rooms';
import { drainAuctionQueue } from './auction';
import type { AppServer } from './types';

// Turns of a player who has been offline for longer than this are skipped.
export const SKIP_TURN_AFTER_MINUTES = 1;
// A player offline for longer than this is disqualified and their property freed.
export const DISQUALIFY_AFTER_MINUTES = 5;
// A room whose players have all been offline for longer than this is deleted.
const DELETE_ROOM_AFTER_MINUTES = 60;

const CHECK_INTERVAL_MS = 1000;

const isOfflineFor = (player: Player, minutes: number): boolean => (
  player.disconnectedAt !== undefined
  && Date.now() - player.disconnectedAt > minutes * 60 * 1000
);

export const isRoomEmpty = (io: AppServer, roomId: string): boolean => (
  (io.sockets.adapter.rooms.get(roomId)?.size ?? 0) === 0
);

// Immediately delete a finished room once no players or spectators remain connected.
export const deleteFinishedRoomIfEmpty = (io: AppServer, room: Room): boolean => {
  if (room.state.boardState.winner === null) return false;
  if (!isRoomEmpty(io, room.id)) return false;
  if (room.auctionTimer) {
    clearInterval(room.auctionTimer);
    room.auctionTimer = undefined;
  }
  deleteRoom(room.id);
  return true;
};

export function checkOfflineRooms(io: AppServer): void {
  getRooms().forEach((room) => {
    const { state } = room;
    const { boardState } = state;
    const players = Object.values(state.players);

    if (deleteFinishedRoomIfEmpty(io, room)) return;

    // Bankrupt players and spectators still connected keep the room alive.
    if (
      isRoomEmpty(io, room.id)
      && players.every((player) => isOfflineFor(player, DELETE_ROOM_AFTER_MINUTES))
    ) {
      if (room.auctionTimer) {
        clearInterval(room.auctionTimer);
        room.auctionTimer = undefined;
      }
      deleteRoom(room.id);
      return;
    }

    // A running auction ends on its own timer and passes the turn on itself.
    if (!boardState.gameStarted || boardState.winner || boardState.auction) return;
    // With nobody online we neither spin turns nor disqualify everyone.
    if (players.every((player) => player.disconnectedAt !== undefined)) return;

    let changed = false;

    // Disqualify anyone offline for more than 5 minutes and release their property.
    Object.keys(state.players).forEach((id) => {
      const player = state.players[id];
      if (!player || !isOfflineFor(player, DISQUALIFY_AFTER_MINUTES)) return;
      const wasCurrent = boardState.currentPlayer.id === id;
      eliminatePlayer(state, id, 'log.disqualified', wasCurrent, room.pack, room.decks);
      changed = true;
    });

    if (boardState.winner) {
      if (changed) io.to(room.id).emit('update', state);
      return;
    }

    if (drainAuctionQueue(io, room)) {
      return;
    }

    // Auto-draw/apply a pending Chance/Chest card for an offline player so the game cannot stall.
    const pendingDraw = state.turnInfo.pendingCardDraw;
    if (pendingDraw) {
      const pendingPlayer = state.players[pendingDraw.playerId];
      if (pendingPlayer && isOfflineFor(pendingPlayer, SKIP_TURN_AFTER_MINUTES)) {
        resolvePendingCardDraw(state, pendingDraw.playerId, room.pack, { decks: room.decks });
        changed = true;
      }
    }
    const pendingApply = state.turnInfo.pendingCardApply;
    if (pendingApply) {
      const pendingPlayer = state.players[pendingApply.playerId];
      if (pendingPlayer && isOfflineFor(pendingPlayer, SKIP_TURN_AFTER_MINUTES)) {
        applyPendingCard(state, pendingApply.playerId, room.pack, { decks: room.decks });
        changed = true;
      }
    }

    const current = state.players[boardState.currentPlayer.id];
    if (current && isOfflineFor(current, SKIP_TURN_AFTER_MINUTES) && !hasPendingBlockers(state)) {
      sendToLog(state, 'log.turnSkipped', { name: current.name });
      // Skip the whole turn, including an extra roll for a double.
      state.turnInfo = {};
      nextTurn(state);
      changed = true;
    }

    if (changed) io.to(room.id).emit('update', state);
  });
}

// Periodically skip the turns of offline players, disqualify long-offline ones,
// and drop abandoned rooms.
export function startOfflineCheck(io: AppServer): void {
  setInterval(() => checkOfflineRooms(io), CHECK_INTERVAL_MS);
}
