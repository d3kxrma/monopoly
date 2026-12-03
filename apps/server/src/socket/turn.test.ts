import {
  describe, it, expect, vi, afterEach,
} from 'vitest';
import { deleteRoom, getOrCreateRoom, type Room } from '../rooms';
import { registerTurnHandlers } from './turn';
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

describe('registerTurnHandlers (restart lobby)', () => {
  it('resets a finished game back to lobby for the host and restores finished players', () => {
    const { io, roomEmit } = makeIo();
    const roomId = 'TEST-RESTART-HOST';
    const room = getOrCreateRoom(roomId);
    createdRooms.push(room);

    room.state.boardState.gameStarted = true;
    room.state.boardState.winner = { name: 'Alice', color: 'red', avatar: '/avatars/r/a' };
    room.state.players = {
      p1: {
        name: 'Alice',
        currentTile: 14,
        color: 'red',
        accountBalance: 2450,
        isJail: true,
        jailRounds: 2,
        getOutOfJailCards: 1,
        avatar: '/avatars/r/a',
      },
    };
    room.state.boardState.players = ['p1'];
    room.state.boardState.finishedPlayers = {
      p2: { name: 'Bob', color: 'blue', avatar: '/avatars/r/b' },
    };
    room.state.boardState.ownedProps[1] = { id: 'p1', color: 'red', houses: 3, mortgaged: false };
    room.state.boardState.pendingDebts = [{ debtorId: 'p1', creditorId: 'bank', amount: 100, reason: 'tax' }];
    room.tokens.set('tok-1', 'p1');
    room.tokens.set('tok-2', 'p2');
    room.auctionTimer = setInterval(() => {}, 10_000);
    const prevDecks = room.decks;

    const s1 = makeSocket('p1', roomId);
    registerTurnHandlers(io, s1.socket);

    s1.handlers['restart lobby']();

    expect(room.auctionTimer).toBeUndefined();
    expect(room.decks).not.toBe(prevDecks);
    expect(room.state.boardState.gameStarted).toBe(false);
    expect(room.state.boardState.gameStartedAt).toBeUndefined();
    expect(room.state.boardState.gameEndedAt).toBeUndefined();
    expect(room.state.boardState.winner).toBeNull();
    expect(room.state.boardState.ownedProps).toEqual({});
    expect(room.state.boardState.pendingDebts).toEqual([]);
    expect(room.state.boardState.finishedPlayers).toEqual({});
    expect(room.state.boardState.players).toEqual(['p1', 'p2']);
    expect(room.state.players.p1).toMatchObject({
      name: 'Alice',
      color: 'red',
      avatar: '/avatars/r/a',
      accountBalance: 1500,
      currentTile: 0,
      isJail: false,
      jailRounds: 0,
      getOutOfJailCards: 0,
    });
    expect(room.state.players.p2).toMatchObject({
      name: 'Bob',
      color: 'blue',
      avatar: '/avatars/r/b',
      accountBalance: 1500,
      currentTile: 0,
      isJail: false,
      jailRounds: 0,
      getOutOfJailCards: 0,
    });
    expect(room.tokens.get('tok-1')).toBe('p1');
    expect(room.tokens.get('tok-2')).toBe('p2');
    expect(room.state.boardState.logs.some((l) => l.key === 'log.lobbyRestarted')).toBe(true);
    expect(roomEmit).toHaveBeenCalledWith('update', room.state);

    // Host can immediately start a fresh game with both restored players.
    const decksBeforeStart = room.decks;
    s1.handlers['start game']();
    expect(room.state.boardState.gameStarted).toBe(true);
    expect(typeof room.state.boardState.gameStartedAt).toBe('number');
    expect(room.state.boardState.gameEndedAt).toBeUndefined();
    expect(room.decks).not.toBe(decksBeforeStart);
    expect(room.decks.chance).toHaveLength(room.pack.chanceCards.length);
    expect(room.decks.chest).toHaveLength(room.pack.chestCards.length);

    // Declaring bankruptcy ends the game and records gameEndedAt.
    const activeId = room.state.boardState.currentPlayer.id;
    const loserSocket = activeId === 'p1' ? s1 : makeSocket('p2', roomId);
    if (activeId !== 'p1') registerTurnHandlers(io, loserSocket.socket);
    loserSocket.handlers['declare bankruptcy']();
    expect(room.state.boardState.winner).not.toBeNull();
    expect(typeof room.state.boardState.gameEndedAt).toBe('number');
    expect(room.state.boardState.gameEndedAt!).toBeGreaterThanOrEqual(room.state.boardState.gameStartedAt!);
  });

  it('rejects restart lobby from a non-host player', () => {
    const { io } = makeIo();
    const roomId = 'TEST-RESTART-NONHOST';
    const room = getOrCreateRoom(roomId);
    createdRooms.push(room);

    room.state.boardState.gameStarted = true;
    room.state.boardState.winner = { name: 'Alice', color: 'red' };
    room.state.players = {
      p1: { name: 'Alice', currentTile: 5, color: 'red', accountBalance: 2000, isJail: false, jailRounds: 0, getOutOfJailCards: 0 },
    };
    room.state.boardState.players = ['p1'];
    room.state.boardState.finishedPlayers = {
      p2: { name: 'Bob', color: 'blue' },
    };

    const s2 = makeSocket('p2', roomId);
    registerTurnHandlers(io, s2.socket);

    s2.handlers['restart lobby']();

    expect(s2.emit).toHaveBeenCalledWith('rejected', 'rejected.hostOnly');
    expect(room.state.boardState.gameStarted).toBe(true);
    expect(room.state.boardState.winner).not.toBeNull();
  });

  it('preserves permanent bot flags and clears botTakeover, botTimers, botMemory, and botWaitUntil on restart lobby', () => {
    const { io } = makeIo();
    const roomId = 'TEST-RESTART-BOTS';
    const room = getOrCreateRoom(roomId);
    createdRooms.push(room);

    room.state.boardState.gameStarted = true;
    room.state.boardState.hostId = 'p1';
    room.state.boardState.winner = { name: 'Bot Alex', color: 'blue', isBot: true, botDifficulty: 'hard' };
    room.state.players = {
      'bot-1': {
        name: 'Bot Alex',
        currentTile: 10,
        color: 'blue',
        accountBalance: 3000,
        isJail: false,
        jailRounds: 0,
        getOutOfJailCards: 0,
        isBot: true,
        botDifficulty: 'hard',
      },
      p1: {
        name: 'Alice',
        currentTile: 5,
        color: 'red',
        accountBalance: 200,
        isJail: false,
        jailRounds: 0,
        getOutOfJailCards: 0,
        botTakeover: true,
        botDifficulty: 'medium',
      },
    };
    room.state.boardState.players = ['bot-1', 'p1'];
    room.state.boardState.finishedPlayers = {
      'bot-2': { name: 'Bot Vika', color: 'green', isBot: true, botDifficulty: 'easy' },
    };
    room.botWaitUntil = Date.now() + 10_000;
    room.botTimers.set('bot-1', setTimeout(() => {}, 60_000));
    room.botMemory.set('bot-1', {
      turnsPlayed: 5,
      lastTradeTurnByTarget: new Map(),
      rejectedTradePairs: new Map(),
    });

    const s1 = makeSocket('p1', roomId);
    registerTurnHandlers(io, s1.socket);
    s1.handlers['restart lobby']();

    expect(room.botTimers.size).toBe(0);
    expect(room.botMemory.size).toBe(0);
    expect(room.botWaitUntil).toBe(0);
    expect(room.state.boardState.hostId).toBe('p1');
    expect(room.state.players['bot-1']).toMatchObject({ isBot: true, botDifficulty: 'hard' });
    expect(room.state.players['bot-2']).toMatchObject({ isBot: true, botDifficulty: 'easy' });
    expect(room.state.players.p1.isBot).toBeUndefined();
    expect(room.state.players.p1.botTakeover).toBeUndefined();
    expect(room.state.players.p1.botDifficulty).toBeUndefined();
  });
});

