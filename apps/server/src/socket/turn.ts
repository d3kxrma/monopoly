import {
  sendToLog,
  nextTurn,
  rollDice,
  handleRoll,
  handleJailRoll,
} from '../game';
import { getRoom } from '../rooms';
import { reject, type AppServer, type AppSocket } from './types';

export function registerTurnHandlers(io: AppServer, socket: AppSocket): void {
  // Start the game (host only: the first seated player in the lobby).
  socket.on('start game', () => {
    const room = getRoom(socket.data.roomId);
    if (!room) return;
    const { state } = room;
    // Only once, and only by a seated player: a restart would skip someone's turn.
    if (state.boardState.gameStarted || !state.players[socket.data.playerId]) return;
    if (state.boardState.players[0] !== socket.data.playerId) {
      reject(socket, 'rejected.hostOnly');
      return;
    }
    state.boardState.gameStarted = true;
    sendToLog(state, 'log.gameStarted');
    nextTurn(state);
    io.to(room.id).emit('update', state);
  });

  // Roll the dice (server-authoritative). The server generates the dice, moves
  // the player, and resolves the landed tile — the client only asks to roll.
  socket.on('roll dice', () => {
    const room = getRoom(socket.data.roomId);
    if (!room) return;
    const { state } = room;
    const id = socket.data.playerId;
    const player = state.players[id];
    // Authority guards: game running, sender's turn, and not already rolled.
    if (!player) return;
    if (!state.boardState.gameStarted) { reject(socket, 'rejected.notStarted'); return; }
    if (state.boardState.currentPlayer.id !== id) { reject(socket, 'rejected.notYourTurn'); return; }
    if (state.boardState.currentPlayer.hasMoved) { reject(socket, 'rejected.alreadyRolled'); return; }

    const dice = rollDice();
    if (player.isJail) handleJailRoll(state, id, dice, room.pack);
    else handleRoll(state, id, dice, room.pack);
    io.to(room.id).emit('update', state);
  });

  // Buy the property the player is standing on. Only the current player may buy,
  // only on a tile flagged buyable this turn, and only if they can afford it.
  socket.on('buy property', () => {
    const room = getRoom(socket.data.roomId);
    if (!room) return;
    const { state } = room;
    const player = state.players[socket.data.playerId];
    if (!player) return;
    if (state.boardState.currentPlayer.id !== socket.data.playerId) { reject(socket, 'rejected.notYourTurn'); return; }
    if (!state.turnInfo.canBuyProp) { reject(socket, 'rejected.cantBuyHere'); return; }
    const { currentTile, name } = player;
    const price = room.pack.tiles[currentTile].price ?? 0;
    if (player.accountBalance < price) {
      sendToLog(state, 'log.cantAfford', { name, tile: currentTile });
      io.to(room.id).emit('update', state);
      return;
    }
    player.accountBalance -= price;
    state.boardState.ownedProps[currentTile] = {
      id: socket.data.playerId,
      color: player.color,
      houses: 0,
      mortgaged: false,
    };
    sendToLog(state, 'log.bought', { name, tile: currentTile });
    nextTurn(state);
    io.to(room.id).emit('update', state);
  });
}
