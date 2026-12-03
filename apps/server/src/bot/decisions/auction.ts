import type { Auction, GameState, LoadedPack } from '@monopoly/shared';
import {
  executeDeclineAuction,
  executeJoinAuction,
  executePassBid,
  executePlaceBid,
} from '../../actions/auction';
import type { Room } from '../../rooms';
import type { AppServer } from '../../socket/types';
import { getBotConfig, isBotControlled, type BotConfig } from '../config';
import {
  estimateWholeBoardDanger,
  getDesiredCashReserve,
  wouldBlockOpponentMonopoly,
  wouldCompleteMonopoly,
} from '../valuation';

// Track bots that have already passed once in a given auction instance so
// subsequent bids (which reset `auction.passed`) trigger an immediate, silent
// re-pass instead of repeating the pass log entry and adding extra delay.
const passedBotsByAuction = new WeakMap<Auction, Set<string>>();

export const hasBotPassedInAuction = (
  auction: Auction | null | undefined,
  botId: string,
): boolean => (
  Boolean(auction && passedBotsByAuction.get(auction)?.has(botId))
);

const markBotPassedInAuction = (auction: Auction, botId: string): void => {
  let set = passedBotsByAuction.get(auction);
  if (!set) {
    set = new Set();
    passedBotsByAuction.set(auction, set);
  }
  set.add(botId);
};

export interface BotAuctionOptions {
  random?: () => number;
  configOverride?: Partial<BotConfig>;
}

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

  const completesOwn = wouldCompleteMonopoly(state, botId, tileID, pack);
  if (completesOwn) {
    limit *= config.auctionMonopolyBonus;
  }

  const blocksOpponent = config.auctionBlockOpponent
    && wouldBlockOpponentMonopoly(state, botId, tileID, pack);
  if (blocksOpponent) {
    limit = Math.max(limit * 1.2, tile.price * 1.6);
  }

  const baseReserve = getDesiredCashReserve(state, botId, pack, config);
  let effectiveReserve = baseReserve;
  if (completesOwn || blocksOpponent) {
    effectiveReserve = Math.min(baseReserve, 50);
  } else if (
    config.useDynamicDangerReserve
    && estimateWholeBoardDanger(state, botId, pack).maxRent < 100
  ) {
    effectiveReserve = Math.min(baseReserve, 100);
  }
  const available = Math.max(0, player.accountBalance - effectiveReserve);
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

  const alreadyPassed = hasBotPassedInAuction(auction, botId);
  markBotPassedInAuction(auction, botId);
  return executePassBid(io, room, botId, alreadyPassed) === undefined;
};
