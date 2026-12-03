import {
  buildHouse,
  sellHouse,
  mortgageProperty,
  unmortgageProperty,
} from '../game';
import { getRoom } from '../rooms';
import { reject, type AppServer, type AppSocket } from './types';

export function registerBuildingHandlers(io: AppServer, socket: AppSocket): void {
  // Build a house/hotel on a monopolised property (owner only).
  socket.on('build house', (tileID) => {
    const room = getRoom(socket.data.roomId);
    if (!room) return;
    const { state } = room;
    if (state.boardState.winner) { reject(socket, 'rejected.gameOver'); return; }
    reject(socket, buildHouse(state, socket.data.playerId, tileID, room.pack));
    io.to(room.id).emit('update', state);
  });

  // Sell a house/hotel back to the bank (owner only).
  socket.on('sell house', (tileID) => {
    const room = getRoom(socket.data.roomId);
    if (!room) return;
    const { state } = room;
    if (state.boardState.winner) { reject(socket, 'rejected.gameOver'); return; }
    reject(socket, sellHouse(state, socket.data.playerId, tileID, room.pack));
    io.to(room.id).emit('update', state);
  });

  // Mortgage a property for half its price (owner only).
  socket.on('mortgage property', (tileID) => {
    const room = getRoom(socket.data.roomId);
    if (!room) return;
    const { state } = room;
    if (state.boardState.winner) { reject(socket, 'rejected.gameOver'); return; }
    reject(socket, mortgageProperty(state, socket.data.playerId, tileID, room.pack));
    io.to(room.id).emit('update', state);
  });

  // Lift a mortgage (owner only).
  socket.on('unmortgage property', (tileID) => {
    const room = getRoom(socket.data.roomId);
    if (!room) return;
    const { state } = room;
    if (state.boardState.winner) { reject(socket, 'rejected.gameOver'); return; }
    reject(socket, unmortgageProperty(state, socket.data.playerId, tileID, room.pack));
    io.to(room.id).emit('update', state);
  });
}
