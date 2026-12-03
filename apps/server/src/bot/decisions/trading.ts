import {
  mortgageInterest,
  unmortgageCost,
  type GameState,
  type LoadedPack,
  type TradeProposalInput,
  type TradeSide,
} from '@monopoly/shared';
import {
  executeAcceptTrade,
  executeDeclineTrade,
  executeProposeTrade,
  validateTradeSide,
} from '../../actions/trading';
import { groupHasBuildings, ownsFullGroup } from '../../game';
import type { BotMemory, Room } from '../../rooms';
import type { AppServer } from '../../socket/types';
import { getBotConfig, isBotControlled, type BotConfig } from '../config';
import {
  getOrCreateBotMemory,
  makeTradePairKey,
  recordRejectedTrade,
} from '../memory';
import {
  getColorGroupRoiScore,
  getDesiredCashReserve,
} from '../valuation';

export { getOrCreateBotMemory, makeTradePairKey, recordRejectedTrade };

export interface BotTradeOptions {
  random?: () => number;
  configOverride?: Partial<BotConfig>;
}

export interface TradeEvaluation {
  giveValue: number;
  receiveValue: number;
  effectiveReceiveValue: number;
  netDelta: number;
  botCompletesMonopoly: boolean;
  botBreaksMonopoly: boolean;
  opponentCompletesMonopoly: boolean;
  shouldAccept: boolean;
}

const HUMAN_TARGET_COOLDOWN_TURNS = 2;
const BOT_TARGET_COOLDOWN_TURNS = 3;
const REJECTED_PAIR_COOLDOWN_TURNS = 5;

const getJailCardValue = (config: BotConfig): number => {
  if (config.difficulty === 'easy') return 50;
  if (config.difficulty === 'hard') return 70;
  return 60;
};

// Base strategic value of a single tile for trade evaluation, intentionally
// excluding monopoly-completion, monopoly-breaking, and opponent-blocking bonuses
// (which `evaluateTradeDelta` computes once on the post-trade portfolio so there
// is no double-counting or phantom bonus on same-group swaps).
const getTileTradeValue = (
  state: GameState,
  playerId: string,
  tileID: number,
  pack: LoadedPack,
  config: BotConfig,
  excludeTiles: Set<number> = new Set(),
): number => {
  const tile = pack.tiles[tileID];
  if (!tile) return 0;
  const basePrice = tile.price ?? 0;
  let value = basePrice;

  if (tile.tileType === 'normal' && tile.color) {
    const group = pack.colorGroups[tile.color] ?? [];
    const otherOwned = group.filter(
      (idx) => idx !== tileID && !excludeTiles.has(idx) && state.boardState.ownedProps[idx]?.id === playerId,
    ).length;
    if (otherOwned >= 1) {
      value += basePrice * 0.25;
    }
    if (config.prioritizeHighRoiGroups) {
      value += getColorGroupRoiScore(tile.color, pack) * 15;
    }
  } else if (tile.tileType === 'railroad') {
    let ownedRailroads = 0;
    pack.tiles.forEach((candidate, idx) => {
      if (
        idx !== tileID
        && !excludeTiles.has(idx)
        && candidate.tileType === 'railroad'
        && state.boardState.ownedProps[idx]?.id === playerId
      ) {
        ownedRailroads += 1;
      }
    });
    value += ownedRailroads * 60;
  } else if (tile.tileType === 'company') {
    const ownsOtherCompany = pack.tiles.some(
      (candidate, idx) => (
        idx !== tileID
        && !excludeTiles.has(idx)
        && candidate.tileType === 'company'
        && state.boardState.ownedProps[idx]?.id === playerId
      ),
    );
    if (ownsOtherCompany) {
      value += 40;
    }
  }

  const owned = state.boardState.ownedProps[tileID];
  if (owned?.mortgaged && basePrice > 0) {
    value -= unmortgageCost(basePrice);
    // Keep a small positive strategic floor so mortgaged tiles aren't treated as free/negative.
    value = Math.max(Math.round(basePrice * 0.2), value);
  }
  return Math.max(0, Math.round(value));
};

