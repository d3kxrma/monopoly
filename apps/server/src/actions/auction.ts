import {
  checkBalance,
  finalizeAuction,
  startAuction,
  transitionAuctionToBidding,
  sendToLog,
} from '../game';
import type { Room } from '../rooms';
import type { AppServer } from '../socket/types';
import { broadcastRoomUpdate } from './broadcast';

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
  broadcastRoomUpdate(io, room);
};

// Complete the preparation phase: either start live bidding with joined players,
// or finalize with no bids if nobody joined.
export const finishAuctionPrep = (io: AppServer, room: Room): void => {
  if (transitionAuctionToBidding(room.state)) {
    broadcastRoomUpdate(io, room);
  } else {
    endAuction(io, room);
  }
};

// Start an auction for `tileID` and run a one-second countdown that broadcasts
// each tick and resolves the current phase when it reaches zero.
export const beginAuction = (io: AppServer, room: Room, tileID: number): void => {
  startAuction(room.state, tileID, room.pack);
  broadcastRoomUpdate(io, room);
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

// The current player declined to buy the tile they landed on — auction it.
export const executeDeclineProperty = (
  io: AppServer,
  room: Room,
  playerId: string,
): string | undefined => {
  const { state } = room;
  const player = state.players[playerId];
  if (!player) return undefined;
  if (state.boardState.currentPlayer.id !== playerId) return 'rejected.notYourTurn';
  if (!state.turnInfo.canBuyProp) return 'rejected.cantBuyHere';
  if (state.boardState.auction) return 'rejected.auctionRunning';
  beginAuction(io, room, player.currentTile);
  return undefined;
};

// Opt into the upcoming auction during the preparation phase.
export const executeJoinAuction = (
  io: AppServer,
  room: Room,
  playerId: string,
): string | undefined => {
  const { state } = room;
  const { auction } = state.boardState;
  const player = state.players[playerId];
  if (!player) return undefined;
  if (!auction) return 'rejected.noAuction';
  if (auction.phase !== 'preparing') return 'rejected.auctionAlreadyBidding';
  if (!auction.active.includes(playerId)) return 'rejected.notInAuction';
  auction.declinedInvite = auction.declinedInvite.filter((id) => id !== playerId);
  if (!auction.joined.includes(playerId)) {
    auction.joined.push(playerId);
  }
  const everyoneResponded = auction.active.every(
    (id) => auction.joined.includes(id) || auction.declinedInvite.includes(id),
  );
  if (everyoneResponded) {
    finishAuctionPrep(io, room);
    return undefined;
  }
  broadcastRoomUpdate(io, room);
  return undefined;
};

// Decline the auction invitation during the preparation phase.
export const executeDeclineAuction = (
  io: AppServer,
  room: Room,
  playerId: string,
): string | undefined => {
  const { state } = room;
  const { auction } = state.boardState;
  const player = state.players[playerId];
  if (!player) return undefined;
  if (!auction) return 'rejected.noAuction';
  if (auction.phase !== 'preparing') return 'rejected.auctionAlreadyBidding';
  if (!auction.active.includes(playerId)) return 'rejected.notInAuction';
  if (auction.joined.includes(playerId)) return undefined;
  if (!auction.declinedInvite.includes(playerId)) {
    auction.declinedInvite.push(playerId);
  }
  const everyoneResponded = auction.active.every(
    (id) => auction.joined.includes(id) || auction.declinedInvite.includes(id),
  );
  if (everyoneResponded) {
    finishAuctionPrep(io, room);
    return undefined;
  }
  broadcastRoomUpdate(io, room);
  return undefined;
};

// Place a bid in the running auction (any joined, solvent player during 'bidding').
export const executePlaceBid = (
  io: AppServer,
  room: Room,
  playerId: string,
  amount: number,
): string | undefined => {
  const { state } = room;
  const { auction } = state.boardState;
  const player = state.players[playerId];
  if (!player) return undefined;
  if (!auction) return 'rejected.noAuction';
  if (auction.phase !== 'bidding') return 'rejected.auctionPreparing';
  if (!auction.active.includes(playerId)) return 'rejected.notInAuction';
  if (!Number.isFinite(amount)) return 'rejected.badAmount';
  const bid = Math.floor(amount);
  if (bid <= auction.highestBid) return 'rejected.bidTooLow';
  if (bid > player.accountBalance) return 'rejected.notEnoughMoney';
  auction.highestBid = bid;
  auction.highestBidder = playerId;
  auction.highestBidderName = player.name;
  auction.passed = [];
  if (auction.timer < 15) auction.timer = 15;
  sendToLog(state, 'log.bid', { name: player.name, price: bid, tile: auction.tileID });
  if (auction.active.every((id) => id === playerId)) {
    endAuction(io, room);
    return undefined;
  }
  broadcastRoomUpdate(io, room);
  return undefined;
};

// Decline to bid (for now). Pass `silent = true` when a bot re-passes after
// already dropping out of this auction so the log isn't spammed on every bid.
export const executePassBid = (
  io: AppServer,
  room: Room,
  playerId: string,
  silent = false,
): string | undefined => {
  const { state } = room;
  const { auction } = state.boardState;
  const player = state.players[playerId];
  if (!player) return undefined;
  if (!auction) return 'rejected.noAuction';
  if (auction.phase !== 'bidding') return 'rejected.auctionPreparing';
  if (!auction.active.includes(playerId)) return 'rejected.notInAuction';
  if (auction.highestBidder === playerId) return 'rejected.youLead';
  if (!auction.passed.includes(playerId)) auction.passed.push(playerId);
  if (!silent) {
    sendToLog(state, 'log.passedBid', { name: player.name, tile: auction.tileID });
  }
  const stillToAct = auction.active.filter(
    (id) => id !== auction.highestBidder && !auction.passed.includes(id),
  );
  if (stillToAct.length === 0) {
    endAuction(io, room);
    return undefined;
  }
  broadcastRoomUpdate(io, room);
  return undefined;
};
