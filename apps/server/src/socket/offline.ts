import type { Player } from '@monopoly/shared';
import {
  applyPendingCard,
  eliminatePlayer,
  hasPendingBlockers,
  nextTurn,
  resolvePendingCardDraw,
  sendToLog,
} from '../game';
import {
  cancelBotTimer,
  deleteRoom,
  getRooms,
  type Room,
} from '../rooms';
import { drainAuctionQueue } from '../actions/auction';
import { broadcastRoomUpdate } from '../actions/broadcast';
import type { AppServer } from './types';

// Turns of a player who has been offline for longer than this are skipped.
export const SKIP_TURN_AFTER_MINUTES = 1;
// A player offline for longer than this is disqualified and their property freed.
export const DISQUALIFY_AFTER_MINUTES = 5;
// A room whose players have all been offline for longer than this is deleted.
const DELETE_ROOM_AFTER_MINUTES = 60;

const CHECK_INTERVAL_MS = 1000;

const isOfflineFor = (player: Player, minutes: number): boolean => (
  !player.isBot
  && player.disconnectedAt !== undefined
  && Date.now() - player.disconnectedAt > minutes * 60 * 1000
);

export const isRoomEmpty = (io: AppServer, roomId: string): boolean => (
  (io.sockets?.adapter?.rooms?.get(roomId)?.size ?? 0) === 0
);

// Immediately delete a finished room once no players or spectators remain connected.
export const deleteFinishedRoomIfEmpty = (io: AppServer, room: Room): boolean => {
  if (room.state.boardState.winner === null) return false;
  if (!isRoomEmpty(io, room.id)) return false;
  deleteRoom(room.id);
  return true;
};

export function checkOfflineRooms(io: AppServer): void {
  getRooms().forEach((room) => {
    const { state } = room;
    const { boardState } = state;
    const players = Object.values(state.players);
    const humanPlayers = players.filter((player) => !player.isBot);

    if (deleteFinishedRoomIfEmpty(io, room)) return;

    // Bankrupt players and spectators still connected keep the room alive.
    if (
      isRoomEmpty(io, room.id)
      && humanPlayers.every((player) => isOfflineFor(player, DELETE_ROOM_AFTER_MINUTES))
    ) {
      deleteRoom(room.id);
      return;
    }

    // A running auction ends on its own timer and passes the turn on itself.
    if (!boardState.gameStarted || boardState.winner || boardState.auction) return;
    // With nobody online we neither spin turns nor disqualify everyone.
    if (humanPlayers.length > 0 && humanPlayers.every((player) => player.disconnectedAt !== undefined)) return;

    let changed = false;

    // Disqualify anyone offline for more than 5 minutes (unless under bot takeover) and release their property.
    Object.keys(state.players).forEach((id) => {
      const player = state.players[id];
      if (!player || player.isBot || player.botTakeover || !isOfflineFor(player, DISQUALIFY_AFTER_MINUTES)) return;
      const wasCurrent = boardState.currentPlayer.id === id;
      eliminatePlayer(state, id, 'log.disqualified', wasCurrent, room.pack, room.decks);
      cancelBotTimer(room, id);
      changed = true;
    });

    if (boardState.winner) {
      if (changed) broadcastRoomUpdate(io, room);
      return;
    }

    if (drainAuctionQueue(io, room)) {
      return;
    }

    // Auto-draw/apply a pending Chance/Chest card for an offline player so the game cannot stall.
    const pendingDraw = state.turnInfo.pendingCardDraw;
    if (pendingDraw) {
      const pendingPlayer = state.players[pendingDraw.playerId];
      if (pendingPlayer && !pendingPlayer.botTakeover && isOfflineFor(pendingPlayer, SKIP_TURN_AFTER_MINUTES)) {
        resolvePendingCardDraw(state, pendingDraw.playerId, room.pack, { decks: room.decks });
        changed = true;
      }
    }
    const pendingApply = state.turnInfo.pendingCardApply;
    if (pendingApply) {
      const pendingPlayer = state.players[pendingApply.playerId];
      if (pendingPlayer && !pendingPlayer.botTakeover && isOfflineFor(pendingPlayer, SKIP_TURN_AFTER_MINUTES)) {
        applyPendingCard(state, pendingApply.playerId, room.pack, { decks: room.decks });
        changed = true;
      }
    }

    const current = state.players[boardState.currentPlayer.id];
    if (
      current
      && !current.botTakeover
      && isOfflineFor(current, SKIP_TURN_AFTER_MINUTES)
      && !hasPendingBlockers(state)
    ) {
      sendToLog(state, 'log.turnSkipped', { name: current.name });
      // Skip the whole turn, including an extra roll for a double.
      state.turnInfo = {};
      nextTurn(state);
      changed = true;
    }

    if (changed) broadcastRoomUpdate(io, room);
  });
}

// Periodically skip the turns of offline players, disqualify long-offline ones,
// and drop abandoned rooms.
export function startOfflineCheck(io: AppServer): void {
  setInterval(() => checkOfflineRooms(io), CHECK_INTERVAL_MS);
}