// Return color groups that `playerId` would newly complete after losing `lostTiles`
// and gaining `gainedTiles`.
const getNewlyCompletedMonopolies = (
  state: GameState,
  playerId: string,
  lostTiles: number[],
  gainedTiles: number[],
  pack: LoadedPack,
): string[] => {
  if (gainedTiles.length === 0) return [];
  const lostSet = new Set(lostTiles);
  const gainedSet = new Set(gainedTiles);
  const completed: string[] = [];

  for (const [color, group] of Object.entries(pack.colorGroups)) {
    if (group.length === 0) continue;
    if (ownsFullGroup(state, playerId, color, pack)) continue;
    const ownsAllAfter = group.every((tileID) => {
      if (lostSet.has(tileID)) return false;
      if (gainedSet.has(tileID)) return true;
      return state.boardState.ownedProps[tileID]?.id === playerId;
    });
    if (ownsAllAfter) {
      completed.push(color);
    }
  }
  return completed;
};

// True if giving away `lostTiles` breaks any currently owned monopoly of `playerId`.
const breaksExistingMonopoly = (
  state: GameState,
  playerId: string,
  lostTiles: number[],
  pack: LoadedPack,
): boolean => {
  for (const tileID of lostTiles) {
    const tile = pack.tiles[tileID];
    if (tile?.tileType === 'normal' && tile.color && ownsFullGroup(state, playerId, tile.color, pack)) {
      return true;
    }
  }
  return false;
};

const getMonopolyCompletionBonus = (color: string, pack: LoadedPack): number => {
  const roi = getColorGroupRoiScore(color, pack);
  // Scales cleanly in the +250..+500 range based on color group ROI.
  return Math.min(500, Math.max(250, Math.round(250 + roi * 30)));
};

// Evaluate portfolio value change for `botId` (giving `give`, receiving `receive`).
export const evaluateTradeDelta = (
  state: GameState,
  botId: string,
  give: TradeSide,
  receive: TradeSide,
  pack: LoadedPack,
  config: BotConfig,
  counterpartyId?: string,
): TradeEvaluation => {
  const jailVal = getJailCardValue(config);
  const lostSet = new Set(give.properties);

  let giveValue = give.cash + give.jailCards * jailVal;
  for (const tileID of give.properties) {
    giveValue += getTileTradeValue(state, botId, tileID, pack, config, lostSet);
  }

  const botBreaksMonopoly = breaksExistingMonopoly(state, botId, give.properties, pack);
  if (botBreaksMonopoly) {
    giveValue += 400;
  }

  let receiveValue = receive.cash + receive.jailCards * jailVal;
  for (const tileID of receive.properties) {
    receiveValue += getTileTradeValue(state, botId, tileID, pack, config, lostSet);
  }

  const botNewMonopolies = getNewlyCompletedMonopolies(
    state,
    botId,
    give.properties,
    receive.properties,
    pack,
  );
  const botCompletesMonopoly = botNewMonopolies.length > 0;
  for (const color of botNewMonopolies) {
    receiveValue += getMonopolyCompletionBonus(color, pack);
  }

  // Determine if the counterparty (or any opponent if unspecified) completes a monopoly.
  let opponentNewMonopolies: string[] = [];
  if (counterpartyId) {
    opponentNewMonopolies = getNewlyCompletedMonopolies(
      state,
      counterpartyId,
      receive.properties,
      give.properties,
      pack,
    );
  } else {
    const opponentIds = Object.keys(state.players).filter((id) => id !== botId);
    for (const oppId of opponentIds) {
      const oppMonopolies = getNewlyCompletedMonopolies(
        state,
        oppId,
        receive.properties,
        give.properties,
        pack,
      );
      if (oppMonopolies.length > 0) {
        opponentNewMonopolies = oppMonopolies;
        break;
      }
    }
  }
  const opponentCompletesMonopoly = opponentNewMonopolies.length > 0;

  let effectiveReceiveValue = receiveValue;
  if (config.tradeProtectOpponentMonopoly && opponentCompletesMonopoly && !botCompletesMonopoly) {
    const maxGivenPrice = give.properties.reduce(
      (max, tileID) => Math.max(max, pack.tiles[tileID]?.price ?? 0),
      0,
    );
    const opponentMonopolyPenalty = Math.max(500, Math.round(maxGivenPrice * 2.5));
    effectiveReceiveValue -= opponentMonopolyPenalty;
  }

  const netDelta = Math.round(effectiveReceiveValue - giveValue);

  let shouldAccept: boolean;
  if (giveValue <= 0) {
    shouldAccept = effectiveReceiveValue > 0;
  } else {
    shouldAccept = effectiveReceiveValue >= giveValue * config.tradeAcceptanceThreshold;
  }

  return {
    giveValue: Math.round(giveValue),
    receiveValue: Math.round(receiveValue),
    effectiveReceiveValue: Math.round(effectiveReceiveValue),
    netDelta,
    botCompletesMonopoly,
    botBreaksMonopoly,
    opponentCompletesMonopoly,
    shouldAccept,
  };
};

