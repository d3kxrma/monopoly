import { getRoom } from '../rooms';
import {
  beginAuction,
  drainAuctionQueue,
  endAuction,
  executeDeclineAuction,
  executeDeclineProperty,
  executeJoinAuction,
  executePassBid,
  executePlaceBid,
  finishAuctionPrep,
} from '../actions/auction';
import { reject, type AppServer, type AppSocket } from './types';

export {
  beginAuction,
  drainAuctionQueue,
  endAuction,
  finishAuctionPrep,
};

export function registerAuctionHandlers(io: AppServer, socket: AppSocket): void {
  // The current player declined to buy the tile they landed on — auction it.
  socket.on('decline property', () => {
    const room = getRoom(socket.data.roomId);
    if (!room) return;
    reject(socket, executeDeclineProperty(io, room, socket.data.playerId));
  });

  // Opt into the upcoming auction during the preparation phase.
  socket.on('join auction', () => {
    const room = getRoom(socket.data.roomId);
    if (!room) return;
    reject(socket, executeJoinAuction(io, room, socket.data.playerId));
  });

  // Decline the auction invitation during the preparation phase.
  socket.on('decline auction', () => {
    const room = getRoom(socket.data.roomId);
    if (!room) return;
    reject(socket, executeDeclineAuction(io, room, socket.data.playerId));
  });

  // Place a bid in the running auction (any joined, solvent player during 'bidding').
  socket.on('place bid', (amount) => {
    const room = getRoom(socket.data.roomId);
    if (!room) return;
    reject(socket, executePlaceBid(io, room, socket.data.playerId, amount));
  });

  // Decline to bid (for now).
  socket.on('pass bid', () => {
    const room = getRoom(socket.data.roomId);
    if (!room) return;
    reject(socket, executePassBid(io, room, socket.data.playerId));
  });
}
