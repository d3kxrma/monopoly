import {
  describe, it, expect, vi, afterEach,
} from 'vitest';
import { deleteRoom, getOrCreateRoom, type Room } from '../rooms';
import { startAuction } from '../game';
import { registerAuctionHandlers } from './auction';
import type { AppServer, AppSocket } from './types';

type Handler = (...args: unknown[]) => void;

const makeIo = () => {
  const roomEmit = vi.fn();
  const io = {
    to: vi.fn(() => ({ emit: roomEmit })),
  } as unknown as AppServer;
  return { io, roomEmit };
};

const makeSocket = (playerId: string, roomId: string) => {
  const handlers: Record<string, Handler> = {};
  const emit = vi.fn();
  const socket = {
    id: playerId,
    data: { roomId, playerId },
    emit,
    on: (event: string, fn: Handler) => { handlers[event] = fn; },
  } as unknown as AppSocket;
  return { socket, handlers, emit };
};

const createdRooms: Room[] = [];

afterEach(() => {
  createdRooms.splice(0).forEach((room) => {
    if (room.auctionTimer) {
      clearInterval(room.auctionTimer);
      room.auctionTimer = undefined;
    }
    deleteRoom(room.id);
  });
});

const setupAuctionRoom = (roomId: string, balances: { p1: number; p2: number } = { p1: 500, p2: 500 }): Room => {
  const room = getOrCreateRoom(roomId);
  createdRooms.push(room);
  room.state.boardState.gameStarted = true;
  room.state.players = {
    p1: { name: 'Alice', currentTile: 1, color: 'red', accountBalance: balances.p1, isJail: false, jailRounds: 0, getOutOfJailCards: 0 },
    p2: { name: 'Bob', currentTile: 0, color: 'blue', accountBalance: balances.p2, isJail: false, jailRounds: 0, getOutOfJailCards: 0 },
  };
  room.state.boardState.players = ['p1', 'p2'];
  room.state.boardState.currentPlayer = { id: 'p1', hasMoved: true };
  startAuction(room.state, 1, room.pack);
  return room;
};

describe('registerAuctionHandlers (quick incremental bids)', () => {
  it('accepts incremental +10, +20, +50 bids above highestBid and clears passed list', () => {
    const { io, roomEmit } = makeIo();
    const roomId = 'AUCTION-QUICK-BIDS';
    const room = setupAuctionRoom(roomId);

    const s1 = makeSocket('p1', roomId);
    const s2 = makeSocket('p2', roomId);
    registerAuctionHandlers(io, s1.socket);
    registerAuctionHandlers(io, s2.socket);

    const auction = room.state.boardState.auction!;
    expect(auction.highestBid).toBe(0);

    // +10 opening bid
    s1.handlers['place bid'](auction.highestBid + 10);
    expect(auction.highestBid).toBe(10);
    expect(auction.highestBidder).toBe('p1');
    expect(auction.highestBidderName).toBe('Alice');

    // +20 counter-bid
    s2.handlers['place bid'](auction.highestBid + 20);
    expect(auction.highestBid).toBe(30);
    expect(auction.highestBidder).toBe('p2');
    expect(auction.highestBidderName).toBe('Bob');

    // +50 counter-bid
    s1.handlers['place bid'](auction.highestBid + 50);
    expect(auction.highestBid).toBe(80);
    expect(auction.highestBidder).toBe('p1');
    expect(auction.passed).toEqual([]);
    expect(roomEmit).toHaveBeenCalledTimes(3);
  });

  it('extends timer to 15s when a bid arrives with less than 15s left', () => {
    const { io } = makeIo();
    const roomId = 'AUCTION-TIMER-EXTEND';
    const room = setupAuctionRoom(roomId);

    const s1 = makeSocket('p1', roomId);
    const s2 = makeSocket('p2', roomId);
    registerAuctionHandlers(io, s1.socket);
    registerAuctionHandlers(io, s2.socket);

    const auction = room.state.boardState.auction!;
    auction.timer = 25;
    s1.handlers['place bid'](auction.highestBid + 10);
    expect(auction.timer).toBe(25);

    auction.timer = 6;
    s2.handlers['place bid'](auction.highestBid + 20);
    expect(auction.timer).toBe(15);
  });

  it('rejects a bid that exceeds the player balance', () => {
    const { io } = makeIo();
    const roomId = 'AUCTION-OVER-BALANCE';
    const room = setupAuctionRoom(roomId, { p1: 500, p2: 40 });

    const s1 = makeSocket('p1', roomId);
    const s2 = makeSocket('p2', roomId);
    registerAuctionHandlers(io, s1.socket);
    registerAuctionHandlers(io, s2.socket);

    const auction = room.state.boardState.auction!;
    s1.handlers['place bid'](auction.highestBid + 20); // highestBid = 20

    // p2 tries +50 -> 70 > 40 balance
    s2.handlers['place bid'](auction.highestBid + 50);
    expect(s2.emit).toHaveBeenCalledWith('rejected', 'rejected.notEnoughMoney');
    expect(auction.highestBid).toBe(20);
    expect(auction.highestBidder).toBe('p1');
  });
});
