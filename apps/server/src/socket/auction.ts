import {
  checkBalance,
  finalizeAuction,
  startAuction,
  transitionAuctionToBidding,
  sendToLog,
} from '../game';
import type { Room } from '../rooms';
import { getRoom } from '../rooms';
import { reject, type AppServer, type AppSocket } from './types';

// Start the next queued Bank auction (e.g. after a player goes bankrupt to the
// Bank), if no auction is currently running and the game is still active.
export const drainAuctionQueue = (io: AppServer, room: Room): boolean => {
  const { boardState } = room.state;
  if (boardState.winner || boardState.auction) return false;
  if (!boardState.auctionQueue || boardState.auctionQueue.length === 0) return false;
  const nextTileID = boardState.auctionQueue.shift()!;
  beginAuction(io, room, nextTileID);
  return true;
};

// Finalise the current auction, clear its countdown, start the next queued
// auction (if any), and broadcast the result.
export const endAuction = (io: AppServer, room: Room): void => {
  if (room.auctionTimer) {
    clearInterval(room.auctionTimer);
    room.auctionTimer = undefined;
  }
  finalizeAuction(room.state, room.pack);
  checkBalance(room.state, false, room.pack, room.decks);
  if (drainAuctionQueue(io, room)) return;
  io.to(room.id).emit('update', room.state);
};

// Complete the preparation phase: either start live bidding with joined players,
// or finalize with no bids if nobody joined.
export const finishAuctionPrep = (io: AppServer, room: Room): void => {
  if (transitionAuctionToBidding(room.state)) {
    io.to(room.id).emit('update', room.state);
  } else {
    endAuction(io, room);
  }
};

// Start an auction for `tileID` and run a one-second countdown that broadcasts
// each tick and resolves the current phase when it reaches zero.
export const beginAuction = (io: AppServer, room: Room, tileID: number): void => {
  startAuction(room.state, tileID, room.pack);
  io.to(room.id).emit('update', room.state);
  room.auctionTimer = setInterval(() => {
    const { auction } = room.state.boardState;
    if (!auction) {
      if (room.auctionTimer) clearInterval(room.auctionTimer);
      room.auctionTimer = undefined;
      return;
    }
    auction.timer -= 1;
    if (auction.timer <= 0) {
      if (auction.phase === 'preparing') {
        finishAuctionPrep(io, room);
      } else {
        endAuction(io, room);
      }
      return;
    }
    io.to(room.id).emit('update', room.state);
  }, 1000);
};

