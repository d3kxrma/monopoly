import type { GameState, LoadedPack } from '@monopoly/shared';
import {
  executeDeclineAuction,
  executeJoinAuction,
  executePassBid,
  executePlaceBid,
} from '../../actions/auction';
import type { Room } from '../../rooms';
import type { AppServer } from '../../socket/types';
import { getBotConfig, isBotControlled, type BotConfig } from '../config';
import { getDesiredCashReserve, wouldCompleteMonopoly } from '../valuation';

export interface BotAuctionOptions {
  random?: () => number;
  configOverride?: Partial<BotConfig>;
}

const opponentNeedsTileForMonopoly = (
  state: GameState,
  botId: string,
  tileID: number,
  pack: LoadedPack,
): boolean => {
  const tile = pack.tiles[tileID];
  if (!tile || tile.tileType !== 'normal' || !tile.color) return false;
  const group = pack.colorGroups[tile.color];
  if (!group || group.length < 2) return false;

  const opponentCounts = new Map<string, number>();
  for (const idx of group) {
    if (idx === tileID) continue;
    const ownerId = state.boardState.ownedProps[idx]?.id;
    if (ownerId && ownerId !== botId) {
      opponentCounts.set(ownerId, (opponentCounts.get(ownerId) ?? 0) + 1);
    }
  }

  return [...opponentCounts.values()].some((count) => count === group.length - 1);
};

// Compute the maximum amount `botId` is willing to bid on `tileID`.
export const calculateMaxBid = (
  state: GameState,
  botId: string,
  tileID: number,
  pack: LoadedPack,
  config: BotConfig,
): number => {
  const player = state.players[botId];
  const tile = pack.tiles[tileID];
  if (!player || !tile || !tile.price || tile.price <= 0) return 0;

  let limit = tile.price * config.auctionBaseMultiplier;

  if (wouldCompleteMonopoly(state, botId, tileID, pack)) {
    limit *= config.auctionMonopolyBonus;
  }

  if (config.auctionBlockOpponent && opponentNeedsTileForMonopoly(state, botId, tileID, pack)) {
    limit = Math.max(limit, tile.price * 1.35);
  }

  const reserve = getDesiredCashReserve(state, botId, pack, config);
  const available = Math.max(0, player.accountBalance - reserve);
  return Math.max(0, Math.floor(Math.min(limit, available)));
};

// Execute one auction decision ('preparing' join/decline or 'bidding' bid/pass) for `botId`.
// Returns `true` if an action was executed, `false` otherwise.
export const executeBotAuctionStep = (
  io: AppServer,
  room: Room,
  botId: string,
  options: BotAuctionOptions = {},
): boolean => {
  const { state, pack } = room;
  if (!state.boardState.gameStarted || state.boardState.winner) return false;

  const { auction } = state.boardState;
  if (!auction || !auction.active.includes(botId)) return false;

  const player = state.players[botId];
  if (!player || !isBotControlled(player)) return false;

  const baseConfig = getBotConfig(player);
  const config: BotConfig = options.configOverride
    ? { ...baseConfig, ...options.configOverride }
    : baseConfig;
  const random = options.random ?? Math.random;

  const tile = pack.tiles[auction.tileID];
  const tilePrice = tile?.price ?? auction.price ?? 0;
  const maxBid = calculateMaxBid(state, botId, auction.tileID, pack, config);

  if (auction.phase === 'preparing') {
    if (auction.joined.includes(botId) || auction.declinedInvite.includes(botId)) {
      return false;
    }
    const minWorthwhileBid = Math.max(10, Math.floor(tilePrice * 0.25));
    if (maxBid >= minWorthwhileBid) {
      return executeJoinAuction(io, room, botId) === undefined;
    }
    return executeDeclineAuction(io, room, botId) === undefined;
  }

  // 'bidding' phase
  if (auction.highestBidder === botId || auction.passed.includes(botId)) {
    return false;
  }

  // Sole remaining bidder with no bids yet: win for $1 instead of overpaying.
  if (auction.active.length === 1 && auction.highestBid === 0 && maxBid >= 1 && player.accountBalance >= 1) {
    return executePlaceBid(io, room, botId, 1) === undefined;
  }

  const jitter = Math.floor(random() * 11);
  const increment = Math.max(1, config.auctionBidIncrementMin) + jitter;
  const rawNextBid = auction.highestBid + increment;
  const nextBid = Math.min(rawNextBid, maxBid);

  if (nextBid > auction.highestBid && nextBid <= maxBid && nextBid <= player.accountBalance) {
    return executePlaceBid(io, room, botId, nextBid) === undefined;
  }

  return executePassBid(io, room, botId) === undefined;
};
