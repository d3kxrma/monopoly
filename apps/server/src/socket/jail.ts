import {
  hasPendingBlockers, recordTransaction, returnJailCardToDeck, sendToLog,
} from '../game';
import { getRoom } from '../rooms';
import { reject, type AppServer, type AppSocket } from './types';

export function registerJailHandlers(io: AppServer, socket: AppSocket): void {
  // Pay the $50 bail to leave jail (current player, on their turn, before rolling).
  socket.on('pay bail', () => {
    const room = getRoom(socket.data.roomId);
    if (!room) return;
    const { state } = room;
    const player = state.players[socket.data.playerId];
    if (!player) return;
    if (!player.isJail) { reject(socket, 'rejected.notInJail'); return; }
    if (state.boardState.currentPlayer.id !== socket.data.playerId) { reject(socket, 'rejected.notYourTurn'); return; }
    if (state.boardState.currentPlayer.hasMoved || hasPendingBlockers(state)) { reject(socket, 'rejected.alreadyRolled'); return; }
    if (player.accountBalance < 50) {
      sendToLog(state, 'log.cantAffordBail', { name: player.name });
      io.to(room.id).emit('update', state);
      return;
    }
    player.accountBalance -= 50;
    recordTransaction(state, socket.data.playerId, -50, 'tx.bail');
    player.isJail = false;
    player.jailRounds = 0;
    sendToLog(state, 'log.paidBail', { name: player.name });
    io.to(room.id).emit('update', state);
  });

  // Use a Get Out Of Jail Free card (current player, on their turn, before rolling).
  socket.on('use jail card', () => {
    const room = getRoom(socket.data.roomId);
    if (!room) return;
    const { state } = room;
    const player = state.players[socket.data.playerId];
    if (!player) return;
    if (!player.isJail) { reject(socket, 'rejected.notInJail'); return; }
    if (state.boardState.currentPlayer.id !== socket.data.playerId) { reject(socket, 'rejected.notYourTurn'); return; }
    if (state.boardState.currentPlayer.hasMoved || hasPendingBlockers(state)) { reject(socket, 'rejected.alreadyRolled'); return; }
    if (player.getOutOfJailCards < 1) { reject(socket, 'rejected.noJailCard'); return; }
    player.getOutOfJailCards -= 1;
    const deckOrigin = player.getOutOfJailCardDecks?.shift();
    if (deckOrigin) {
      returnJailCardToDeck(room.decks, deckOrigin, room.pack);
    }
    player.isJail = false;
    player.jailRounds = 0;
    sendToLog(state, 'log.usedJailCard', { name: player.name });
    io.to(room.id).emit('update', state);
  });
}
