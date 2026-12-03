import {
  describe, it, expect, vi, afterEach,
} from 'vitest';
import type { BotDifficulty } from '@monopoly/shared';
import { calculateNetWorth } from '../game';
import {
  deleteRoom,
  getOrCreateRoom,
  getRoom,
  type Room,
} from '../rooms';
import { broadcastRoomUpdate } from '../actions/broadcast';
import { executeDeclineProperty } from '../actions/auction';
import {
  executeApplyCard,
  executeBuyProperty,
  executeChooseIncomeTax,
  executeDrawCard,
  executePayDebt,
  executeResolveMortgageDecision,
  executeRollDice,
} from '../actions/turn';
import { registerPlayerHandlers } from '../socket/player';
import type { AppServer, AppSocket } from '../socket/types';

type SocketHandler = (...args: never[]) => void;

const makeMockIo = (roomId: string) => {
  const roomEmit = vi.fn();
  const socketsLeave = vi.fn();
  const rooms = new Map<string, Set<string>>([[roomId, new Set(['sock-sim'])]]);
  const io = {
    to: vi.fn(() => ({ emit: roomEmit })),
    in: vi.fn(() => ({ socketsLeave })),
    sockets: { adapter: { rooms } },
  } as unknown as AppServer;
  return { io, roomEmit, rooms };
};

const makeMockSocket = (id: string) => {
  const handlers: Record<string, (...args: unknown[]) => void> = {};
  const emit = vi.fn();
  const join = vi.fn();
  const leave = vi.fn();
  const disconnectSockets = vi.fn();
  const socket = {
    id,
    data: { playerId: id },
    on: vi.fn((event: string, fn: SocketHandler) => {
      handlers[event] = fn as (...args: unknown[]) => void;
    }),
    emit,
    join,
    leave,
    to: vi.fn(() => ({ disconnectSockets })),
  } as unknown as AppSocket;
  return { socket, handlers, emit };
};

const createdRooms: string[] = [];

const createSeededRandom = (seed: number): (() => number) => {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6D2B79F5) >>> 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
};

interface BotSeatSpec {
  id: string;
  name: string;
  difficulty: BotDifficulty;
  color: string;
}

interface SimulationResult {
  room: Room;
  turnsExecuted: number;
  winnerId: string | null;
  winnerDifficulty: BotDifficulty | null;
  stalled: boolean;
  stallReason?: string;
}

const COLORS = ['red', 'blue', 'green', 'yellow', 'purple', 'orange', 'black', 'white'];

const createBotRoom = (roomId: string, seats: BotSeatSpec[]): Room => {
  const room = getOrCreateRoom(roomId);
  createdRooms.push(roomId);
  room.botInstantMode = true;
  room.state.boardState.gameStarted = true;

  seats.forEach((seat) => {
    room.state.players[seat.id] = {
      name: seat.name,
      currentTile: 0,
      color: seat.color,
      accountBalance: 1500,
      isJail: false,
      jailRounds: 0,
      getOutOfJailCards: 0,
      isBot: true,
      botDifficulty: seat.difficulty,
    };
  });
  room.state.boardState.players = seats.map((s) => s.id);
  room.state.boardState.currentPlayer = { id: seats[0].id, hasMoved: false };
  return room;
};

const hasAnyPendingBlocker = (room: Room): boolean => {
  const { boardState, turnInfo } = room.state;
  return Boolean(
    boardState.auction
    || (boardState.auctionQueue && boardState.auctionQueue.length > 0)
    || (boardState.pendingDebts && boardState.pendingDebts.length > 0)
    || (boardState.pendingMortgageDecisions && boardState.pendingMortgageDecisions.length > 0)
    || turnInfo.pendingCardDraw
    || turnInfo.pendingCardApply
    || turnInfo.pendingTaxChoice
    || turnInfo.canBuyProp,
  );
};

