import {
  calculateIncomeTaxPercent,
  unmortgageCost,
  type GameState,
  type LoadedPack,
} from '@monopoly/shared';
import {
  calculateNetWorth,
  groupHasBuildings,
  hasPendingBlockers,
  ownsFullGroup,
} from '../../game';
import type { Room } from '../../rooms';
import type { AppServer } from '../../socket/types';
import { executeDeclineProperty } from '../../actions/auction';
import {
  executeBuildHouse,
  executeMortgageProperty,
  executeSellHouse,
  executeUnmortgageProperty,
} from '../../actions/building';
import { executePayBail, executeUseJailCard } from '../../actions/jail';
import {
  executeApplyCard,
  executeBuyProperty,
  executeChooseIncomeTax,
  executeDeclareBankruptcy,
  executeDrawCard,
  executePayDebt,
  executeResolveMortgageDecision,
  executeRollDice,
} from '../../actions/turn';
import { getBotConfig, isBotControlled, type BotConfig } from '../config';
import { getOrCreateBotMemory, getOrInitBotTurnState } from '../memory';
import {
  estimateBoardDanger,
  estimateWholeBoardDanger,
  evaluateTileStrategicValue,
  getColorGroupRoiScore,
  getDesiredCashReserve,
  wouldBlockOpponentMonopoly,
  wouldCompleteMonopoly,
} from '../valuation';
import { maybeProposeTrade, tryEmergencyLiquidationTrade } from './trading';

export interface BotTurnOptions {
  random?: () => number;
  configOverride?: Partial<BotConfig>;
}

const maxPreRollBuildsForDifficulty = (difficulty: BotConfig['difficulty']): number => {
  if (difficulty === 'easy') return 2;
  if (difficulty === 'medium') return 4;
  return 6;
};

const isTileValuable = (
  state: GameState,
  botId: string,
  tileID: number,
  pack: LoadedPack,
): boolean => {
  const tile = pack.tiles[tileID];
  if (!tile) return false;
  if (tile.tileType === 'railroad') return true;
  if (tile.tileType === 'normal' && tile.color) {
    if (ownsFullGroup(state, botId, tile.color, pack)) return true;
    const group = pack.colorGroups[tile.color] ?? [];
    const ownedCount = group.filter((idx) => state.boardState.ownedProps[idx]?.id === botId).length;
    if (ownedCount >= 2) return true;
  }
  return false;
};

// Try to liquidate one asset for `botId` in priority order:
// 1. Mortgage singletons (non-monopoly tiles without buildings)
// 2. Sell a house from the lowest-ROI built group (respecting even selling)
// 3. Mortgage tiles belonging to completed monopolies (once buildings are gone)
const tryLiquidateOneAsset = (
  io: AppServer,
  room: Room,
  botId: string,
  config: BotConfig,
): boolean => {
  const { state, pack } = room;
  const singletonCandidates: number[] = [];
  const monopolyCandidates: number[] = [];

  for (let tileID = 0; tileID < pack.tiles.length; tileID += 1) {
    const owned = state.boardState.ownedProps[tileID];
    const tile = pack.tiles[tileID];
    if (!owned || owned.id !== botId || owned.mortgaged || !tile?.price) continue;
    if (groupHasBuildings(state, tileID, pack)) continue;

    const inMonopoly = Boolean(
      tile.tileType === 'normal'
      && tile.color
      && ownsFullGroup(state, botId, tile.color, pack),
    );
    if (inMonopoly) {
      monopolyCandidates.push(tileID);
    } else {
      singletonCandidates.push(tileID);
    }
  }

  // 1a. Mortgage lowest-value singleton first.
  if (singletonCandidates.length > 0) {
    singletonCandidates.sort(
      (a, b) => evaluateTileStrategicValue(state, botId, a, pack, config)
        - evaluateTileStrategicValue(state, botId, b, pack, config),
    );
    for (const tileID of singletonCandidates) {
      if (executeMortgageProperty(io, room, botId, tileID) === undefined) {
        return true;
      }
    }
  }

  // 1b. Sell a house from the lowest-ROI built color group (respecting maxHouses).
  const builtGroups: Array<{ color: string; roi: number; tileID: number }> = [];
  Object.entries(pack.colorGroups).forEach(([color, group]) => {
    const maxHouses = Math.max(
      ...group.map((idx) => {
        const owned = state.boardState.ownedProps[idx];
        return owned?.id === botId ? owned.houses : 0;
      }),
    );
    if (maxHouses <= 0) return;
    const candidateTile = group.find((idx) => {
      const owned = state.boardState.ownedProps[idx];
      return owned?.id === botId && owned.houses === maxHouses;
    });
    if (candidateTile === undefined) return;
    builtGroups.push({
      color,
      roi: getColorGroupRoiScore(color, pack),
      tileID: candidateTile,
    });
  });

  if (builtGroups.length > 0) {
    builtGroups.sort((a, b) => a.roi - b.roi);
    for (const entry of builtGroups) {
      if (executeSellHouse(io, room, botId, entry.tileID) === undefined) {
        return true;
      }
    }
  }

  // 1c. Mortgage lowest-value monopoly tile once its buildings are sold.
  if (monopolyCandidates.length > 0) {
    monopolyCandidates.sort(
      (a, b) => evaluateTileStrategicValue(state, botId, a, pack, config)
        - evaluateTileStrategicValue(state, botId, b, pack, config),
    );
    for (const tileID of monopolyCandidates) {
      if (executeMortgageProperty(io, room, botId, tileID) === undefined) {
        return true;
      }
    }
  }

  return false;
};

