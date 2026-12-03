import {
  describe, it, expect, vi, afterEach,
} from 'vitest';
import {
  cancelBotTimer,
  deleteRoom,
  getOrCreateRoom,
  resetRoomForLobby,
  type Room,
} from '../rooms';
import type { AppServer } from '../socket/types';
import { broadcastRoomUpdate } from '../actions/broadcast';
import { executeCancelTrade, executeProposeTrade } from '../actions/trading';
import { BOT_CONFIGS } from './config';
import {
  MAX_BOT_ACTIONS_PER_TURN,
  resetBotLoopCounter,
  scheduleBotReactions,
  setBotSchedulerHooks,
} from './scheduler';
import { CARD_FLIP_MS, estimateMoveAnimationMs } from './timing';

const makeIo = (roomId: string, connectedCount = 1) => {
  const roomEmit = vi.fn();
  const rooms = new Map<string, Set<string>>();
  if (connectedCount > 0) {
    rooms.set(roomId, new Set(Array.from({ length: connectedCount }, (_, i) => `sock-${i}`)));
  }
  const io = {
    to: vi.fn(() => ({ emit: roomEmit })),
    sockets: { adapter: { rooms } },
  } as unknown as AppServer;
  return { io, roomEmit, rooms };
};

const createdRooms: Room[] = [];

const createHumanAndBotRoom = (roomId: string): Room => {
  const room = getOrCreateRoom(roomId);
  createdRooms.push(room);
  room.state.boardState.gameStarted = true;
  room.state.players = {
    'human-1': {
      name: 'Alice',
      currentTile: 0,
      color: 'red',
      accountBalance: 1500,
      isJail: false,
      jailRounds: 0,
      getOutOfJailCards: 0,
    },
    'bot-1': {
      name: 'Bot Alex',
      currentTile: 0,
      color: 'blue',
      accountBalance: 1500,
      isJail: false,
      jailRounds: 0,
      getOutOfJailCards: 0,
      isBot: true,
      botDifficulty: 'medium',
    },
  };
  room.state.boardState.players = ['human-1', 'bot-1'];
  room.state.boardState.currentPlayer = { id: 'bot-1', hasMoved: false };
  return room;
};

afterEach(() => {
  vi.useRealTimers();
  setBotSchedulerHooks({});
  createdRooms.splice(0).forEach((room) => {
    resetBotLoopCounter(room);
    deleteRoom(room.id);
  });
});

