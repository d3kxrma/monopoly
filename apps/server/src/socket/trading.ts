import { randomUUID } from 'crypto';
import type { GameState, LoadedPack, TradeSide } from '@monopoly/shared';
import {
  enqueueMortgageDecision,
  groupHasBuildings,
  logNewMonopolies,
  recordTransaction,
  sendToLog,
} from '../game';
import { getRoom } from '../rooms';
import { reject, type AppServer, type AppSocket } from './types';

// Active trade proposals expire after 60 seconds.
const TRADE_TTL_MS = 60 * 1000;

const sanitizeTradeSide = (raw: TradeSide | undefined): TradeSide | null => {
  if (!raw || typeof raw !== 'object') return null;
  const cash = Number(raw.cash ?? 0);
  const jailCards = Number(raw.jailCards ?? 0);
  if (!Number.isInteger(cash) || cash < 0) return null;
  if (!Number.isInteger(jailCards) || jailCards < 0) return null;
  if (!Array.isArray(raw.properties)) return null;
  const props: number[] = [];
  const seen = new Set<number>();
  for (const p of raw.properties) {
    const id = Number(p);
    if (!Number.isInteger(id) || id < 0 || id >= 40) return null;
    if (!seen.has(id)) {
      seen.add(id);
      props.push(id);
    }
  }
  return { properties: props, cash, jailCards };
};

const pruneExpiredTrades = (state: GameState): void => {
  if (!state.boardState.pendingTrades) {
    state.boardState.pendingTrades = [];
    return;
  }
  const now = Date.now();
  state.boardState.pendingTrades = state.boardState.pendingTrades.filter(
    (t) => t.expiresAt > now,
  );
};

// Validate that `playerId` currently owns everything listed in `side`, has
// sufficient funds/jail cards, and none of the offered properties are in a
// colour group with standing buildings.
export const validateTradeSide = (
  state: GameState,
  playerId: string,
  side: TradeSide,
  pack: LoadedPack,
): string | undefined => {
  const player = state.players[playerId];
  if (!player) return 'rejected.offerGone';
  if (side.cash > player.accountBalance) return 'rejected.notEnoughMoney';
  if (side.jailCards > player.getOutOfJailCards) return 'rejected.noJailCard';
  for (const tileID of side.properties) {
    const owned = state.boardState.ownedProps[tileID];
    if (!owned || owned.id !== playerId) return 'rejected.notYours';
    if (groupHasBuildings(state, tileID, pack)) return 'rejected.sellHousesFirst';
  }
  return undefined;
};

