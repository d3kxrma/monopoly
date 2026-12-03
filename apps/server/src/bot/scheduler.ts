import { executeCancelTrade } from '../actions/trading';
import { hasPendingBlockers } from '../game';
import {
  cancelBotTimer,
  clearBotTimers,
  getRoom,
  type Room,
} from '../rooms';
import { isRoomEmpty } from '../socket/offline';
import type { AppServer } from '../socket/types';
import { getBotConfig, isBotControlled } from './config';
import { executeBotAuctionStep, hasBotPassedInAuction } from './decisions/auction';
import { executeBotIncomingTradeStep } from './decisions/trading';
import { executeBotTurnStep } from './decisions/turn';
import { getOrInitBotTurnState } from './memory';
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

// Maximum time a bot waits for a human to respond to an emergency liquidation trade.
const EMERGENCY_HUMAN_TRADE_WAIT_MS = 20_000;

export const resetBotLoopCounter = (room: Room): void => {
  room.botTurnState = undefined;
};

type BotTask =
  | { kind: 'auction'; phase: 'preparing' | 'bidding'; tileID: number; highestBid: number }
  | { kind: 'debt' }
  | { kind: 'waitEmergencyTrade'; tradeId: string; wakeAt: number }
  | { kind: 'mortgage' }
  | { kind: 'trade'; tradeId: string }
  | { kind: 'turn'; isCardApply: boolean };

const tasksMatch = (a: BotTask | undefined, b: BotTask): boolean => {
  if (!a || a.kind !== b.kind) return false;
  if (a.kind === 'auction' && b.kind === 'auction') {
    return (
      a.phase === b.phase
      && a.tileID === b.tileID
      && (a.phase === 'preparing' || a.highestBid === b.highestBid)
    );
  }
  if (a.kind === 'trade' && b.kind === 'trade') return a.tradeId === b.tradeId;
  if (a.kind === 'waitEmergencyTrade' && b.kind === 'waitEmergencyTrade') {
    return a.tradeId === b.tradeId;
  }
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

const getAuctionHandler = () => schedulerHooks.onAuction ?? executeBotAuctionStep;
const getIncomingTradeHandler = () => (
  schedulerHooks.onIncomingTrade ?? executeBotIncomingTradeStep
);

const needsAuctionAction = (room: Room, botId: string): boolean => {
  const { auction } = room.state.boardState;
  if (!auction) return false;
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
  if (needsAuctionAction(room, botId) && boardState.auction) {
    return {
      kind: 'auction',
      phase: boardState.auction.phase,
      tileID: boardState.auction.tileID,
      highestBid: boardState.auction.highestBid,
    };
  }

  // 2. Recipients of active pending trades
  const now = Date.now();
  const incomingTrade = boardState.pendingTrades?.find(
    (t) => t.toPlayerId === botId && t.expiresAt > now,
  );
  if (incomingTrade) {
    return { kind: 'trade', tradeId: incomingTrade.id };
  }

  // 3. Players with pending debts or pending mortgage decisions
  if (boardState.pendingDebts?.some((d) => d.debtorId === botId)) {
    // If this bot just sent an emergency liquidation trade, wait for the target
    // to respond, with a bounded timeout so the game can never deadlock.
    const memory = room.botMemory.get(botId);
    const activeEmergencyTrade = memory?.emergencyTradeTried
      ? boardState.pendingTrades?.find((t) => t.fromPlayerId === botId && t.expiresAt > now)
      : undefined;
    if (activeEmergencyTrade) {
      const targetIsBot = isBotControlled(state.players[activeEmergencyTrade.toPlayerId]);
      const wakeAt = targetIsBot
        ? activeEmergencyTrade.expiresAt + 50
        : Math.min(activeEmergencyTrade.expiresAt + 50, now + EMERGENCY_HUMAN_TRADE_WAIT_MS);
      return { kind: 'waitEmergencyTrade', tradeId: activeEmergencyTrade.id, wakeAt };
    }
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

const randomInRange = (minMs: number, maxMs: number): number => (
  Math.round(minMs + Math.random() * (maxMs - minMs))
);

const computeDelayMs = (room: Room, botId: string, task: BotTask): number => {
  const instant = Boolean(room.botInstantMode);
  if (task.kind === 'waitEmergencyTrade') {
    // In instant mode, give a bot target 10ms (since its trade reaction runs at 0ms)
    // before cancelling an unanswered emergency trade.
    return instant ? 10 : Math.max(50, task.wakeAt - Date.now());
  }
  if (instant) return 0;

  const config = getBotConfig(room.state.players[botId]);
  const waitMs = Math.max(0, room.botWaitUntil - Date.now());

  if (task.kind === 'auction') {
    if (task.phase === 'preparing') {
      return waitMs + randomInRange(800, 2000);
    }
    // Bot already dropped out of this auction: re-pass immediately on new bids.
    if (hasBotPassedInAuction(room.state.boardState.auction, botId)) {
      return 0;
    }
    return waitMs + randomInRange(1000, 2500);
  }
  if (task.kind === 'turn' && task.isCardApply) {
    return waitMs + estimateCardReadDelayMs(config, false);
  }
  if (task.kind === 'trade') {
    return waitMs + randomInRange(2000, 4000);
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
    const counter = getOrInitBotTurnState(room);
    if (counter.actionCount >= MAX_BOT_ACTIONS_PER_TURN) {
      return;
    }

    // Increment before invoking the action so synchronous broadcastRoomUpdate
    // calls inside the action see the updated count (avoids scheduling an extra no-op timer).
    counter.actionCount += 1;

    // Re-verify the task condition still holds before executing.
    let acted = false;
    if (task.kind === 'waitEmergencyTrade') {
      const stillPending = state.boardState.pendingTrades?.some(
        (t) => t.id === task.tradeId && t.fromPlayerId === botId,
      );
      if (stillPending) {
        acted = executeCancelTrade(io, room, botId, task.tradeId) === undefined;
      }
    } else if (task.kind === 'auction') {
      if (needsAuctionAction(room, botId)) {
        acted = getAuctionHandler()(io, room, botId);
      }
    } else if (task.kind === 'trade') {
      const now = Date.now();
      const stillPending = state.boardState.pendingTrades?.some(
        (t) => t.id === task.tradeId && t.toPlayerId === botId && t.expiresAt > now,
      );
      if (stillPending) {
        acted = getIncomingTradeHandler()(io, room, botId, task.tradeId);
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
  const counter = getOrInitBotTurnState(room);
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