// Try to unmortgage one valuable mortgaged tile when cash comfortably exceeds reserve.
const tryUnmortgageValuableTile = (
  io: AppServer,
  room: Room,
  botId: string,
  reserve: number,
  config: BotConfig,
): boolean => {
  const { state, pack } = room;
  const player = state.players[botId];
  if (!player) return false;

  const candidates: number[] = [];
  for (let tileID = 0; tileID < pack.tiles.length; tileID += 1) {
    const owned = state.boardState.ownedProps[tileID];
    const tile = pack.tiles[tileID];
    if (!owned || owned.id !== botId || !owned.mortgaged || !tile?.price) continue;
    if (!isTileValuable(state, botId, tileID, pack)) continue;
    const cost = unmortgageCost(tile.price);
    if (player.accountBalance >= cost && player.accountBalance - cost >= reserve) {
      candidates.push(tileID);
    }
  }

  if (candidates.length === 0) return false;
  candidates.sort(
    (a, b) => evaluateTileStrategicValue(state, botId, b, pack, config)
      - evaluateTileStrategicValue(state, botId, a, pack, config),
  );
  for (const tileID of candidates) {
    if (executeUnmortgageProperty(io, room, botId, tileID) === undefined) {
      return true;
    }
  }
  return false;
};

// Try to build one house on the highest-priority monopoly while respecting
// even-building rules, cash reserve, target house caps, and buildChancePerTurn.
const tryBuildHouse = (
  io: AppServer,
  room: Room,
  botId: string,
  reserve: number,
  config: BotConfig,
  random: () => number,
): boolean => {
  const { state, pack } = room;
  const player = state.players[botId];
  if (!player) return false;

  interface BuildCandidate {
    color: string;
    tileID: number;
    houseCost: number;
    minHouses: number;
    roi: number;
  }

  const allMonopolyGroups: BuildCandidate[] = [];
  Object.entries(pack.colorGroups).forEach(([color, group]) => {
    if (!ownsFullGroup(state, botId, color, pack)) return;
    if (group.some((idx) => state.boardState.ownedProps[idx]?.mortgaged)) return;
    const minHouses = Math.min(
      ...group.map((idx) => state.boardState.ownedProps[idx]?.houses ?? 0),
    );
    if (minHouses >= 5) return;
    const tileID = group.find((idx) => (state.boardState.ownedProps[idx]?.houses ?? 0) === minHouses);
    if (tileID === undefined) return;
    const tile = pack.tiles[tileID];
    if (!tile?.houseCost || !tile.rentTiers) return;
    allMonopolyGroups.push({
      color,
      tileID,
      houseCost: tile.houseCost,
      minHouses,
      roi: getColorGroupRoiScore(color, pack),
    });
  });

  if (allMonopolyGroups.length === 0) return false;

  // Hard difficulty targets 3 houses (optimal ROI) across all monopolies first,
  // then continues upgrading up to 5 (hotels).
  let effectiveCap = config.targetHousesPerStreet;
  if (
    config.prioritizeHighRoiGroups
    && config.targetHousesPerStreet < 5
    && allMonopolyGroups.every((c) => c.minHouses >= config.targetHousesPerStreet)
  ) {
    effectiveCap = 5;
  }

  const affordable = allMonopolyGroups.filter(
    (c) => (
      c.minHouses < effectiveCap
      && player.accountBalance >= c.houseCost
      && player.accountBalance - c.houseCost >= reserve
    ),
  );
  if (affordable.length === 0) return false;

  const turnState = getOrInitBotTurnState(room);
  if (turnState.preRollBuilds >= maxPreRollBuildsForDifficulty(config.difficulty)) {
    return false;
  }
  if (turnState.buildDecision === undefined) {
    turnState.buildDecision = random() < config.buildChancePerTurn;
  }
  if (!turnState.buildDecision) {
    return false;
  }

  if (config.prioritizeHighRoiGroups) {
    affordable.sort((a, b) => b.roi - a.roi);
  }

  for (const candidate of affordable) {
    if (executeBuildHouse(io, room, botId, candidate.tileID) === undefined) {
      turnState.preRollBuilds += 1;
      return true;
    }
  }
  return false;
};

