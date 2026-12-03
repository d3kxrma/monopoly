import {
  describe, it, expect, vi, afterEach,
} from 'vitest';
import { deleteRoom, getOrCreateRoom, type Room } from '../rooms';
import { registerTradingHandlers } from './trading';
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

const createdRooms: string[] = [];

afterEach(() => {
  createdRooms.splice(0).forEach(deleteRoom);
});

const setupRoom = (roomId: string): Room => {
  createdRooms.push(roomId);
  const room = getOrCreateRoom(roomId);
  room.state.boardState.gameStarted = true;
  room.state.players = {
    p1: { name: 'Alice', currentTile: 0, color: 'red', accountBalance: 1000, isJail: false, jailRounds: 0, getOutOfJailCards: 1, getOutOfJailCardDecks: ['chance'] },
    p2: { name: 'Bob', currentTile: 0, color: 'blue', accountBalance: 1000, isJail: false, jailRounds: 0, getOutOfJailCards: 0 },
  };
  room.state.boardState.players = ['p1', 'p2'];
  room.state.boardState.currentPlayer = { id: 'p1', hasMoved: false };
  return room;
};

describe('registerTradingHandlers (multi-asset classic trading)', () => {
  it('swaps properties, cash, and jail cards atomically and queues 10% mortgage decision', () => {
    const { io } = makeIo();
    const roomId = 'TRADE-SWAP';
    const room = setupRoom(roomId);
    room.state.boardState.ownedProps[1] = { id: 'p1', color: 'red', houses: 0, mortgaged: false };
    room.state.boardState.ownedProps[5] = { id: 'p2', color: 'blue', houses: 0, mortgaged: true };

    const s1 = makeSocket('p1', roomId);
    const s2 = makeSocket('p2', roomId);
    registerTradingHandlers(io, s1.socket);
    registerTradingHandlers(io, s2.socket);

    s1.handlers['propose trade']({
      toPlayerId: 'p2',
      offer: { properties: [1], cash: 100, jailCards: 1 },
      request: { properties: [5], cash: 0, jailCards: 0 },
    });

    expect(room.state.boardState.pendingTrades).toHaveLength(1);
    const tradeId = room.state.boardState.pendingTrades![0].id;

    s2.handlers['accept trade'](tradeId);

    expect(room.state.boardState.pendingTrades).toHaveLength(0);
    expect(room.state.boardState.ownedProps[1]).toMatchObject({ id: 'p2', color: 'blue' });
    expect(room.state.boardState.ownedProps[5]).toMatchObject({ id: 'p1', color: 'red', mortgaged: true });
    expect(room.state.players.p1.accountBalance).toBe(900);
    expect(room.state.players.p2.accountBalance).toBe(1100);
    expect(room.state.players.p1.getOutOfJailCards).toBe(0);
    expect(room.state.players.p2.getOutOfJailCards).toBe(1);
    expect(room.state.players.p2.getOutOfJailCardDecks).toEqual(['chance']);
    // p1 received mortgaged tile 5 -> must decide lift vs 10% fee
    expect(room.state.boardState.pendingMortgageDecisions).toHaveLength(1);
    expect(room.state.boardState.pendingMortgageDecisions![0]).toMatchObject({ playerId: 'p1', tileID: 5, interest: 10 });
    expect(room.state.boardState.transactions).toEqual(expect.arrayContaining([
      expect.objectContaining({ playerId: 'p1', amount: -100, balanceAfter: 900, reason: 'tx.trade', counterparty: 'Bob' }),
      expect.objectContaining({ playerId: 'p2', amount: 100, balanceAfter: 1100, reason: 'tx.trade', counterparty: 'Alice' }),
    ]));
  });

  it('rejects trading a property when any property in its color group has buildings', () => {
    const { io } = makeIo();
    const roomId = 'TRADE-HOUSES';
    const room = setupRoom(roomId);
    room.state.boardState.ownedProps[1] = { id: 'p1', color: 'red', houses: 1, mortgaged: false };
    room.state.boardState.ownedProps[3] = { id: 'p1', color: 'red', houses: 0, mortgaged: false };

    const s1 = makeSocket('p1', roomId);
    registerTradingHandlers(io, s1.socket);

    s1.handlers['propose trade']({
      toPlayerId: 'p2',
      offer: { properties: [3], cash: 0, jailCards: 0 },
      request: { properties: [], cash: 100, jailCards: 0 },
    });

    expect(s1.emit).toHaveBeenCalledWith('rejected', 'rejected.sellHousesFirst');
    expect(room.state.boardState.pendingTrades).toHaveLength(0);
  });

  it('rejects pure cash-for-nothing trades (no borrowing/lending)', () => {
    const { io } = makeIo();
    const roomId = 'TRADE-LOAN';
    const room = setupRoom(roomId);

    const s1 = makeSocket('p1', roomId);
    registerTradingHandlers(io, s1.socket);

    s1.handlers['propose trade']({
      toPlayerId: 'p2',
      offer: { properties: [], cash: 100, jailCards: 0 },
      request: { properties: [], cash: 0, jailCards: 0 },
    });

    expect(s1.emit).toHaveBeenCalledWith('rejected', 'rejected.tradeNeedsAsset');
    expect(room.state.boardState.pendingTrades).toHaveLength(0);
  });

  it('logs log.monopolyCompleted for both players when a trade completes monopolies on both sides', () => {
    const { io } = makeIo();
    const roomId = 'TRADE-MONOPOLY';
    const room = setupRoom(roomId);
    // Brown group: 1, 3; Dark blue group: 37, 39
    room.state.boardState.ownedProps[1] = { id: 'p1', color: 'red', houses: 0, mortgaged: false };
    room.state.boardState.ownedProps[37] = { id: 'p1', color: 'red', houses: 0, mortgaged: false };
    room.state.boardState.ownedProps[3] = { id: 'p2', color: 'blue', houses: 0, mortgaged: false };
    room.state.boardState.ownedProps[39] = { id: 'p2', color: 'blue', houses: 0, mortgaged: false };

    const s1 = makeSocket('p1', roomId);
    const s2 = makeSocket('p2', roomId);
    registerTradingHandlers(io, s1.socket);
    registerTradingHandlers(io, s2.socket);

    // p1 gives 37 (blue), receives 3 (brown) -> p2 completes blue, p1 completes brown
    s1.handlers['propose trade']({
      toPlayerId: 'p2',
      offer: { properties: [37], cash: 0, jailCards: 0 },
      request: { properties: [3], cash: 0, jailCards: 0 },
    });
    const tradeId = room.state.boardState.pendingTrades![0].id;
    s2.handlers['accept trade'](tradeId);

    const monopolyLogs = room.state.boardState.logs.filter((l) => l.key === 'log.monopolyCompleted');
    expect(monopolyLogs).toHaveLength(2);
    expect(monopolyLogs.map((l) => l.params)).toEqual([
      { name: 'Bob', color: 'blue' },
      { name: 'Alice', color: 'brown' },
    ]);
  });
});
