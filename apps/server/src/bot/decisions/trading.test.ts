import {
  describe, it, expect, vi, afterEach,
} from 'vitest';
import type { BotDifficulty } from '@monopoly/shared';
import { executeDeclineTrade, executeProposeTrade } from '../../actions/trading';
import { deleteRoom, getOrCreateRoom, type Room } from '../../rooms';
import type { AppServer } from '../../socket/types';
import { BOT_CONFIGS } from '../config';
import { getOrCreateBotMemory } from '../memory';
import {
  evaluateTradeDelta,
  executeBotIncomingTradeStep,
  maybeProposeTrade,
  tryEmergencyLiquidationTrade,
} from './trading';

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
  return { io, roomEmit };
};

const createdRooms: Room[] = [];

const createTradeRoom = (
  roomId: string,
  bot1Diff: BotDifficulty = 'hard',
  bot2Diff: BotDifficulty = 'medium',
): Room => {
  const room = getOrCreateRoom(roomId);
  createdRooms.push(room);
  room.state.boardState.gameStarted = true;
  room.state.players = {
    'human-1': {
      name: 'Alice',
      currentTile: 0,
      color: 'green',
      accountBalance: 1500,
      isJail: false,
      jailRounds: 0,
      getOutOfJailCards: 0,
    },
    'bot-1': {
      name: 'Bot One',
      currentTile: 0,
      color: 'red',
      accountBalance: 1500,
      isJail: false,
      jailRounds: 0,
      getOutOfJailCards: 0,
      isBot: true,
      botDifficulty: bot1Diff,
    },
    'bot-2': {
      name: 'Bot Two',
      currentTile: 0,
      color: 'blue',
      accountBalance: 1500,
      isJail: false,
      jailRounds: 0,
      getOutOfJailCards: 0,
      isBot: true,
      botDifficulty: bot2Diff,
    },
  };
  room.state.boardState.players = ['human-1', 'bot-1', 'bot-2'];
  room.state.boardState.currentPlayer = { id: 'human-1', hasMoved: false };
  return room;
};

afterEach(() => {
  vi.useRealTimers();
  createdRooms.splice(0).forEach((room) => deleteRoom(room.id));
});

