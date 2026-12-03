import { getRoom } from '../rooms';
import {
  executeBuildHouse,
  executeSellHouse,
  executeMortgageProperty,
  executeUnmortgageProperty,
} from '../actions/building';
import { reject, type AppServer, type AppSocket } from './types';

export function registerBuildingHandlers(io: AppServer, socket: AppSocket): void {
  // Build a house/hotel on a monopolised property (owner only).
  socket.on('build house', (tileID) => {
    const room = getRoom(socket.data.roomId);
    if (!room) return;
    reject(socket, executeBuildHouse(io, room, socket.data.playerId, tileID));
  });

  // Sell a house/hotel back to the bank (owner only).
  socket.on('sell house', (tileID) => {
    const room = getRoom(socket.data.roomId);
    if (!room) return;
    reject(socket, executeSellHouse(io, room, socket.data.playerId, tileID));
  });

  // Mortgage a property for half its price (owner only).
  socket.on('mortgage property', (tileID) => {
    const room = getRoom(socket.data.roomId);
    if (!room) return;
    reject(socket, executeMortgageProperty(io, room, socket.data.playerId, tileID));
  });

  // Lift a mortgage (owner only).
  socket.on('unmortgage property', (tileID) => {
    const room = getRoom(socket.data.roomId);
    if (!room) return;
    reject(socket, executeUnmortgageProperty(io, room, socket.data.playerId, tileID));
  });
}