// Evaluate and accept or decline an incoming pending trade addressed to `botId`.
export const executeBotIncomingTradeStep = (
  io: AppServer,
  room: Room,
  botId: string,
  tradeId: string,
  options: BotTradeOptions = {},
): boolean => {
  const { state, pack } = room;
  if (!state.boardState.gameStarted || state.boardState.winner) return false;

  const player = state.players[botId];
  if (!player || !isBotControlled(player)) return false;

  const now = Date.now();
  const trade = state.boardState.pendingTrades?.find(
    (t) => t.id === tradeId && t.toPlayerId === botId && t.expiresAt > now,
  );
  if (!trade) return false;

  // Re-validate both sides before deciding.
  const fromErr = validateTradeSide(state, trade.fromPlayerId, trade.offer, pack);
  const toErr = validateTradeSide(state, trade.toPlayerId, trade.request, pack);
  if (fromErr || toErr) {
    executeDeclineTrade(io, room, botId, tradeId);
    return true;
  }

  const baseConfig = getBotConfig(player);
  const config: BotConfig = options.configOverride
    ? { ...baseConfig, ...options.configOverride }
    : baseConfig;

  const evaluation = evaluateTradeDelta(
    state,
    botId,
    trade.request,
    trade.offer,
    pack,
    config,
    trade.fromPlayerId,
  );

  // Account for mandatory 10% mortgage transfer fees on incoming mortgaged properties
  // so a bot never accepts a trade that immediately pushes it into debt/bankruptcy.
  const incomingMortgageFees = trade.offer.properties.reduce((sum, tileID) => {
    const owned = state.boardState.ownedProps[tileID];
    const tile = pack.tiles[tileID];
    if (owned?.mortgaged && tile?.price) {
      return sum + mortgageInterest(tile.price);
    }
    return sum;
  }, 0);
  const netCashAfterTrade = (
    player.accountBalance + trade.offer.cash - trade.request.cash - incomingMortgageFees
  );
  const reserve = getDesiredCashReserve(state, botId, pack, config);
  const cashOk = (
    netCashAfterTrade >= 0
    && (
      (trade.request.cash === 0 && incomingMortgageFees === 0)
      || evaluation.botCompletesMonopoly
      || netCashAfterTrade >= reserve
    )
  );

  if (evaluation.shouldAccept && cashOk) {
    return executeAcceptTrade(io, room, botId, tradeId) === undefined;
  }

  // `executeDeclineTrade` records the rejected pair in `room.botMemory`.
  return executeDeclineTrade(io, room, botId, tradeId) === undefined;
};

// Return all properties owned by `playerId` that have no buildings in their colour group.
export const getTradableProperties = (
  state: GameState,
  playerId: string,
  pack: LoadedPack,
): number[] => {
  const result: number[] = [];
  for (let tileID = 0; tileID < pack.tiles.length; tileID += 1) {
    const owned = state.boardState.ownedProps[tileID];
    if (!owned || owned.id !== playerId) continue;
    if (groupHasBuildings(state, tileID, pack)) continue;
    result.push(tileID);
  }
  return result;
};