const formatStallSnapshot = (room: Room, reason: string): string => {
  const { boardState, turnInfo } = room.state;
  return JSON.stringify({
    reason,
    currentPlayer: boardState.currentPlayer,
    auction: boardState.auction,
    auctionQueue: boardState.auctionQueue?.length ?? 0,
    pendingDebts: boardState.pendingDebts,
    pendingMortgageDecisions: boardState.pendingMortgageDecisions,
    pendingCardDraw: turnInfo.pendingCardDraw,
    pendingCardApply: turnInfo.pendingCardApply,
    pendingTaxChoice: turnInfo.pendingTaxChoice,
    canBuyProp: turnInfo.canBuyProp,
    pendingTrades: boardState.pendingTrades?.length ?? 0,
    activeTimers: room.botTimers.size,
  });
};

const assertStateInvariants = (room: Room): void => {
  const { state } = room;
  for (const [id, player] of Object.entries(state.players)) {
    expect(Number.isFinite(player.accountBalance), `NaN/Inf balance for ${id}`).toBe(true);
    expect(Number.isInteger(player.currentTile), `Invalid tile for ${id}`).toBe(true);
    expect(player.currentTile).toBeGreaterThanOrEqual(0);
    expect(player.currentTile).toBeLessThan(room.pack.tiles.length);
  }
  for (const [tileId, owned] of Object.entries(state.boardState.ownedProps)) {
    expect(Number.isFinite(owned.houses), `Invalid houses on ${tileId}`).toBe(true);
    expect(owned.houses).toBeGreaterThanOrEqual(0);
    expect(owned.houses).toBeLessThanOrEqual(5);
    expect(state.players[owned.id], `Orphaned owner ${owned.id} on tile ${tileId}`).toBeDefined();
  }
};

const assertNoPendingBlockers = (room: Room, label: string): void => {
  const { boardState, turnInfo } = room.state;
  expect(boardState.pendingDebts ?? [], `${label}: stuck pendingDebts`).toHaveLength(0);
  expect(boardState.auction, `${label}: stuck auction`).toBeNull();
  expect(boardState.auctionQueue ?? [], `${label}: stuck auctionQueue`).toHaveLength(0);
  expect(
    boardState.pendingMortgageDecisions ?? [],
    `${label}: stuck pendingMortgageDecisions`,
  ).toHaveLength(0);
  expect(turnInfo.pendingCardDraw, `${label}: stuck pendingCardDraw`).toBeUndefined();
  expect(turnInfo.pendingCardApply, `${label}: stuck pendingCardApply`).toBeUndefined();
  expect(turnInfo.pendingTaxChoice, `${label}: stuck pendingTaxChoice`).toBeUndefined();
  expect(Boolean(turnInfo.canBuyProp), `${label}: stuck canBuyProp`).toBe(false);
};

// Advance a bot-only room one scheduled timer at a time in `botInstantMode`
// until either a winner emerges, `maxTurns` rolls are reached, or a deadlock/livelock is detected.
const runBotSimulation = (
  roomId: string,
  seats: BotSeatSpec[],
  maxTurns = 500,
): SimulationResult => {
  const { io } = makeMockIo(roomId);
  const room = createBotRoom(roomId, seats);

  broadcastRoomUpdate(io, room);

  let turnsExecuted = 0;
  let scannedLogIdx = 0;
  let stalled = false;
  let stallReason: string | undefined;

  const maxSteps = maxTurns * 25;
  let step = 0;
  for (; step < maxSteps; step += 1) {
    if (room.state.boardState.winner) break;

    if (vi.getTimerCount() === 0) {
      stalled = true;
      stallReason = formatStallSnapshot(room, 'no_timers_scheduled');
      break;
    }

    vi.advanceTimersToNextTimer();

    const { logs } = room.state.boardState;
    for (; scannedLogIdx < logs.length; scannedLogIdx += 1) {
      if (logs[scannedLogIdx].key === 'log.rolled') {
        turnsExecuted += 1;
      }
    }

    if (step % 100 === 0) {
      assertStateInvariants(room);
    }

    if (turnsExecuted >= maxTurns) break;
  }

  // Exhausting maxSteps without a winner or reaching maxTurns indicates a livelock.
  if (!room.state.boardState.winner && !stalled && turnsExecuted < maxTurns) {
    stalled = true;
    stallReason = formatStallSnapshot(room, 'max_steps_exhausted');
  }

  // If the game stopped at maxTurns without a winner, let any in-flight resolution settle
  // and flag a deadlock if any blocker cannot clear cleanly.
  if (!room.state.boardState.winner && !stalled) {
    for (let settle = 0; settle < 120 && hasAnyPendingBlocker(room); settle += 1) {
      if (vi.getTimerCount() === 0) break;
      vi.advanceTimersToNextTimer();
    }
    if (!room.state.boardState.winner && hasAnyPendingBlocker(room)) {
      stalled = true;
      stallReason = formatStallSnapshot(room, 'blocker_unresolved_after_settle');
    }
  }

  assertStateInvariants(room);

  let winnerId: string | null = null;
  let winnerDifficulty: BotDifficulty | null = null;
  if (room.state.boardState.winner) {
    const remainingIds = Object.keys(room.state.players);
    winnerId = remainingIds[0] ?? null;
    const seat = seats.find((s) => s.id === winnerId);
    winnerDifficulty = seat?.difficulty ?? null;
  }

  return {
    room,
    turnsExecuted,
    winnerId,
    winnerDifficulty,
    stalled,
    stallReason,
  };
};

