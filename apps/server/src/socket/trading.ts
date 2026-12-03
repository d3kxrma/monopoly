import { getRoom } from '../rooms';
import {
  executeAcceptTrade,
  executeCancelTrade,
  executeDeclineTrade,
  executeProposeTrade,
  validateTradeSide,
} from '../actions/trading';
import { reject, type AppServer, type AppSocket } from './types';

export { validateTradeSide };

export function registerTradingHandlers(io: AppServer, socket: AppSocket): void {
  // Propose a multi-asset trade (properties, cash, Get Out of Jail Free cards).
  socket.on('propose trade', (input) => {
    const room = getRoom(socket.data.roomId);
    if (!room) return;
    reject(socket, executeProposeTrade(io, room, socket.data.playerId, input));
  });

  // Recipient declines a pending trade.
  socket.on('decline trade', (tradeId) => {
    const room = getRoom(socket.data.roomId);
    if (!room) return;
    reject(socket, executeDeclineTrade(io, room, socket.data.playerId, tradeId));
  });

  // Proposer cancels their own pending trade.
  socket.on('cancel trade', (tradeId) => {
    const room = getRoom(socket.data.roomId);
    if (!room) return;
    reject(socket, executeCancelTrade(io, room, socket.data.playerId, tradeId));
  });

  // Recipient accepts a pending trade: re-validate both sides, swap assets
  // atomically, and enqueue 10% mortgage-transfer decisions for mortgaged tiles.
  socket.on('accept trade', (tradeId) => {
    const room = getRoom(socket.data.roomId);
    if (!room) return;
    reject(socket, executeAcceptTrade(io, room, socket.data.playerId, tradeId));
  });
}