const isInCompletedMonopoly = (
  state: GameState,
  playerId: string,
  tileID: number,
  pack: LoadedPack,
): boolean => {
  const tile = pack.tiles[tileID];
  return Boolean(
    tile?.tileType === 'normal'
    && tile.color
    && ownsFullGroup(state, playerId, tile.color, pack),
  );
};

// Find all missing single tiles that would complete a color group monopoly for `botId`.
const findMonopolyTargets = (
  state: GameState,
  botId: string,
  pack: LoadedPack,
): Array<{ color: string; tileID: number; ownerId: string; roi: number }> => {
  const targets: Array<{ color: string; tileID: number; ownerId: string; roi: number }> = [];

  for (const [color, group] of Object.entries(pack.colorGroups)) {
    if (group.length < 2) continue;
    const missing = group.filter((idx) => state.boardState.ownedProps[idx]?.id !== botId);
    if (missing.length !== 1) continue;
    const wantedTile = missing[0];
    const ownerId = state.boardState.ownedProps[wantedTile]?.id;
    if (!ownerId || ownerId === botId || !state.players[ownerId]) continue;
    if (groupHasBuildings(state, wantedTile, pack)) continue;
    targets.push({
      color,
      tileID: wantedTile,
      ownerId,
      roi: getColorGroupRoiScore(color, pack),
    });
  }

  targets.sort((a, b) => b.roi - a.roi);
  return targets;
};

const isPairOnCooldown = (
  memory: BotMemory,
  targetId: string,
  offerProps: number[],
  requestProps: number[],
): boolean => {
  const key = makeTradePairKey(targetId, offerProps, requestProps);
  const rejectedTurn = memory.rejectedTradePairs.get(key);
  if (rejectedTurn === undefined) return false;
  return memory.turnsPlayed - rejectedTurn < REJECTED_PAIR_COOLDOWN_TURNS;
};

const isTargetOnCooldown = (
  state: GameState,
  memory: BotMemory,
  targetId: string,
): boolean => {
  const lastTurn = memory.lastTradeTurnByTarget.get(targetId);
  if (lastTurn === undefined) return false;
  const cooldown = isBotControlled(state.players[targetId])
    ? BOT_TARGET_COOLDOWN_TURNS
    : HUMAN_TARGET_COOLDOWN_TURNS;
  return memory.turnsPlayed - lastTurn < cooldown;
};

const getCashBuyoutMultiplier = (config: BotConfig): number => {
  if (config.difficulty === 'easy') return 1.3;
  if (config.difficulty === 'hard') return 1.7;
  return 1.5;
};

const trySendProposal = (
  io: AppServer,
  room: Room,
  botId: string,
  input: TradeProposalInput,
  memory: BotMemory,
): boolean => {
  const { state, pack } = room;
  if (isPairOnCooldown(memory, input.toPlayerId, input.offer.properties, input.request.properties)) {
    return false;
  }
  if (validateTradeSide(state, botId, input.offer, pack) !== undefined) {
    return false;
  }
  if (validateTradeSide(state, input.toPlayerId, input.request, pack) !== undefined) {
    return false;
  }
  const err = executeProposeTrade(io, room, botId, input);
  if (err === undefined) {
    memory.lastTradeTurnByTarget.set(input.toPlayerId, memory.turnsPlayed);
    return true;
  }
  return false;
};

