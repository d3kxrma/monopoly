import { hasPendingBlockers } from '../game';
import {
  cancelBotTimer,
  clearBotTimers,
  getRoom,
  type BotTurnState,
  type Room,
} from '../rooms';
import { isRoomEmpty } from '../socket/offline';
import type { AppServer } from '../socket/types';
import { getBotConfig, isBotControlled } from './config';
import { executeBotTurnStep } from './decisions/turn';
import { estimateCardReadDelayMs, estimateThinkDelayMs } from './timing';

export { cancelBotTimer, clearBotTimers as clearAllBotTimers };

export const MAX_BOT_ACTIONS_PER_TURN = 20;

export interface BotSchedulerHooks {
  onAuction?: (io: AppServer, room: Room, botId: string) => boolean;
  onIncomingTrade?: (io: AppServer, room: Room, botId: string, tradeId: string) => boolean;
}

let schedulerHooks: BotSchedulerHooks = {};

export const setBotSchedulerHooks = (hooks: BotSchedulerHooks): void => {
  schedulerHooks = { ...hooks };
};

const getTurnPhaseKey = (room: Room): string => {
  const { boardState, turnInfo } = room.state;
  const doubles = turnInfo.doubles ?? 0;
  const auctionTile = boardState.auction?.tileID ?? -1;
  return `${boardState.currentPlayer.id}:${Number(boardState.currentPlayer.hasMoved)}:${doubles}:${auctionTile}`;
};

const getLoopCounter = (room: Room): BotTurnState => {
  const turnKey = getTurnPhaseKey(room);
  if (room.botTurnState && room.botTurnState.turnKey === turnKey) {
    return room.botTurnState;
  }
  const fresh: BotTurnState = {
    turnKey,
    actionCount: 0,
    preRollBuilds: 0,
  };
  room.botTurnState = fresh;
  return fresh;
};

export const resetBotLoopCounter = (room: Room): void => {
  room.botTurnState = undefined;
};

type BotTask =
  | { kind: 'auction' }
  | { kind: 'debt' }
  | { kind: 'mortgage' }
  | { kind: 'trade'; tradeId: string }
  | { kind: 'turn'; isCardApply: boolean };

const tasksMatch = (a: BotTask | undefined, b: BotTask): boolean => {
  if (!a || a.kind !== b.kind) return false;
  if (a.kind === 'trade' && b.kind === 'trade') return a.tradeId === b.tradeId;
  if (a.kind === 'turn' && b.kind === 'turn') return a.isCardApply === b.isCardApply;
  return true;
};

const roomScheduledTasks = new WeakMap<Room, Map<string, BotTask>>();

const getScheduledTasks = (room: Room): Map<string, BotTask> => {
  let map = roomScheduledTasks.get(room);
  if (!map) {
    map = new Map();
    roomScheduledTasks.set(room, map);
  }
  return map;
};

const needsAuctionAction = (room: Room, botId: string): boolean => {
  const { auction } = room.state.boardState;
  if (!auction || !schedulerHooks.onAuction) return false;
  if (!auction.active.includes(botId)) return false;
  if (auction.phase === 'preparing') {
    return !auction.joined.includes(botId) && !auction.declinedInvite.includes(botId);
  }
  return auction.highestBidder !== botId && !auction.passed.includes(botId);
};

const getBotPendingTask = (room: Room, botId: string): BotTask | null => {
  const { state } = room;
  const { boardState, turnInfo } = state;

  // 1. Active auction participants (preparing or bidding)
  if (needsAuctionAction(room, botId)) {
    return { kind: 'auction' };
  }

  // 2. Recipients of active pending trades
  const now = Date.now();
  const incomingTrade = boardState.pendingTrades?.find(
    (t) => t.toPlayerId === botId && t.expiresAt > now,
  );
  if (incomingTrade && schedulerHooks.onIncomingTrade) {
    return { kind: 'trade', tradeId: incomingTrade.id };
  }

  // 3. Players with pending debts or pending mortgage decisions
  if (boardState.pendingDebts?.some((d) => d.debtorId === botId)) {
    return { kind: 'debt' };
  }
  if (boardState.pendingMortgageDecisions?.some((d) => d.playerId === botId)) {
    return { kind: 'mortgage' };
  }

  // 4. Current player (cards, tax, buying, building, trading, jail, rolling)
  if (boardState.currentPlayer.id === botId) {
    if (turnInfo.pendingCardDraw?.playerId === botId) {
      return { kind: 'turn', isCardApply: false };
    }
    if (turnInfo.pendingCardApply?.playerId === botId) {
      return { kind: 'turn', isCardApply: true };
    }
    if (turnInfo.pendingTaxChoice) {
      return { kind: 'turn', isCardApply: false };
    }
    if (turnInfo.canBuyProp && !boardState.auction) {
      return { kind: 'turn', isCardApply: false };
    }
    if (!boardState.currentPlayer.hasMoved && !hasPendingBlockers(state)) {
      return { kind: 'turn', isCardApply: false };
    }
  }

  return null;
};