describe('registerTurnHandlers (two-step card draw and apply)', () => {
  it('reveals the drawn card text first and applies its effect only after accept', () => {
    const { io, roomEmit } = makeIo();
    const roomId = 'TEST-TWO-STEP-CARD';
    const room = getOrCreateRoom(roomId);
    createdRooms.push(room);

    room.state.boardState.gameStarted = true;
    room.state.players = {
      p1: {
        name: 'Alice',
        currentTile: 7,
        color: 'red',
        accountBalance: 1500,
        isJail: false,
        jailRounds: 0,
        getOutOfJailCards: 0,
      },
      p2: {
        name: 'Bob',
        currentTile: 0,
        color: 'blue',
        accountBalance: 1500,
        isJail: false,
        jailRounds: 0,
        getOutOfJailCards: 0,
      },
    };
    room.state.boardState.players = ['p1', 'p2'];
    room.state.boardState.currentPlayer = { id: 'p1', hasMoved: true };
    room.state.turnInfo = {
      pendingCardDraw: { playerId: 'p1', deckType: 'chance' },
    };
    room.decks.chance = [{ id: 'card.testReward', message: 'card.testReward', reward: 150 }];

    const s1 = makeSocket('p1', roomId);
    const s2 = makeSocket('p2', roomId);
    registerTurnHandlers(io, s1.socket);
    registerTurnHandlers(io, s2.socket);

    // Step 1: draw card -> exposes card in pendingCardApply without mutating balance or turn.
    s1.handlers['draw card']();
    expect(room.state.turnInfo.pendingCardDraw).toBeUndefined();
    expect(room.state.turnInfo.pendingCardApply).toEqual({
      playerId: 'p1',
      deckType: 'chance',
      card: { id: 'card.testReward', message: 'card.testReward', reward: 150 },
    });
    expect(room.state.players.p1.accountBalance).toBe(1500);
    expect(room.state.boardState.currentPlayer.id).toBe('p1');
    expect(roomEmit).toHaveBeenCalledWith('update', room.state);

    // Rolling dice or applying as another player is rejected while pendingCardApply is active.
    s1.handlers['roll dice']();
    expect(s1.emit).toHaveBeenCalledWith('rejected', 'rejected.resolvePending');
    s2.handlers['apply card']();
    expect(s2.emit).toHaveBeenCalledWith('rejected', 'rejected.notYourTurn');
    expect(room.state.players.p1.accountBalance).toBe(1500);

    // Step 2: active player accepts -> applies reward, clears pendingCardApply, advances turn.
    s1.handlers['apply card']();
    expect(room.state.turnInfo.pendingCardApply).toBeUndefined();
    expect(room.state.players.p1.accountBalance).toBe(1650);
    expect(room.state.boardState.currentPlayer.id).toBe('p2');
    expect(room.state.boardState.logs.some((l) => l.key === 'log.card')).toBe(true);
  });
});
