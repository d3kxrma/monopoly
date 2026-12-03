import {
  describe, it, expect, vi, afterEach,
} from 'vitest';
import { deleteRoom, getOrCreateRoom, getRoom } from '../rooms';
import { checkOfflineRooms } from './offline';
import type { AppServer } from './types';

const createdRooms: string[] = [];

const makeIo = () => {
  const roomEmit = vi.fn();
  const io = {
    to: vi.fn(() => ({ emit: roomEmit })),
    sockets: { adapter: { rooms: new Map([['TEST-OFFLINE', new Set(['s1'])]]) } },
  } as unknown as AppServer;
  return { io, roomEmit };
};

const setupRoom = (roomId: string) => {
  createdRooms.push(roomId);
  const room = getOrCreateRoom(roomId);
  room.state.boardState.gameStarted = true;
  room.state.players = {
    p1: {
      name: 'Марічка',
      currentTile: 0,
      color: 'red',
      accountBalance: 1500,
      isJail: false,
      jailRounds: 0,
      getOutOfJailCards: 0,
    },
    p2: {
      name: 'Олег',
      currentTile: 0,
      color: 'blue',
      accountBalance: 1500,
      isJail: false,
      jailRounds: 0,
      getOutOfJailCards: 0,
    },
    p3: {
      name: 'Іван',
      currentTile: 0,
      color: 'green',
      accountBalance: 1500,
      isJail: false,
      jailRounds: 0,
      getOutOfJailCards: 0,
    },
  };
  room.state.boardState.players = ['p1', 'p2', 'p3'];
  room.state.boardState.currentPlayer = { id: 'p1', hasMoved: false };
  return room;
};

afterEach(() => {
  while (createdRooms.length > 0) {
    const id = createdRooms.pop();
    if (id) deleteRoom(id);
  }
});

describe('checkOfflineRooms', () => {
  it('waits 1 minute before passing the turn from an offline player', () => {
    const { io, roomEmit } = makeIo();
    const room = setupRoom('TEST-OFFLINE-SKIP');

    // Offline for 30 seconds -> still wait
    room.state.players.p1.disconnectedAt = Date.now() - 30 * 1000;
    checkOfflineRooms(io);
    expect(room.state.boardState.currentPlayer.id).toBe('p1');
    expect(roomEmit).not.toHaveBeenCalled();

    // Offline for >1 minute -> turn passes to p2
    room.state.players.p1.disconnectedAt = Date.now() - 61 * 1000;
    checkOfflineRooms(io);
    expect(room.state.boardState.currentPlayer.id).toBe('p2');
    expect(room.state.players.p1).toBeDefined();
    expect(roomEmit).toHaveBeenCalledTimes(1);
  });

  it('disqualifies a player offline for >5 minutes and frees their property', () => {
    const { io, roomEmit } = makeIo();
    const room = setupRoom('TEST-OFFLINE-DQ');

    room.state.boardState.ownedProps[1] = {
      id: 'p1', color: 'red', houses: 2, mortgaged: false,
    };
    room.state.boardState.pendingTrades = [{
      id: 't1',
      fromPlayerId: 'p2',
      fromPlayerName: 'Богдан',
      toPlayerId: 'p1',
      toPlayerName: 'Марічка',
      offer: { properties: [], cash: 90, jailCards: 0 },
      request: { properties: [1], cash: 0, jailCards: 0 },
      expiresAt: Date.now() + 60_000,
    }];
    room.state.players.p1.disconnectedAt = Date.now() - (5 * 60 + 1) * 1000;

    checkOfflineRooms(io);

    expect(room.state.players.p1).toBeUndefined();
    expect(room.state.boardState.finishedPlayers.p1?.name).toBe('Марічка');
    expect(room.state.boardState.ownedProps[1]).toBeUndefined();
    expect(room.state.boardState.pendingTrades).toHaveLength(0);
    expect(room.state.boardState.currentPlayer.id).toBe('p2');
    expect(room.state.boardState.logs.some((l) => l.key === 'log.disqualified')).toBe(true);
    expect(roomEmit).toHaveBeenCalledTimes(1);
  });

  it('declares the last remaining online player winner when the other is disqualified', () => {
    const { io } = makeIo();
    const room = setupRoom('TEST-OFFLINE-WIN');
    delete room.state.players.p3;
    room.state.boardState.players = ['p1', 'p2'];
    room.state.players.p1.disconnectedAt = Date.now() - (5 * 60 + 1) * 1000;

    checkOfflineRooms(io);

    expect(room.state.players.p1).toBeUndefined();
    expect(room.state.boardState.winner?.name).toBe('Олег');
  });

  it('does not skip or disqualify when every player in the room is offline', () => {
    const { io, roomEmit } = makeIo();
    const room = setupRoom('TEST-OFFLINE-ALL');
    const sixMinAgo = Date.now() - 6 * 60 * 1000;
    room.state.players.p1.disconnectedAt = sixMinAgo;
    room.state.players.p2.disconnectedAt = sixMinAgo;
    room.state.players.p3.disconnectedAt = sixMinAgo;

    checkOfflineRooms(io);

    expect(Object.keys(room.state.players)).toEqual(['p1', 'p2', 'p3']);
    expect(room.state.boardState.currentPlayer.id).toBe('p1');
    expect(roomEmit).not.toHaveBeenCalled();
  });

  it('deletes a finished room immediately during sweep when no sockets remain', () => {
    const { io } = makeIo();
    const roomId = 'TEST-FINISHED-EMPTY';
    const room = setupRoom(roomId);
    room.state.boardState.winner = { name: 'Марічка', color: 'red' };
    room.auctionTimer = setInterval(() => {}, 10_000);

    checkOfflineRooms(io);

    expect(getRoom(roomId)).toBeUndefined();
    expect(room.auctionTimer).toBeUndefined();
  });

  it('keeps an unfinished room alive when all players are offline for less than 60 minutes', () => {
    const { io } = makeIo();
    const roomId = 'TEST-UNFINISHED-WAIT';
    const room = setupRoom(roomId);
    const tenMinAgo = Date.now() - 10 * 60 * 1000;
    room.state.players.p1.disconnectedAt = tenMinAgo;
    room.state.players.p2.disconnectedAt = tenMinAgo;
    room.state.players.p3.disconnectedAt = tenMinAgo;

    checkOfflineRooms(io);

    expect(getRoom(roomId)).toBeDefined();
  });

  it('auto-resolves pendingCardDraw for an offline player so the game cannot stall', () => {
    const { io, roomEmit } = makeIo();
    const roomId = 'TEST-OFFLINE-CARD-DRAW';
    const room = setupRoom(roomId);
    room.state.players.p1.currentTile = 7;
    room.state.players.p1.disconnectedAt = Date.now() - 61 * 1000;
    room.state.turnInfo.pendingCardDraw = { playerId: 'p1', deckType: 'chance' };
    room.decks.chance = [{ message: 'Auto draw bonus', reward: 50 }];

    checkOfflineRooms(io);

    expect(room.state.turnInfo.pendingCardDraw).toBeUndefined();
    expect(room.state.players.p1.accountBalance).toBe(1550);
    expect(room.state.boardState.currentPlayer.id).toBe('p2');
    expect(roomEmit).toHaveBeenCalled();
  });
});