// Proactively look for a mutually beneficial swap or cash buyout to complete a monopoly.
// Supports both human and bot counterparties with anti-spam cooldowns.
export const maybeProposeTrade = (
  io: AppServer,
  room: Room,
  botId: string,
  options: BotTradeOptions = {},
): boolean => {
  const { state, pack } = room;
  if (!state.boardState.gameStarted || state.boardState.winner) return false;

  const bot = state.players[botId];
  if (!bot || !isBotControlled(bot)) return false;

  const baseConfig = getBotConfig(bot);
  const config: BotConfig = options.configOverride
    ? { ...baseConfig, ...options.configOverride }
    : baseConfig;
  const random = options.random ?? Math.random;

  if (random() >= config.proposeTradeChance) {
    return false;
  }

  const now = Date.now();
  const activeTrades = (state.boardState.pendingTrades ?? []).filter((t) => t.expiresAt > now);

  // At most 1 active outgoing trade per bot.
  if (activeTrades.some((t) => t.fromPlayerId === botId)) {
    return false;
  }

  // At most 1 active bot-to-bot trade in the room at a time.
  const hasActiveBotToBotTrade = activeTrades.some(
    (t) => isBotControlled(state.players[t.fromPlayerId]) && isBotControlled(state.players[t.toPlayerId]),
  );

  const memory = getOrCreateBotMemory(room, botId);
  const reserve = getDesiredCashReserve(state, botId, pack, config);
  const surplusCash = Math.max(0, bot.accountBalance - reserve);

  const monopolyTargets = findMonopolyTargets(state, botId, pack);
  if (monopolyTargets.length === 0) return false;

  const myTradable = getTradableProperties(state, botId, pack).filter(
    (tileID) => !isInCompletedMonopoly(state, botId, tileID, pack),
  );

  for (const target of monopolyTargets) {
    const targetPlayer = state.players[target.ownerId];
    if (!targetPlayer) continue;

    const targetIsBot = isBotControlled(targetPlayer);
    if (targetIsBot && (!config.allowBotToBotTrades || hasActiveBotToBotTrade)) {
      continue;
    }
    if (isTargetOnCooldown(state, memory, target.ownerId)) {
      continue;
    }

    const wantedTile = pack.tiles[target.tileID];
    const wantedPrice = wantedTile?.price ?? 0;

    // Candidate spare tiles from bot (not in the same group as wantedTile).
    const spareTiles = myTradable.filter((tileID) => {
      const tile = pack.tiles[tileID];
      return !(tile?.tileType === 'normal' && tile.color === target.color);
    });

    // Score each spare tile by how valuable it is to the target (monopoly completion first!).
    const targetConfig = getBotConfig(targetPlayer);
    const rankedSpare = spareTiles
      .map((tileID) => {
        const completesTarget = getNewlyCompletedMonopolies(
          state,
          target.ownerId,
          [target.tileID],
          [tileID],
          pack,
        ).length > 0;
        const targetVal = getTileTradeValue(state, target.ownerId, tileID, pack, targetConfig);
        return { tileID, completesTarget, targetVal };
      })
      .sort((a, b) => {
        if (a.completesTarget !== b.completesTarget) return a.completesTarget ? -1 : 1;
        return b.targetVal - a.targetVal;
      });

    // Strategy 1: Mutual swap (1-for-1, then 2-for-1).
    for (const candidate of rankedSpare) {
      const offerTile = pack.tiles[candidate.tileID];
      const offerPrice = offerTile?.price ?? 0;
      const priceDiff = wantedPrice - offerPrice;

      let offerCash = 0;
      let requestCash = 0;
      if (priceDiff > 0) {
        offerCash = Math.min(surplusCash, Math.round(priceDiff));
      } else if (priceDiff < 0 && !candidate.completesTarget) {
        requestCash = Math.min(targetPlayer.accountBalance, Math.round(-priceDiff * 0.5));
      }

      const offer: TradeSide = { properties: [candidate.tileID], cash: offerCash, jailCards: 0 };
      const request: TradeSide = { properties: [target.tileID], cash: requestCash, jailCards: 0 };

      const botEval = evaluateTradeDelta(state, botId, offer, request, pack, config, target.ownerId);
      if (botEval.shouldAccept && trySendProposal(io, room, botId, {
        toPlayerId: target.ownerId,
        offer,
        request,
      }, memory)) {
        return true;
      }
    }

    // 2-for-1 swap if bot has at least 2 spare tiles and 1-for-1 wasn't sent.
    if (rankedSpare.length >= 2) {
      const pair = [rankedSpare[0].tileID, rankedSpare[1].tileID];
      const offer: TradeSide = { properties: pair, cash: 0, jailCards: 0 };
      const request: TradeSide = { properties: [target.tileID], cash: 0, jailCards: 0 };
      const botEval = evaluateTradeDelta(state, botId, offer, request, pack, config, target.ownerId);
      if (botEval.shouldAccept && trySendProposal(io, room, botId, {
        toPlayerId: target.ownerId,
        offer,
        request,
      }, memory)) {
        return true;
      }
    }

    // Strategy 2: Cash buyout (1.3x–1.7x effective value from surplus cash, discounted if mortgaged).
    if (wantedPrice > 0) {
      const isMortgaged = Boolean(state.boardState.ownedProps[target.tileID]?.mortgaged);
      const effectiveWantedPrice = isMortgaged
        ? Math.max(Math.round(wantedPrice * 0.4), wantedPrice - unmortgageCost(wantedPrice))
        : wantedPrice;
      const desiredOffer = Math.round(effectiveWantedPrice * getCashBuyoutMultiplier(config));
      const minOffer = Math.round(effectiveWantedPrice * 1.2);
      const cashOffer = Math.min(surplusCash, desiredOffer);
      if (cashOffer >= minOffer && cashOffer <= bot.accountBalance) {
        const offer: TradeSide = { properties: [], cash: cashOffer, jailCards: 0 };
        const request: TradeSide = { properties: [target.tileID], cash: 0, jailCards: 0 };
        if (trySendProposal(io, room, botId, {
          toPlayerId: target.ownerId,
          offer,
          request,
        }, memory)) {
          return true;
        }
      }
    }
  }

  return false;
};

