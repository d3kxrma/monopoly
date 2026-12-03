import {
  buildHouse,
  sellHouse,
  mortgageProperty,
  unmortgageProperty,
} from '../game';
import type { Room } from '../rooms';
import type { AppServer } from '../socket/types';
import { broadcastRoomUpdate } from './broadcast';

// Build a house/hotel on a monopolised property (owner only).
export const executeBuildHouse = (
  io: AppServer,
  room: Room,
  playerId: string,
  tileID: number,
): string | undefined => {
  const { state } = room;
  if (state.boardState.winner) return 'rejected.gameOver';
  const err = buildHouse(state, playerId, tileID, room.pack);
  if (err) return err;
  broadcastRoomUpdate(io, room);
  return undefined;
};

// Sell a house/hotel back to the bank (owner only).
export const executeSellHouse = (
  io: AppServer,
  room: Room,
  playerId: string,
  tileID: number,
): string | undefined => {
  const { state } = room;
  if (state.boardState.winner) return 'rejected.gameOver';
  const err = sellHouse(state, playerId, tileID, room.pack);
  if (err) return err;
  broadcastRoomUpdate(io, room);
  return undefined;
};

// Mortgage a property for half its price (owner only).
export const executeMortgageProperty = (
  io: AppServer,
  room: Room,
  playerId: string,
  tileID: number,
): string | undefined => {
  const { state } = room;
  if (state.boardState.winner) return 'rejected.gameOver';
  const err = mortgageProperty(state, playerId, tileID, room.pack);
  if (err) return err;
  broadcastRoomUpdate(io, room);
  return undefined;
};

// Lift a mortgage (owner only).
export const executeUnmortgageProperty = (
  io: AppServer,
  room: Room,
  playerId: string,
  tileID: number,
): string | undefined => {
  const { state } = room;
  if (state.boardState.winner) return 'rejected.gameOver';
  const err = unmortgageProperty(state, playerId, tileID, room.pack);
  if (err) return err;
  broadcastRoomUpdate(io, room);
  return undefined;
};