export function registerTradingHandlers(io: AppServer, socket: AppSocket): void {
  // Propose a multi-asset trade (properties, cash, Get Out of Jail Free cards).
  socket.on('propose trade', (input) => {
    const room = getRoom(socket.data.roomId);
    if (!room || !input) return;
    const { state } = room;
    if (!state.boardState.gameStarted) { reject(socket, 'rejected.notStarted'); return; }
    if (state.boardState.winner) { reject(socket, 'rejected.gameOver'); return; }

    const fromId = socket.data.playerId;
    const toId = input.toPlayerId;
    const fromPlayer = state.players[fromId];
    const toPlayer = state.players[toId];
    if (!fromPlayer || !toPlayer || fromId === toId) {
      reject(socket, 'rejected.invalidTrade');
      return;
    }

    const offer = sanitizeTradeSide(input.offer);
    const request = sanitizeTradeSide(input.request);
    if (!offer || !request) {
      reject(socket, 'rejected.badAmount');
      return;
    }

    // Classic rule: no borrowing/lending money — at least one property or
    // Get Out of Jail Free card must be involved in the trade.
    const hasNonCashAsset = (
      offer.properties.length > 0
      || request.properties.length > 0
      || offer.jailCards > 0
      || request.jailCards > 0
    );
    if (!hasNonCashAsset) {
      reject(socket, 'rejected.tradeNeedsAsset');
      return;
    }

    const fromErr = validateTradeSide(state, fromId, offer, room.pack);
    if (fromErr) { reject(socket, fromErr); return; }
    const toErr = validateTradeSide(state, toId, request, room.pack);
    if (toErr) { reject(socket, toErr); return; }

    pruneExpiredTrades(state);
    state.boardState.pendingTrades!.push({
      id: randomUUID(),
      fromPlayerId: fromId,
      fromPlayerName: fromPlayer.name,
      toPlayerId: toId,
      toPlayerName: toPlayer.name,
      offer,
      request,
      expiresAt: Date.now() + TRADE_TTL_MS,
    });
    sendToLog(state, 'log.tradeProposed', { name: fromPlayer.name, target: toPlayer.name });
    io.to(room.id).emit('update', state);
  });

  // Recipient declines a pending trade.
  socket.on('decline trade', (tradeId) => {
    const room = getRoom(socket.data.roomId);
    if (!room || !tradeId) return;
    const { state } = room;
    pruneExpiredTrades(state);
    const trades = state.boardState.pendingTrades!;
    const idx = trades.findIndex((t) => t.id === tradeId && t.toPlayerId === socket.data.playerId);
    if (idx === -1) { reject(socket, 'rejected.offerGone'); return; }
    const [trade] = trades.splice(idx, 1);
    const declinerName = state.players[socket.data.playerId]?.name ?? trade.toPlayerName;
    io.to(trade.fromPlayerId).emit('trade declined', { tradeId, otherPlayerName: declinerName });
    io.to(room.id).emit('update', state);
  });

  // Proposer cancels their own pending trade.
  socket.on('cancel trade', (tradeId) => {
    const room = getRoom(socket.data.roomId);
    if (!room || !tradeId) return;
    const { state } = room;
    pruneExpiredTrades(state);
    const trades = state.boardState.pendingTrades!;
    const idx = trades.findIndex((t) => t.id === tradeId && t.fromPlayerId === socket.data.playerId);
    if (idx === -1) { reject(socket, 'rejected.offerGone'); return; }
    trades.splice(idx, 1);
    io.to(room.id).emit('update', state);
  });

  // Recipient accepts a pending trade: re-validate both sides, swap assets
  // atomically, and enqueue 10% mortgage-transfer decisions for mortgaged tiles.
  socket.on('accept trade', (tradeId) => {
    const room = getRoom(socket.data.roomId);
    if (!room || !tradeId) return;
    const { state } = room;
    pruneExpiredTrades(state);
    const trades = state.boardState.pendingTrades!;
    const idx = trades.findIndex((t) => t.id === tradeId && t.toPlayerId === socket.data.playerId);
    if (idx === -1) { reject(socket, 'rejected.offerGone'); return; }
    const [trade] = trades.splice(idx, 1);

    const fromPlayer = state.players[trade.fromPlayerId];
    const toPlayer = state.players[trade.toPlayerId];
    if (!fromPlayer || !toPlayer) {
      reject(socket, 'rejected.offerGone');
      io.to(room.id).emit('update', state);
      return;
    }

    const fromErr = validateTradeSide(state, trade.fromPlayerId, trade.offer, room.pack);
    if (fromErr) {
      reject(socket, fromErr);
      io.to(room.id).emit('update', state);
      return;
    }
    const toErr = validateTradeSide(state, trade.toPlayerId, trade.request, room.pack);
    if (toErr) {
      reject(socket, toErr);
      io.to(room.id).emit('update', state);
      return;
    }

    // 1. Transfer cash.
    const fromCashDelta = trade.request.cash - trade.offer.cash;
    const toCashDelta = trade.offer.cash - trade.request.cash;
    fromPlayer.accountBalance += fromCashDelta;
    toPlayer.accountBalance += toCashDelta;
    if (fromCashDelta !== 0) {
      recordTransaction(state, trade.fromPlayerId, fromCashDelta, 'tx.trade', { counterparty: toPlayer.name });
    }
    if (toCashDelta !== 0) {
      recordTransaction(state, trade.toPlayerId, toCashDelta, 'tx.trade', { counterparty: fromPlayer.name });
    }

    // 2. Transfer Get Out of Jail Free cards (preserving deck origins).
    const transferJailCards = (giver: typeof fromPlayer, receiver: typeof toPlayer, count: number): void => {
      if (count <= 0) return;
      giver.getOutOfJailCards -= count;
      receiver.getOutOfJailCards += count;
      if (giver.getOutOfJailCardDecks?.length) {
        if (!receiver.getOutOfJailCardDecks) receiver.getOutOfJailCardDecks = [];
        for (let i = 0; i < count; i += 1) {
          const origin = giver.getOutOfJailCardDecks.shift();
          if (origin) receiver.getOutOfJailCardDecks.push(origin);
        }
      }
    };
    transferJailCards(fromPlayer, toPlayer, trade.offer.jailCards);
    transferJailCards(toPlayer, fromPlayer, trade.request.jailCards);

    // 3. Transfer properties and enqueue 10% mortgage-transfer decisions.
    trade.offer.properties.forEach((tileID) => {
      const owned = state.boardState.ownedProps[tileID];
      owned.id = trade.toPlayerId;
      owned.color = toPlayer.color;
      if (owned.mortgaged) {
        enqueueMortgageDecision(state, trade.toPlayerId, tileID, room.pack);
      }
    });
    trade.request.properties.forEach((tileID) => {
      const owned = state.boardState.ownedProps[tileID];
      owned.id = trade.fromPlayerId;
      owned.color = fromPlayer.color;
      if (owned.mortgaged) {
        enqueueMortgageDecision(state, trade.fromPlayerId, tileID, room.pack);
      }
    });

    sendToLog(state, 'log.tradeCompleted', {
      name: fromPlayer.name,
      target: toPlayer.name,
    });
    logNewMonopolies(state, trade.toPlayerId, trade.offer.properties, room.pack);
    logNewMonopolies(state, trade.fromPlayerId, trade.request.properties, room.pack);
    io.to(trade.fromPlayerId).emit('trade accepted', {
      tradeId,
      otherPlayerName: toPlayer.name,
    });
    io.to(room.id).emit('update', state);
  });
}