// Strategy 3: Emergency liquidation trade (hard bot with pending debt and nothing left to mortgage/sell).
// Tries to sell a tradable property for cash to cover `debtAmount` before declaring bankruptcy.
export const tryEmergencyLiquidationTrade = (
  io: AppServer,
  room: Room,
  botId: string,
  debtAmount: number,
  options: BotTradeOptions = {},
): boolean => {
  const { state, pack } = room;
  const bot = state.players[botId];
  if (!bot || !isBotControlled(bot)) return false;

  const baseConfig = getBotConfig(bot);
  const config: BotConfig = options.configOverride
    ? { ...baseConfig, ...options.configOverride }
    : baseConfig;
  if (!config.allowEmergencyLiquidationTrade) return false;

  const neededCash = Math.max(1, debtAmount - bot.accountBalance);
  const myTradable = getTradableProperties(state, botId, pack);
  if (myTradable.length === 0) return false;

  const now = Date.now();
  const activeTrades = (state.boardState.pendingTrades ?? []).filter((t) => t.expiresAt > now);
  if (activeTrades.some((t) => t.fromPlayerId === botId)) return false;

  const solventTargets = Object.keys(state.players).filter((id) => (
    id !== botId && state.players[id].accountBalance >= neededCash
  ));
  if (solventTargets.length === 0) return false;

  const memory = getOrCreateBotMemory(room, botId);

  // Prefer selling cheaper properties first rather than sacrificing high-value tiles.
  const sortedTiles = [...myTradable].sort(
    (a, b) => (pack.tiles[a]?.price ?? 0) - (pack.tiles[b]?.price ?? 0),
  );

  for (const tileID of sortedTiles) {
    for (const targetId of solventTargets) {
      const target = state.players[targetId];
      if (!target) continue;
      const askCash = Math.min(target.accountBalance, neededCash);
      const offer: TradeSide = { properties: [tileID], cash: 0, jailCards: 0 };
      const request: TradeSide = { properties: [], cash: askCash, jailCards: 0 };
      if (trySendProposal(io, room, botId, {
        toPlayerId: targetId,
        offer,
        request,
      }, memory)) {
        return true;
      }
    }
  }

  return false;
};