const computeDelayMs = (room: Room, botId: string, task: BotTask): number => {
  const instant = Boolean(room.botInstantMode);
  if (instant) return 0;

  const config = getBotConfig(room.state.players[botId]);
  const waitMs = Math.max(0, room.botWaitUntil - Date.now());

  if (task.kind === 'turn' && task.isCardApply) {
    return waitMs + estimateCardReadDelayMs(config, false);
  }
  if (task.kind === 'trade') {
    return waitMs + estimateThinkDelayMs(config, 2, false);
  }
  return waitMs + estimateThinkDelayMs(config, 1, false);
};

const scheduleSingleBot = (
  io: AppServer,
  room: Room,
  botId: string,
  task: BotTask,
  delayMs: number,
): void => {
  const scheduledTasks = getScheduledTasks(room);
  const timer = setTimeout(() => {
    room.botTimers.delete(botId);
    scheduledTasks.delete(botId);

    // Race-condition guard: ensure the room is still alive and active.
    if (getRoom(room.id) !== room) return;
    const { state } = room;
    if (!state.boardState.gameStarted || state.boardState.winner) return;
    if (isRoomEmpty(io, room.id) && !room.botInstantMode) return;
    if (!isBotControlled(state.players[botId])) return;

    // Respect any animation deadline extended after this timer was scheduled.
    if (!room.botInstantMode && Date.now() < room.botWaitUntil) {
      const remainingMs = Math.max(0, room.botWaitUntil - Date.now());
      scheduleSingleBot(io, room, botId, task, remainingMs);
      return;
    }

    // Loop guard: prevent infinite consecutive bot actions within a single turn phase.
    const counter = getLoopCounter(room);
    if (counter.actionCount >= MAX_BOT_ACTIONS_PER_TURN) {
      return;
    }

    // Increment before invoking the action so synchronous broadcastRoomUpdate
    // calls inside the action see the updated count (avoids scheduling an extra no-op timer).
    counter.actionCount += 1;

    // Re-verify the task condition still holds before executing.
    let acted = false;
    if (task.kind === 'auction') {
      if (needsAuctionAction(room, botId) && schedulerHooks.onAuction) {
        acted = schedulerHooks.onAuction(io, room, botId);
      }
    } else if (task.kind === 'trade') {
      const now = Date.now();
      const stillPending = state.boardState.pendingTrades?.some(
        (t) => t.id === task.tradeId && t.toPlayerId === botId && t.expiresAt > now,
      );
      if (stillPending && schedulerHooks.onIncomingTrade) {
        acted = schedulerHooks.onIncomingTrade(io, room, botId, task.tradeId);
      }
    } else {
      acted = executeBotTurnStep(io, room, botId);
    }

    if (!acted) {
      // Roll back the speculative increment and re-evaluate in case a different
      // task became pending for this bot while the stale timer was waiting.
      counter.actionCount = Math.max(0, counter.actionCount - 1);
      scheduleBotReactions(io, room);
    }
  }, delayMs);

  room.botTimers.set(botId, timer);
  scheduledTasks.set(botId, task);
};

// Inspect room state and schedule delayed reactions for any bot-controlled players
// that currently need to act.
export const scheduleBotReactions = (io: AppServer, room: Room): void => {
  const { state } = room;
  if (!state.boardState.gameStarted || state.boardState.winner) return;
  if (isRoomEmpty(io, room.id) && !room.botInstantMode) return;

  // Keep loop counter in sync with the current turn phase.
  const counter = getLoopCounter(room);
  if (counter.actionCount >= MAX_BOT_ACTIONS_PER_TURN) return;

  const scheduledTasks = getScheduledTasks(room);

  Object.keys(state.players).forEach((playerId) => {
    if (!isBotControlled(state.players[playerId])) return;

    const task = getBotPendingTask(room, playerId);
    if (!task) {
      if (room.botTimers.has(playerId)) {
        cancelBotTimer(room, playerId);
        scheduledTasks.delete(playerId);
      }
      return;
    }

    if (room.botTimers.has(playerId)) {
      const existingTask = scheduledTasks.get(playerId);
      if (tasksMatch(existingTask, task)) return;
      // Stale or lower-priority task was superseded: cancel and reschedule.
      cancelBotTimer(room, playerId);
      scheduledTasks.delete(playerId);
    }

    const delayMs = computeDelayMs(room, playerId, task);
    scheduleSingleBot(io, room, playerId, task, delayMs);
  });
};