describe('bot trading decision engine', () => {
  it('declines a lopsided trade asking for a property in exchange for $10 (medium & hard)', () => {
    const roomId = 'TRADE-LOPSIDED';
    const { io } = makeIo(roomId, 0);
    const room = createTradeRoom(roomId, 'hard', 'medium');

    room.state.boardState.ownedProps[1] = {
      id: 'bot-1', color: 'red', houses: 0, mortgaged: false,
    };
    room.state.boardState.ownedProps[3] = {
      id: 'bot-2', color: 'blue', houses: 0, mortgaged: false,
    };

    // Human asks hard bot for tile 1 ($60) for $10.
    expect(executeProposeTrade(io, room, 'human-1', {
      toPlayerId: 'bot-1',
      offer: { properties: [], cash: 10, jailCards: 0 },
      request: { properties: [1], cash: 0, jailCards: 0 },
    })).toBeUndefined();
    const tradeId1 = room.state.boardState.pendingTrades![0].id;
    expect(executeBotIncomingTradeStep(io, room, 'bot-1', tradeId1)).toBe(true);
    expect(room.state.boardState.ownedProps[1].id).toBe('bot-1');
    expect(room.state.boardState.logs.some(
      (l) => l.key === 'log.tradeDeclined' && l.params?.name === 'Bot One' && l.params?.target === 'Alice',
    )).toBe(true);

    // Human asks medium bot for tile 3 ($60) for $10.
    expect(executeProposeTrade(io, room, 'human-1', {
      toPlayerId: 'bot-2',
      offer: { properties: [], cash: 10, jailCards: 0 },
      request: { properties: [3], cash: 0, jailCards: 0 },
    })).toBeUndefined();
    const tradeId2 = room.state.boardState.pendingTrades![0].id;
    expect(executeBotIncomingTradeStep(io, room, 'bot-2', tradeId2)).toBe(true);
    expect(room.state.boardState.ownedProps[3].id).toBe('bot-2');
  });

  it('hard declines a trade that grants opponent a monopoly without giving bot one', () => {
    const roomId = 'TRADE-PROTECT-MONOPOLY';
    const { io } = makeIo(roomId, 0);
    const room = createTradeRoom(roomId, 'hard', 'easy');

    // Human owns 2/3 orange (16, 18), bot-1 owns 19 ($200).
    room.state.boardState.ownedProps[16] = {
      id: 'human-1', color: 'green', houses: 0, mortgaged: false,
    };
    room.state.boardState.ownedProps[18] = {
      id: 'human-1', color: 'green', houses: 0, mortgaged: false,
    };
    room.state.boardState.ownedProps[19] = {
      id: 'bot-1', color: 'red', houses: 0, mortgaged: false,
    };

    // Human offers $350 cash (1.75x face price) for tile 19, giving human the orange monopoly.
    const evalResult = evaluateTradeDelta(
      room.state,
      'bot-1',
      { properties: [19], cash: 0, jailCards: 0 },
      { properties: [], cash: 350, jailCards: 0 },
      room.pack,
      BOT_CONFIGS.hard,
      'human-1',
    );
    expect(evalResult.opponentCompletesMonopoly).toBe(true);
    expect(evalResult.botCompletesMonopoly).toBe(false);
    expect(evalResult.shouldAccept).toBe(false);

    expect(executeProposeTrade(io, room, 'human-1', {
      toPlayerId: 'bot-1',
      offer: { properties: [], cash: 350, jailCards: 0 },
      request: { properties: [19], cash: 0, jailCards: 0 },
    })).toBeUndefined();
    const tradeId = room.state.boardState.pendingTrades![0].id;
    expect(executeBotIncomingTradeStep(io, room, 'bot-1', tradeId)).toBe(true);
    expect(room.state.boardState.ownedProps[19].id).toBe('bot-1');
  });

  it('medium and hard accept a mutually beneficial swap where both complete monopolies', () => {
    const roomId = 'TRADE-MUTUAL-SWAP';
    const { io } = makeIo(roomId, 0);
    const room = createTradeRoom(roomId, 'hard', 'medium');

    // Bot-1 (hard) owns 2/3 red (21, 23) + 1/3 orange (19).
    // Human owns 2/3 orange (16, 18) + 1/3 red (24).
    room.state.boardState.ownedProps[21] = {
      id: 'bot-1', color: 'red', houses: 0, mortgaged: false,
    };
    room.state.boardState.ownedProps[23] = {
      id: 'bot-1', color: 'red', houses: 0, mortgaged: false,
    };
    room.state.boardState.ownedProps[19] = {
      id: 'bot-1', color: 'red', houses: 0, mortgaged: false,
    };
    room.state.boardState.ownedProps[16] = {
      id: 'human-1', color: 'green', houses: 0, mortgaged: false,
    };
    room.state.boardState.ownedProps[18] = {
      id: 'human-1', color: 'green', houses: 0, mortgaged: false,
    };
    room.state.boardState.ownedProps[24] = {
      id: 'human-1', color: 'green', houses: 0, mortgaged: false,
    };

    expect(executeProposeTrade(io, room, 'human-1', {
      toPlayerId: 'bot-1',
      offer: { properties: [24], cash: 0, jailCards: 0 },
      request: { properties: [19], cash: 0, jailCards: 0 },
    })).toBeUndefined();

    const tradeId = room.state.boardState.pendingTrades![0].id;
    expect(executeBotIncomingTradeStep(io, room, 'bot-1', tradeId)).toBe(true);
    // Both completed their monopolies.
    expect(room.state.boardState.ownedProps[24].id).toBe('bot-1');
    expect(room.state.boardState.ownedProps[19].id).toBe('human-1');
  });

  it('generates a valid pendingTrade when bot owns 2/3 of a group and has surplus cash', () => {
    const roomId = 'TRADE-PROPOSE-CASH';
    const { io } = makeIo(roomId, 0);
    const room = createTradeRoom(roomId, 'hard', 'medium');

    // Bot-1 owns 2/3 light-blue (6, 8) and has $1500 cash; human owns tile 9 ($120).
    room.state.boardState.ownedProps[6] = {
      id: 'bot-1', color: 'red', houses: 0, mortgaged: false,
    };
    room.state.boardState.ownedProps[8] = {
      id: 'bot-1', color: 'red', houses: 0, mortgaged: false,
    };
    room.state.boardState.ownedProps[9] = {
      id: 'human-1', color: 'green', houses: 0, mortgaged: false,
    };

    expect(maybeProposeTrade(io, room, 'bot-1', { random: () => 0 })).toBe(true);
    expect(room.state.boardState.pendingTrades).toHaveLength(1);
    const trade = room.state.boardState.pendingTrades![0];
    expect(trade.fromPlayerId).toBe('bot-1');
    expect(trade.toPlayerId).toBe('human-1');
    expect(trade.request.properties).toEqual([9]);
    expect(trade.offer.cash).toBeGreaterThanOrEqual(144); // >= 1.2x of $120
  });

  it('bot-to-bot trade: two bots with complementary tiles propose and complete a trade', () => {
    vi.useFakeTimers();
    const roomId = 'TRADE-BOT-TO-BOT';
    const { io } = makeIo(roomId, 1);
    const room = createTradeRoom(roomId, 'hard', 'medium');
    room.botInstantMode = true;

    // Bot-1 owns 2/3 orange (16, 18) + 1/3 red (24).
    // Bot-2 owns 2/3 red (21, 23) + 1/3 orange (19).
    room.state.boardState.ownedProps[16] = {
      id: 'bot-1', color: 'red', houses: 0, mortgaged: false,
    };
    room.state.boardState.ownedProps[18] = {
      id: 'bot-1', color: 'red', houses: 0, mortgaged: false,
    };
    room.state.boardState.ownedProps[24] = {
      id: 'bot-1', color: 'red', houses: 0, mortgaged: false,
    };
    room.state.boardState.ownedProps[21] = {
      id: 'bot-2', color: 'blue', houses: 0, mortgaged: false,
    };
    room.state.boardState.ownedProps[23] = {
      id: 'bot-2', color: 'blue', houses: 0, mortgaged: false,
    };
    room.state.boardState.ownedProps[19] = {
      id: 'bot-2', color: 'blue', houses: 0, mortgaged: false,
    };

    expect(maybeProposeTrade(io, room, 'bot-1', { random: () => 0 })).toBe(true);
    expect(room.state.boardState.pendingTrades).toHaveLength(1);
    expect(room.state.boardState.pendingTrades![0].toPlayerId).toBe('bot-2');

    // Let scheduler trigger bot-2's incoming trade handler in instant mode.
    vi.advanceTimersByTime(50);

    expect(room.state.boardState.pendingTrades).toHaveLength(0);
    // Trade completed: bot-1 now owns all orange (16, 18, 19) and bot-2 owns all red (21, 23, 24).
    expect(room.state.boardState.ownedProps[19].id).toBe('bot-1');
    expect(room.state.boardState.ownedProps[24].id).toBe('bot-2');
  });

  it('anti-spam: after a trade is declined, bot does not re-propose it on the next turn', () => {
    const roomId = 'TRADE-ANTISPAM';
    const { io } = makeIo(roomId, 0);
    const room = createTradeRoom(roomId, 'hard', 'medium');

    room.state.boardState.ownedProps[6] = {
      id: 'bot-1', color: 'red', houses: 0, mortgaged: false,
    };
    room.state.boardState.ownedProps[8] = {
      id: 'bot-1', color: 'red', houses: 0, mortgaged: false,
    };
    room.state.boardState.ownedProps[9] = {
      id: 'human-1', color: 'green', houses: 0, mortgaged: false,
    };

    const memory = getOrCreateBotMemory(room, 'bot-1');
    memory.turnsPlayed = 1;

    // Turn 1: bot-1 proposes buying tile 9 from human-1.
    expect(maybeProposeTrade(io, room, 'bot-1', { random: () => 0 })).toBe(true);
    const tradeId = room.state.boardState.pendingTrades![0].id;

    // Human declines the trade.
    expect(executeDeclineTrade(io, room, 'human-1', tradeId)).toBeUndefined();

    // Turn 2 (next turn): bot-1 must NOT re-propose to human-1.
    memory.turnsPlayed = 2;
    expect(maybeProposeTrade(io, room, 'bot-1', { random: () => 0 })).toBe(false);
    expect(room.state.boardState.pendingTrades).toHaveLength(0);

    // Even at turn 4 (past target cooldown of 2 turns, still within 5-turn rejected pair cooldown):
    memory.turnsPlayed = 4;
    expect(maybeProposeTrade(io, room, 'bot-1', { random: () => 0 })).toBe(false);

    // At turn 7 (past 5-turn rejected pair cooldown): bot-1 may propose again.
    memory.turnsPlayed = 7;
    expect(maybeProposeTrade(io, room, 'bot-1', { random: () => 0 })).toBe(true);
  });

  it('never includes a tile from a color group with standing houses', () => {
    const roomId = 'TRADE-NO-HOUSES';
    const { io } = makeIo(roomId, 0);
    const room = createTradeRoom(roomId, 'hard', 'medium');

    // Bot-1 owns 2/3 orange (16, 18) and wants human's 19.
    // Bot-1 also owns brown (1, 3) WITH 1 house on tile 1 -> brown is NOT tradable!
    // Bot-1 has low cash ($100) so cash buyout is also impossible.
    room.state.players['bot-1'].accountBalance = 100;
    room.state.boardState.ownedProps[16] = {
      id: 'bot-1', color: 'red', houses: 0, mortgaged: false,
    };
    room.state.boardState.ownedProps[18] = {
      id: 'bot-1', color: 'red', houses: 0, mortgaged: false,
    };
    room.state.boardState.ownedProps[1] = {
      id: 'bot-1', color: 'red', houses: 1, mortgaged: false,
    };
    room.state.boardState.ownedProps[3] = {
      id: 'bot-1', color: 'red', houses: 0, mortgaged: false,
    };
    room.state.boardState.ownedProps[19] = {
      id: 'human-1', color: 'green', houses: 0, mortgaged: false,
    };

    expect(maybeProposeTrade(io, room, 'bot-1', { random: () => 0 })).toBe(false);
    expect(room.state.boardState.pendingTrades ?? []).toHaveLength(0);

    // Even if human owns tile 19 with a house in its group, bot cannot request it.
    room.state.players['bot-1'].accountBalance = 1500;
    room.state.boardState.ownedProps[16].houses = 1;
    expect(maybeProposeTrade(io, room, 'bot-1', { random: () => 0 })).toBe(false);
    expect(room.state.boardState.pendingTrades ?? []).toHaveLength(0);
  });

  it('hard bot attempts an emergency liquidation trade when facing debt with a mortgaged property', () => {
    const roomId = 'TRADE-EMERGENCY';
    const { io } = makeIo(roomId, 0);
    const room = createTradeRoom(roomId, 'hard', 'medium');

    room.state.players['bot-1'].accountBalance = 20;
    room.state.boardState.ownedProps[39] = {
      id: 'bot-1', color: 'red', houses: 0, mortgaged: true,
    };

    expect(tryEmergencyLiquidationTrade(io, room, 'bot-1', 150)).toBe(true);
    expect(room.state.boardState.pendingTrades).toHaveLength(1);
    const trade = room.state.boardState.pendingTrades![0];
    expect(trade.fromPlayerId).toBe('bot-1');
    expect(trade.offer.properties).toEqual([39]);
    expect(trade.request.cash).toBe(130); // 150 - 20
  });

  it('declines an incoming mortgaged property if the mandatory 10% transfer fee exceeds cash', () => {
    const roomId = 'TRADE-MORTGAGE-TRAP';
    const { io } = makeIo(roomId, 0);
    const room = createTradeRoom(roomId, 'easy', 'medium');

    // Bot-1 has only $10 cash. Human offers mortgaged Boardwalk ($400 -> 10% fee = $20) for $0.
    room.state.players['bot-1'].accountBalance = 10;
    room.state.boardState.ownedProps[39] = {
      id: 'human-1', color: 'green', houses: 0, mortgaged: true,
    };

    expect(executeProposeTrade(io, room, 'human-1', {
      toPlayerId: 'bot-1',
      offer: { properties: [39], cash: 0, jailCards: 0 },
      request: { properties: [], cash: 0, jailCards: 0 },
    })).toBeUndefined();

    const tradeId = room.state.boardState.pendingTrades![0].id;
    expect(executeBotIncomingTradeStep(io, room, 'bot-1', tradeId)).toBe(true);
    // Bot declined the poison-pill mortgaged tile instead of accepting and going bankrupt.
    expect(room.state.boardState.ownedProps[39].id).toBe('human-1');
    expect(room.state.boardState.pendingDebts ?? []).toHaveLength(0);
  });

  it('does not award a phantom monopoly bonus on a same-group swap', () => {
    const roomId = 'TRADE-SAME-GROUP';
    const room = createTradeRoom(roomId, 'hard', 'medium');

    // Bot-1 owns 16, 18 (orange); human owns 19 (orange). Swapping 18 for 19 does NOT complete a monopoly.
    room.state.boardState.ownedProps[16] = {
      id: 'bot-1', color: 'red', houses: 0, mortgaged: false,
    };
    room.state.boardState.ownedProps[18] = {
      id: 'bot-1', color: 'red', houses: 0, mortgaged: false,
    };
    room.state.boardState.ownedProps[19] = {
      id: 'human-1', color: 'green', houses: 0, mortgaged: false,
    };

    const evalResult = evaluateTradeDelta(
      room.state,
      'bot-1',
      { properties: [18], cash: 0, jailCards: 0 },
      { properties: [19], cash: 0, jailCards: 0 },
      room.pack,
      BOT_CONFIGS.hard,
      'human-1',
    );
    expect(evalResult.botCompletesMonopoly).toBe(false);
    expect(evalResult.shouldAccept).toBe(false);
  });
});