const shouldStayInJail = (
  state: GameState,
  botId: string,
  pack: LoadedPack,
  config: BotConfig,
): boolean => {
  if (!config.stayInJailLateGame) return false;
  const exitDanger = estimateBoardDanger(state, botId, pack, 10);
  const wholeBoard = estimateWholeBoardDanger(state, botId, pack);
  return (
    exitDanger.maxRent >= 200
    || exitDanger.avgRent >= 40
    || wholeBoard.maxRent >= 250
    || wholeBoard.dangerousTiles >= 2
  );
};

// Execute at most ONE prioritized turn/resolution action for `botId`.
// Returns `true` if an action was executed, `false` otherwise.
export const executeBotTurnStep = (
  io: AppServer,
  room: Room,
  botId: string,
  options: BotTurnOptions = {},
): boolean => {
  const { state, pack } = room;
  if (!state.boardState.gameStarted || state.boardState.winner) return false;

  const player = state.players[botId];
  if (!player || !isBotControlled(player)) return false;

  const baseConfig = getBotConfig(player);
  const config: BotConfig = options.configOverride
    ? { ...baseConfig, ...options.configOverride }
    : baseConfig;
  const random = options.random ?? Math.random;

  // 1. Pending debt (debtorId === botId)
  const myDebt = state.boardState.pendingDebts?.find((d) => d.debtorId === botId);
  if (myDebt) {
    if (player.accountBalance >= myDebt.amount) {
      executePayDebt(io, room, botId);
      return true;
    }
    if (tryLiquidateOneAsset(io, room, botId, config)) {
      return true;
    }
    // Hard bot: attempt one emergency liquidation trade per debt before declaring bankruptcy.
    const memory = getOrCreateBotMemory(room, botId);
    if (config.allowEmergencyLiquidationTrade && !memory.emergencyTradeTried) {
      memory.emergencyTradeTried = true;
      if (tryEmergencyLiquidationTrade(io, room, botId, myDebt.amount, options)) {
        return true;
      }
    }
    // Nothing left to liquidate: declare bankruptcy cleanly.
    executeDeclareBankruptcy(io, room, botId);
    return true;
  }
  const existingMemory = room.botMemory.get(botId);
  if (existingMemory?.emergencyTradeTried) {
    existingMemory.emergencyTradeTried = false;
  }

  // 2. Pending mortgage decision (playerId === botId)
  const myMortgageDecision = state.boardState.pendingMortgageDecisions?.find(
    (d) => d.playerId === botId,
  );
  if (myMortgageDecision) {
    const reserve = getDesiredCashReserve(state, botId, pack, config);
    const liftNow = (
      player.accountBalance >= myMortgageDecision.unmortgageTotal
      && player.accountBalance - myMortgageDecision.unmortgageTotal >= reserve
      && isTileValuable(state, botId, myMortgageDecision.tileID, pack)
    );
    executeResolveMortgageDecision(io, room, botId, myMortgageDecision.tileID, liftNow);
    return true;
  }

  // Remaining actions require `botId` to be the current player.
  if (state.boardState.currentPlayer.id !== botId) {
    return false;
  }

  // 3a. Pending card draw
  if (state.turnInfo.pendingCardDraw?.playerId === botId) {
    executeDrawCard(io, room, botId);
    return true;
  }

  // 3b. Pending card apply
  if (state.turnInfo.pendingCardApply?.playerId === botId) {
    executeApplyCard(io, room, botId);
    return true;
  }

  // 4. Pending Income Tax choice
  if (state.turnInfo.pendingTaxChoice) {
    const tile = pack.tiles[player.currentTile];
    const flatAmount = tile?.rent ?? 200;
    const percent = tile?.taxPercent ?? 10;
    const percentAmount = calculateIncomeTaxPercent(calculateNetWorth(state, botId, pack), percent);
    const optimal: 'flat' | 'percent' = percentAmount < flatAmount ? 'percent' : 'flat';
    const worse: 'flat' | 'percent' = optimal === 'flat' ? 'percent' : 'flat';
    const choice = random() < config.taxMistakeChance ? worse : optimal;
    executeChooseIncomeTax(io, room, botId, choice);
    return true;
  }

  // 5. Buying property (canBuyProp)
  if (state.turnInfo.canBuyProp) {
    if (state.boardState.auction) return false;
    const tileID = player.currentTile;
    const tile = pack.tiles[tileID];
    const price = tile?.price ?? 0;
    const reserve = getDesiredCashReserve(state, botId, pack, config);
    const earlyGame = config.useDynamicDangerReserve
      && estimateWholeBoardDanger(state, botId, pack).maxRent < 100;
    const buyReserve = earlyGame ? Math.min(reserve, 100) : reserve;
    const closesMonopoly = wouldCompleteMonopoly(state, botId, tileID, pack);
    const blocksOpponent = config.auctionBlockOpponent
      && wouldBlockOpponentMonopoly(state, botId, tileID, pack);

    if (
      player.accountBalance >= price
      && (
        player.accountBalance - price >= buyReserve
        || closesMonopoly
        || blocksOpponent
        || random() < config.buyProbabilityOnLowCash
      )
    ) {
      executeBuyProperty(io, room, botId);
    } else {
      executeDeclineProperty(io, room, botId);
    }
    return true;
  }

  // 6. Before rolling (!hasMoved && no pending blockers)
  if (!state.boardState.currentPlayer.hasMoved && !hasPendingBlockers(state)) {
    const turnState = getOrInitBotTurnState(room);
    const isInitialRollOfTurn = (state.turnInfo.doubles ?? 0) === 0;
    if (isInitialRollOfTurn && !turnState.turnCounted) {
      turnState.turnCounted = true;
      getOrCreateBotMemory(room, botId).turnsPlayed += 1;
    }

    const reserve = getDesiredCashReserve(state, botId, pack, config);

    // 6a. Unmortgage a valuable tile if cash allows.
    if (tryUnmortgageValuableTile(io, room, botId, reserve, config)) {
      return true;
    }

    // 6b. Build a house on the highest-priority monopoly.
    if (tryBuildHouse(io, room, botId, reserve, config, random)) {
      return true;
    }

    // 6c. Proactively look for a trade proposal (once per turn, on the initial roll).
    if (isInitialRollOfTurn && !turnState.tradeAttempted) {
      turnState.tradeAttempted = true;
      if (maybeProposeTrade(io, room, botId, options)) {
        return true;
      }
    }

    // 6d. Jail handling before rolling.
    if (player.isJail && !shouldStayInJail(state, botId, pack, config)) {
      if (player.getOutOfJailCards > 0) {
        executeUseJailCard(io, room, botId);
        return true;
      }
      if (player.accountBalance >= config.earlyGameJailPayThreshold && player.accountBalance >= 50) {
        executePayBail(io, room, botId);
        return true;
      }
    }

    // 6e. Roll the dice.
    executeRollDice(io, room, botId);
    return true;
  }

  return false;
};