// Drive a human player's single turn cleanly via real server actions (no direct state mutation).
const playHumanTurnCleanly = (io: AppServer, room: Room, humanId: string): void => {
  for (let guard = 0; guard < 20; guard += 1) {
    const { boardState, turnInfo } = room.state;
    if (boardState.winner) return;

    // Resolve any pending mortgage decision for this human.
    const mort = boardState.pendingMortgageDecisions?.find((d) => d.playerId === humanId);
    if (mort) {
      executeResolveMortgageDecision(io, room, humanId, mort.tileID, false);
      continue;
    }

    // Pay any pending debt if solvent.
    const debt = boardState.pendingDebts?.find((d) => d.debtorId === humanId);
    if (debt) {
      executePayDebt(io, room, humanId);
      continue;
    }

    // If an auction is running, let instant-mode bot timers resolve it (or decline if human is in it).
    if (boardState.auction) {
      if (vi.getTimerCount() > 0) {
        vi.advanceTimersToNextTimer();
        continue;
      }
      return;
    }

    if (boardState.currentPlayer.id !== humanId) return;

    if (turnInfo.pendingCardDraw?.playerId === humanId) {
      executeDrawCard(io, room, humanId);
      continue;
    }
    if (turnInfo.pendingCardApply?.playerId === humanId) {
      executeApplyCard(io, room, humanId);
      continue;
    }
    if (turnInfo.pendingTaxChoice) {
      executeChooseIncomeTax(io, room, humanId, 'flat');
      continue;
    }
    if (turnInfo.canBuyProp) {
      const player = room.state.players[humanId];
      const price = room.pack.tiles[player.currentTile]?.price ?? 0;
      if (player.accountBalance >= price) {
        executeBuyProperty(io, room, humanId);
      } else {
        executeDeclineProperty(io, room, humanId);
      }
      continue;
    }
    if (!boardState.currentPlayer.hasMoved) {
      executeRollDice(io, room, humanId);
      continue;
    }
    return;
  }
};

afterEach(() => {
  vi.restoreAllMocks();
  vi.useRealTimers();
  createdRooms.splice(0).forEach((roomId) => {
    deleteRoom(roomId);
  });
});