describe('BotScheduler', () => {
  it('waits for human token walk animation plus think delay before the bot rolls', () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-01-01T00:00:00.000Z'));

    const roomId = 'SCHED-WALK';
    const { io } = makeIo(roomId, 1);
    const room = createHumanAndBotRoom(roomId);

    // Simulate human having just rolled 8 and passing turn to bot-1.
    const walkAnimMs = estimateMoveAnimationMs(8, false); // 4400 ms
    broadcastRoomUpdate(io, room, walkAnimMs);

    // After 2 seconds, animation is still running -> bot must NOT have rolled yet.
    vi.advanceTimersByTime(2000);
    expect(room.state.boardState.currentPlayer.id).toBe('bot-1');
    expect(room.state.boardState.currentPlayer.hasMoved).toBe(false);
    expect(room.state.boardState.diceValue).toEqual({ dice1: 0, dice2: 0 });

    // After walkAnimMs + max thinkDelay, the bot has rolled.
    vi.advanceTimersByTime(walkAnimMs + BOT_CONFIGS.medium.thinkDelayMaxMs);
    expect(room.state.boardState.diceValue.dice1).toBeGreaterThanOrEqual(1);
    expect(room.state.boardState.diceValue.dice2).toBeGreaterThanOrEqual(1);
  });

  it('pauses for card flip + cardReadDelayMs between drawing and applying a card', () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-01-01T00:00:00.000Z'));

    const roomId = 'SCHED-CARD';
    const { io } = makeIo(roomId, 1);
    const room = createHumanAndBotRoom(roomId);

    room.state.players['bot-1'].currentTile = 7;
    room.state.boardState.currentPlayer = { id: 'bot-1', hasMoved: true };
    room.state.turnInfo.pendingCardApply = {
      playerId: 'bot-1',
      deckType: 'chance',
      card: { message: 'bank_dividend', reward: 50 },
    };

    broadcastRoomUpdate(io, room, CARD_FLIP_MS);

    // 1.5s is shorter than CARD_FLIP_MS (600) + cardReadDelayMs (2000) -> card still displayed.
    vi.advanceTimersByTime(1500);
    expect(room.state.turnInfo.pendingCardApply).toBeDefined();

    // After 2.6s+, the bot applies the card and receives the $50 reward.
    vi.advanceTimersByTime(1500);
    expect(room.state.turnInfo.pendingCardApply).toBeUndefined();
    expect(room.state.players['bot-1'].accountBalance).toBe(1550);
  });

  it('does not fire pending timers after deleteRoom', () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-01-01T00:00:00.000Z'));

    const roomId = 'SCHED-DELETE';
    const { io, roomEmit } = makeIo(roomId, 1);
    const room = createHumanAndBotRoom(roomId);

    broadcastRoomUpdate(io, room, 500);
    expect(room.botTimers.size).toBe(1);
    roomEmit.mockClear();

    deleteRoom(roomId);
    expect(room.botTimers.size).toBe(0);

    vi.advanceTimersByTime(10_000);
    expect(roomEmit).not.toHaveBeenCalled();
  });

  it('does not fire pending timers after resetRoomForLobby', () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-01-01T00:00:00.000Z'));

    const roomId = 'SCHED-RESET';
    const { io, roomEmit } = makeIo(roomId, 1);
    const room = createHumanAndBotRoom(roomId);

    broadcastRoomUpdate(io, room, 500);
    expect(room.botTimers.size).toBe(1);
    roomEmit.mockClear();

    resetRoomForLobby(room);
    expect(room.botTimers.size).toBe(0);

    vi.advanceTimersByTime(10_000);
    expect(roomEmit).not.toHaveBeenCalled();
    expect(room.state.boardState.gameStarted).toBe(false);
  });

  it('does not fire pending timers after offline human reconnects and clears botTakeover', () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-01-01T00:00:00.000Z'));

    const roomId = 'SCHED-RECONNECT';
    const { io, roomEmit } = makeIo(roomId, 1);
    const room = createHumanAndBotRoom(roomId);

    // Human-1 is offline with botTakeover enabled and it is their turn.
    room.state.players['human-1'].disconnectedAt = Date.now() - 5000;
    room.state.players['human-1'].botTakeover = true;
    room.state.boardState.currentPlayer = { id: 'human-1', hasMoved: false };

    broadcastRoomUpdate(io, room, 500);
    expect(room.botTimers.has('human-1')).toBe(true);
    roomEmit.mockClear();

    // Simulate reconnect: clear disconnectedAt & botTakeover, cancel timer.
    delete room.state.players['human-1'].disconnectedAt;
    delete room.state.players['human-1'].botTakeover;
    cancelBotTimer(room, 'human-1');

    vi.advanceTimersByTime(10_000);
    expect(roomEmit).not.toHaveBeenCalled();
    expect(room.state.boardState.currentPlayer.hasMoved).toBe(false);
  });

  it('skips stale trade reaction if human cancels the trade before the bot timer fires', () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-01-01T00:00:00.000Z'));

    const roomId = 'SCHED-TRADE-CANCEL';
    const { io } = makeIo(roomId, 1);
    const room = createHumanAndBotRoom(roomId);

    // Keep current turn on human-1 so bot-1 only reacts to the incoming trade.
    room.state.boardState.currentPlayer = { id: 'human-1', hasMoved: false };
    room.state.boardState.ownedProps[1] = {
      id: 'human-1', color: 'red', houses: 0, mortgaged: false,
    };
    room.state.boardState.ownedProps[3] = {
      id: 'bot-1', color: 'blue', houses: 0, mortgaged: false,
    };

    const onIncomingTrade = vi.fn(() => true);
    setBotSchedulerHooks({ onIncomingTrade });

    const proposeErr = executeProposeTrade(io, room, 'human-1', {
      toPlayerId: 'bot-1',
      offer: { properties: [1], cash: 0, jailCards: 0 },
      request: { properties: [3], cash: 0, jailCards: 0 },
    });
    expect(proposeErr).toBeUndefined();
    expect(room.botTimers.has('bot-1')).toBe(true);

    // Human cancels the trade before the bot's reaction timer fires.
    const tradeId = room.state.boardState.pendingTrades![0].id;
    expect(executeCancelTrade(io, room, 'human-1', tradeId)).toBeUndefined();

    vi.advanceTimersByTime(10_000);
    expect(onIncomingTrade).not.toHaveBeenCalled();
    // Ownership unchanged.
    expect(room.state.boardState.ownedProps[1]?.id).toBe('human-1');
    expect(room.state.boardState.ownedProps[3]?.id).toBe('bot-1');
  });

  it('enforces the loop guard to cap consecutive bot actions within a single turn', () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-01-01T00:00:00.000Z'));

    const roomId = 'SCHED-LOOP-GUARD';
    const { io } = makeIo(roomId, 1);
    const room = createHumanAndBotRoom(roomId);
    room.botInstantMode = true;

    // Set up a contrived state where a trade hook always returns true without
    // removing the pending trade, verifying the scheduler halts at MAX_BOT_ACTIONS_PER_TURN.
    room.state.boardState.currentPlayer = { id: 'human-1', hasMoved: false };
    room.state.boardState.pendingTrades = [{
      id: 'loop-trade',
      fromPlayerId: 'human-1',
      fromPlayerName: 'Alice',
      toPlayerId: 'bot-1',
      toPlayerName: 'Bot Alex',
      offer: { properties: [], cash: 0, jailCards: 0 },
      request: { properties: [], cash: 0, jailCards: 0 },
      expiresAt: Date.now() + 60_000,
    }];

    let calls = 0;
    setBotSchedulerHooks({
      onIncomingTrade: () => {
        calls += 1;
        // Re-trigger scheduling as a real broadcast would.
        scheduleBotReactions(io, room);
        return true;
      },
    });

    scheduleBotReactions(io, room);
    vi.advanceTimersByTime(1000);

    expect(calls).toBe(MAX_BOT_ACTIONS_PER_TURN);
    expect(room.botTimers.size).toBe(0);
  });

  it('does not deadlock when a pending trade is cancelled while the bot also needs to take its turn', () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-01-01T00:00:00.000Z'));

    const roomId = 'SCHED-TRADE-TO-TURN';
    const { io } = makeIo(roomId, 1);
    const room = createHumanAndBotRoom(roomId);

    room.state.boardState.currentPlayer = { id: 'human-1', hasMoved: false };
    room.state.boardState.ownedProps[1] = {
      id: 'human-1', color: 'red', houses: 0, mortgaged: false,
    };
    room.state.boardState.ownedProps[3] = {
      id: 'bot-1', color: 'blue', houses: 0, mortgaged: false,
    };

    const onIncomingTrade = vi.fn(() => true);
    setBotSchedulerHooks({ onIncomingTrade });

    executeProposeTrade(io, room, 'human-1', {
      toPlayerId: 'bot-1',
      offer: { properties: [1], cash: 0, jailCards: 0 },
      request: { properties: [3], cash: 0, jailCards: 0 },
    });
    expect(room.botTimers.has('bot-1')).toBe(true);

    // Before the trade timer fires, turn passes to bot-1 and the trade is cancelled.
    const tradeId = room.state.boardState.pendingTrades![0].id;
    room.state.boardState.currentPlayer = { id: 'bot-1', hasMoved: false };
    executeCancelTrade(io, room, 'human-1', tradeId);

    vi.advanceTimersByTime(5000);
    expect(onIncomingTrade).not.toHaveBeenCalled();
    // Bot seamlessly took its turn and rolled instead of deadlocking.
    expect(room.state.boardState.diceValue.dice1).toBeGreaterThanOrEqual(1);
  });

  it('resets botTurnState on resetRoomForLobby so a restarted match is never blocked', () => {
    const roomId = 'SCHED-RESET-COUNTER';
    const room = createHumanAndBotRoom(roomId);
    room.botTurnState = {
      turnKey: 'bot-1:0:0:-1',
      actionCount: MAX_BOT_ACTIONS_PER_TURN,
      preRollBuilds: 6,
    };

    resetRoomForLobby(room);
    expect(room.botTurnState).toBeUndefined();
  });

  it('completes >20 debt-liquidation steps without tripping MAX_BOT_ACTIONS_PER_TURN', () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-01-01T00:00:00.000Z'));

    const roomId = 'SCHED-DEEP-LIQUIDATION';
    const { io } = makeIo(roomId, 1);
    const room = createHumanAndBotRoom(roomId);
    room.botInstantMode = true;

    // Give bot-1 3 built monopolies (brown: 2*5=10 houses, lightblue: 3*5=15 houses = 25 houses > 20)
    // and a large $1500 debt with $0 cash.
    room.state.players['bot-1'].accountBalance = 0;
    room.state.boardState.currentPlayer = { id: 'bot-1', hasMoved: true };
    room.pack.colorGroups.brown.forEach((tileID) => {
      room.state.boardState.ownedProps[tileID] = {
        id: 'bot-1', color: 'blue', houses: 5, mortgaged: false,
      };
    });
    room.pack.colorGroups.lightblue.forEach((tileID) => {
      room.state.boardState.ownedProps[tileID] = {
        id: 'bot-1', color: 'blue', houses: 5, mortgaged: false,
      };
    });
    room.state.boardState.pendingDebts = [{
      debtorId: 'bot-1',
      creditorId: 'bank',
      amount: 700,
      reason: 'tax',
    }];

    scheduleBotReactions(io, room);
    vi.advanceTimersByTime(1000);

    // Bot liquidated >20 houses and paid the debt without deadlocking.
    expect(room.state.boardState.pendingDebts).toHaveLength(0);
    expect(room.state.players['bot-1']).toBeDefined();
  });

  it('waits for human response on emergency liquidation trade and times out cleanly if ignored', () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-01-01T00:00:00.000Z'));

    const roomId = 'SCHED-EMERGENCY-HUMAN';
    const { io } = makeIo(roomId, 1);
    const room = createHumanAndBotRoom(roomId);
    room.state.players['bot-1'].botDifficulty = 'hard';
    room.state.players['bot-1'].accountBalance = 20;
    room.state.boardState.currentPlayer = { id: 'bot-1', hasMoved: true };
    room.state.boardState.ownedProps[39] = {
      id: 'bot-1', color: 'blue', houses: 0, mortgaged: true,
    };
    room.state.boardState.pendingDebts = [{
      debtorId: 'bot-1',
      creditorId: 'bank',
      amount: 150,
      reason: 'tax',
    }];

    scheduleBotReactions(io, room);

    // After 2s: bot proposed emergency trade to human-1 and is WAITING (not bankrupt yet!).
    vi.advanceTimersByTime(2000);
    expect(room.state.boardState.pendingTrades).toHaveLength(1);
    expect(room.state.players['bot-1']).toBeDefined();

    // After 25s (past 20s human wait timeout): trade is cancelled and bot cleanly declares bankruptcy.
    vi.advanceTimersByTime(25_000);
    expect(room.state.boardState.pendingTrades).toHaveLength(0);
    expect(room.state.players['bot-1']).toBeUndefined();
    expect(room.state.boardState.winner?.name).toBe('Alice');
  });
});