export function registerAuctionHandlers(io: AppServer, socket: AppSocket): void {
  // The current player declined to buy the tile they landed on — auction it.
  socket.on('decline property', () => {
    const room = getRoom(socket.data.roomId);
    if (!room) return;
    const { state } = room;
    const player = state.players[socket.data.playerId];
    if (!player) return;
    if (state.boardState.currentPlayer.id !== socket.data.playerId) { reject(socket, 'rejected.notYourTurn'); return; }
    if (!state.turnInfo.canBuyProp) { reject(socket, 'rejected.cantBuyHere'); return; }
    if (state.boardState.auction) { reject(socket, 'rejected.auctionRunning'); return; }
    beginAuction(io, room, player.currentTile);
  });

  // Opt into the upcoming auction during the preparation phase.
  socket.on('join auction', () => {
    const room = getRoom(socket.data.roomId);
    if (!room) return;
    const { state } = room;
    const { auction } = state.boardState;
    const { playerId } = socket.data;
    const player = state.players[playerId];
    if (!player) return;
    if (!auction) { reject(socket, 'rejected.noAuction'); return; }
    if (auction.phase !== 'preparing') { reject(socket, 'rejected.auctionAlreadyBidding'); return; }
    if (!auction.active.includes(playerId)) { reject(socket, 'rejected.notInAuction'); return; }
    auction.declinedInvite = auction.declinedInvite.filter((id) => id !== playerId);
    if (!auction.joined.includes(playerId)) {
      auction.joined.push(playerId);
    }
    const everyoneResponded = auction.active.every(
      (id) => auction.joined.includes(id) || auction.declinedInvite.includes(id),
    );
    if (everyoneResponded) {
      finishAuctionPrep(io, room);
      return;
    }
    io.to(room.id).emit('update', state);
  });

  // Decline the auction invitation during the preparation phase.
  socket.on('decline auction', () => {
    const room = getRoom(socket.data.roomId);
    if (!room) return;
    const { state } = room;
    const { auction } = state.boardState;
    const { playerId } = socket.data;
    const player = state.players[playerId];
    if (!player) return;
    if (!auction) { reject(socket, 'rejected.noAuction'); return; }
    if (auction.phase !== 'preparing') { reject(socket, 'rejected.auctionAlreadyBidding'); return; }
    if (!auction.active.includes(playerId)) { reject(socket, 'rejected.notInAuction'); return; }
    if (auction.joined.includes(playerId)) return;
    if (!auction.declinedInvite.includes(playerId)) {
      auction.declinedInvite.push(playerId);
    }
    const everyoneResponded = auction.active.every(
      (id) => auction.joined.includes(id) || auction.declinedInvite.includes(id),
    );
    if (everyoneResponded) {
      finishAuctionPrep(io, room);
      return;
    }
    io.to(room.id).emit('update', state);
  });

  // Place a bid in the running auction (any joined, solvent player during 'bidding').
  socket.on('place bid', (amount) => {
    const room = getRoom(socket.data.roomId);
    if (!room) return;
    const { state } = room;
    const { auction } = state.boardState;
    const player = state.players[socket.data.playerId];
    if (!player) return;
    if (!auction) { reject(socket, 'rejected.noAuction'); return; }
    if (auction.phase !== 'bidding') { reject(socket, 'rejected.auctionPreparing'); return; }
    if (!auction.active.includes(socket.data.playerId)) { reject(socket, 'rejected.notInAuction'); return; }
    if (!Number.isFinite(amount)) { reject(socket, 'rejected.badAmount'); return; }
    const bid = Math.floor(amount);
    if (bid <= auction.highestBid) { reject(socket, 'rejected.bidTooLow'); return; }
    if (bid > player.accountBalance) { reject(socket, 'rejected.notEnoughMoney'); return; }
    auction.highestBid = bid;
    auction.highestBidder = socket.data.playerId;
    auction.highestBidderName = player.name;
    auction.passed = [];
    if (auction.timer < 15) auction.timer = 15;
    sendToLog(state, 'log.bid', { name: player.name, price: bid, tile: auction.tileID });
    io.to(room.id).emit('update', state);
  });

  // Decline to bid (for now).
  socket.on('pass bid', () => {
    const room = getRoom(socket.data.roomId);
    if (!room) return;
    const { state } = room;
    const { auction } = state.boardState;
    const player = state.players[socket.data.playerId];
    if (!player) return;
    if (!auction) { reject(socket, 'rejected.noAuction'); return; }
    if (auction.phase !== 'bidding') { reject(socket, 'rejected.auctionPreparing'); return; }
    if (!auction.active.includes(socket.data.playerId)) { reject(socket, 'rejected.notInAuction'); return; }
    if (auction.highestBidder === socket.data.playerId) { reject(socket, 'rejected.youLead'); return; }
    if (!auction.passed.includes(socket.data.playerId)) auction.passed.push(socket.data.playerId);
    sendToLog(state, 'log.passedBid', { name: player.name, tile: auction.tileID });
    const stillToAct = auction.active.filter(
      (id) => id !== auction.highestBidder && !auction.passed.includes(id),
    );
    if (stillToAct.length === 0) {
      endAuction(io, room);
      return;
    }
    io.to(room.id).emit('update', state);
  });
}