describe('Headless Bot-vs-Bot Simulations', () => {
  it('runs 30 mixed-difficulty games deadlock-free with full mechanic coverage', () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-01-01T00:00:00.000Z'));

    const rng = createSeededRandom(20261203);
    vi.spyOn(Math, 'random').mockImplementation(rng);

    const difficulties: BotDifficulty[] = ['easy', 'medium', 'hard'];
    const seenLogKeys = new Set<string>();
    let gamesFinished = 0;

    for (let gameIdx = 0; gameIdx < 30; gameIdx += 1) {
      const playerCount = 2 + (gameIdx % 3); // 2, 3, or 4 bots
      const seats: BotSeatSpec[] = Array.from({ length: playerCount }, (_, seatIdx) => {
        const difficulty = difficulties[(gameIdx + seatIdx) % difficulties.length];
        return {
          id: `bot-${gameIdx}-${seatIdx}`,
          name: `Bot ${difficulty[0].toUpperCase()}${seatIdx + 1}`,
          difficulty,
          color: COLORS[seatIdx],
        };
      });

      const result = runBotSimulation(`SIM-MIXED-${gameIdx}`, seats, 500);

      expect(result.stalled, `Game ${gameIdx} stalled: ${result.stallReason}`).toBe(false);
      assertNoPendingBlockers(result.room, `Game ${gameIdx}`);

      if (result.room.state.boardState.winner) {
        gamesFinished += 1;
      }

      for (const entry of result.room.state.boardState.logs) {
        seenLogKeys.add(entry.key);
      }

      deleteRoom(result.room.id);
    }

    expect(gamesFinished).toBeGreaterThan(0);

    // Full mechanic coverage across the 30-game batch.
    expect(seenLogKeys.has('log.bought')).toBe(true);
    expect(seenLogKeys.has('log.builtHouse')).toBe(true);
    expect(seenLogKeys.has('log.auctionStarted')).toBe(true);
    expect(seenLogKeys.has('log.tradeProposed')).toBe(true);
    expect(seenLogKeys.has('log.tradeCompleted')).toBe(true);
    expect(seenLogKeys.has('log.mortgaged')).toBe(true);
    expect(seenLogKeys.has('log.bankrupt') || seenLogKeys.has('log.bankruptToPlayer')).toBe(true);
  });

  it('handles offline human takeover and clean handback on reconnect via real socket handlers', () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-01-01T00:00:00.000Z'));

    const rng = createSeededRandom(98765);
    vi.spyOn(Math, 'random').mockImplementation(rng);

    const roomId = 'SIM-OFFLINE-TAKEOVER';
    const { io } = makeMockIo(roomId);
    createdRooms.push(roomId);

    const host = makeMockSocket('host-1');
    const human2 = makeMockSocket('human-2');
    registerPlayerHandlers(io, host.socket);
    registerPlayerHandlers(io, human2.socket);

    // Seat Host, Bob, and 1 permanent bot through the real socket handlers.
    host.handlers['new player']('Host', roomId, '', undefined, undefined, 'create');
    human2.handlers['new player']('Bob', roomId, '');
    host.handlers['add bot']('medium');

    const joinedCall = human2.emit.mock.calls.find(([event]) => event === 'joined');
    const human2Token = (joinedCall?.[1] as { playerToken: string }).playerToken;
    expect(human2Token).toBeTruthy();

    const room = getRoom(roomId)!;
    room.botInstantMode = true;
    room.state.boardState.gameStarted = true;
    room.state.boardState.currentPlayer = { id: 'human-2', hasMoved: false };

    // 1. Bob disconnects via the real 'disconnect' handler; before takeover is enabled, bot must NOT act.
    human2.handlers.disconnect();
    expect(room.state.players['human-2'].disconnectedAt).toBeDefined();
    vi.advanceTimersByTime(100);
    expect(room.state.boardState.currentPlayer.id).toBe('human-2');
    expect(room.state.boardState.currentPlayer.hasMoved).toBe(false);

    // 2. Host enables temporary bot takeover for Bob via the real 'toggle offline bot' handler.
    host.handlers['toggle offline bot']('human-2', true, 'medium');
    expect(room.state.players['human-2'].botTakeover).toBe(true);
    expect(room.state.boardState.logs.some((l) => l.key === 'log.offlineBotEnabled')).toBe(true);

    // Play 3 full rounds so the takeover bot plays multiple turns for Bob while Host plays normally.
    for (let round = 0; round < 3; round += 1) {
      for (let step = 0; step < 100; step += 1) {
        if (room.state.boardState.winner) break;
        if (
          room.state.boardState.currentPlayer.id === 'host-1'
          && !room.state.boardState.currentPlayer.hasMoved
          && !room.state.boardState.auction
        ) {
          break;
        }
        if (vi.getTimerCount() === 0) break;
        vi.advanceTimersToNextTimer();
      }

      expect(room.state.boardState.winner).toBeNull();
      expect(room.state.boardState.currentPlayer.id).toBe('host-1');

      // Host takes their turn using real server actions.
      playHumanTurnCleanly(io, room, 'host-1');
    }

    const bobRollsUnderTakeover = room.state.boardState.logs.filter(
      (l) => l.key === 'log.rolled' && l.params?.name === 'Bob',
    ).length;
    expect(bobRollsUnderTakeover).toBeGreaterThanOrEqual(3);

    // 3. Verify mid-timer cancellation on reconnect:
    // After Host's 3rd turn, turn passed to Bob and a bot timer is actively scheduled for Bob.
    expect(room.state.boardState.currentPlayer.id).toBe('human-2');
    expect(room.botTimers.has('human-2')).toBe(true);

    // Bob reconnects on a fresh socket using their reconnect token via real 'new player' handler.
    const human2Reconnected = makeMockSocket('human-2-reconn');
    registerPlayerHandlers(io, human2Reconnected.socket);
    const logCountBeforeReconnect = room.state.boardState.logs.length;
    human2Reconnected.handlers['new player']('Bob', roomId, human2Token);

    expect(room.state.players['human-2'].disconnectedAt).toBeUndefined();
    expect(room.state.players['human-2'].botTakeover).toBeUndefined();
    expect(room.botTimers.has('human-2')).toBe(false);
    expect(room.state.boardState.logs.some((l) => l.key === 'log.backOnline')).toBe(true);

    // Advancing timers must NOT trigger any bot roll for Bob now that they're back online.
    const logCountAfterReconnect = room.state.boardState.logs.length;
    expect(logCountAfterReconnect).toBeGreaterThan(logCountBeforeReconnect);
    vi.advanceTimersByTime(500);
    expect(room.state.boardState.currentPlayer.id).toBe('human-2');
    expect(room.state.boardState.currentPlayer.hasMoved).toBe(false);
    expect(room.state.boardState.logs.length).toBe(logCountAfterReconnect);

    // 4. Bob resumes playing manually without issues.
    expect(executeRollDice(io, room, 'human-2')).toBeUndefined();
    expect(room.state.boardState.logs.length).toBeGreaterThan(logCountAfterReconnect);
    assertStateInvariants(room);
  });

  it('Hard bot significantly outperforms Easy bot (> 60% winrate across 50 matches)', () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-01-01T00:00:00.000Z'));

    const rng = createSeededRandom(424242);
    vi.spyOn(Math, 'random').mockImplementation(rng);

    const TOTAL_MATCHES = 50;
    let hardWins = 0;
    let easyWins = 0;

    for (let i = 0; i < TOTAL_MATCHES; i += 1) {
      // Alternate who goes first so seat order doesn't bias the winrate.
      const seats: BotSeatSpec[] = i % 2 === 0
        ? [
          { id: 'hard', name: 'HardBot', difficulty: 'hard', color: 'red' },
          { id: 'easy', name: 'EasyBot', difficulty: 'easy', color: 'blue' },
        ]
        : [
          { id: 'easy', name: 'EasyBot', difficulty: 'easy', color: 'blue' },
          { id: 'hard', name: 'HardBot', difficulty: 'hard', color: 'red' },
        ];

      const result = runBotSimulation(`SIM-HVE-${i}`, seats, 500);
      expect(result.stalled, `Hard vs Easy match ${i} stalled: ${result.stallReason}`).toBe(false);
      assertNoPendingBlockers(result.room, `Hard vs Easy match ${i}`);

      if (result.winnerDifficulty === 'hard') {
        hardWins += 1;
      } else if (result.winnerDifficulty === 'easy') {
        easyWins += 1;
      } else {
        // If capped at 500 turns, award the match to the player with higher net worth.
        const hardWorth = calculateNetWorth(result.room.state, 'hard', result.room.pack);
        const easyWorth = calculateNetWorth(result.room.state, 'easy', result.room.pack);
        if (hardWorth > easyWorth) {
          hardWins += 1;
        } else if (easyWorth > hardWorth) {
          easyWins += 1;
        }
      }

      deleteRoom(result.room.id);
    }

    const decided = hardWins + easyWins;
    const hardWinrate = decided > 0 ? hardWins / decided : 0;

    expect(decided).toBeGreaterThanOrEqual(40);
    expect(
      hardWinrate,
      `Expected Hard winrate > 0.60, got ${(hardWinrate * 100).toFixed(1)}% (${hardWins}W / ${easyWins}L)`,
    ).toBeGreaterThan(0.6);
  });
});
