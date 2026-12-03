import type { GameState, LoadedPack } from '@monopoly/shared';
import { ownsFullGroup, streetRent } from '../game';
import type { BotConfig } from './config';

// Standard 2d6 outcome weights out of 36 for sums 2..12.
const TWO_DICE_WEIGHTS: Record<number, number> = {
  2: 1,
  3: 2,
  4: 3,
  5: 4,
  6: 5,
  7: 6,
  8: 5,
  9: 4,
  10: 3,
  11: 2,
  12: 1,
};

const EXPECTED_DICE_SUM = 7;

export interface BoardDanger {
  maxRent: number;
  avgRent: number;
}

export interface WholeBoardDanger {
  maxRent: number;
  avgRent: number;
  dangerousTiles: number;
}

// Estimate the rent an opponent would pay when landing on `tileID`.
export const estimateTileRent = (
  state: GameState,
  tileID: number,
  pack: LoadedPack,
): number => {
  const owned = state.boardState.ownedProps[tileID];
  const tile = pack.tiles[tileID];
  if (!owned || !tile || owned.mortgaged) return 0;

  if (tile.tileType === 'normal') {
    return streetRent(state, tileID, pack);
  }
  if (tile.tileType === 'railroad') {
    let ownedRailroads = 0;
    pack.tiles.forEach((candidate, idx) => {
      if (candidate.tileType === 'railroad' && state.boardState.ownedProps[idx]?.id === owned.id) {
        ownedRailroads += 1;
      }
    });
    return ownedRailroads > 0 ? 25 * (2 ** (ownedRailroads - 1)) : 0;
  }
  if (tile.tileType === 'company') {
    const companyIndices = pack.tiles.reduce<number[]>((acc, candidate, idx) => {
      if (candidate.tileType === 'company') acc.push(idx);
      return acc;
    }, []);
    const ownsAll = companyIndices.length > 1
      && companyIndices.every((idx) => state.boardState.ownedProps[idx]?.id === owned.id);
    return EXPECTED_DICE_SUM * (ownsAll ? 10 : 4);
  }
  return 0;
};

// Estimate max and probability-weighted average opponent rent 2–12 tiles ahead.
export const estimateBoardDanger = (
  state: GameState,
  botId: string,
  pack: LoadedPack,
  fromTile?: number,
): BoardDanger => {
  const startTile = fromTile ?? state.players[botId]?.currentTile ?? 0;
  let maxRent = 0;
  let weightedSum = 0;

  for (let steps = 2; steps <= 12; steps += 1) {
    const target = (startTile + steps) % pack.tiles.length;
    const owned = state.boardState.ownedProps[target];
    if (!owned || owned.id === botId || owned.mortgaged) continue;
    const rent = estimateTileRent(state, target, pack);
    if (rent > maxRent) maxRent = rent;
    weightedSum += rent * (TWO_DICE_WEIGHTS[steps] ?? 0);
  }

  return {
    maxRent,
    avgRent: weightedSum / 36,
  };
};

// Estimate overall danger across the entire board from opponent-owned properties.
export const estimateWholeBoardDanger = (
  state: GameState,
  botId: string,
  pack: LoadedPack,
): WholeBoardDanger => {
  let maxRent = 0;
  let totalRent = 0;
  let dangerousTiles = 0;

  for (let i = 0; i < pack.tiles.length; i += 1) {
    const owned = state.boardState.ownedProps[i];
    if (!owned || owned.id === botId || owned.mortgaged) continue;
    const rent = estimateTileRent(state, i, pack);
    if (rent > maxRent) maxRent = rent;
    totalRent += rent;
    if (rent >= 150 || owned.houses >= 3) {
      dangerousTiles += 1;
    }
  }

  return {
    maxRent,
    avgRent: totalRent / pack.tiles.length,
    dangerousTiles,
  };
};

// Desired cash reserve based on difficulty config and optional dynamic danger buffer.
export const getDesiredCashReserve = (
  state: GameState,
  botId: string,
  pack: LoadedPack,
  config: BotConfig,
): number => {
  let reserve = Math.max(0, config.minCashReserve);
  if (config.useDynamicDangerReserve) {
    const danger = estimateBoardDanger(state, botId, pack);
    const dynamicBuffer = Math.round(Math.max(danger.maxRent * 0.5, danger.avgRent * 1.5));
    reserve += dynamicBuffer;
  }
  return reserve;
};

// High-ROI landing-frequency multiplier for color groups based on board position
// (orange, red, and light-blue are historically highest ROI in Monopoly).
const getLandingZoneBonus = (color: string, group: number[]): number => {
  if (color === 'orange') return 1.35;
  if (color === 'red') return 1.25;
  if (color === 'lightblue') return 1.15;
  if (color === 'pink' || color === 'yellow') return 1.05;
  // Fallback for custom packs with different color keys: favor tiles after Jail (11..29).
  const avgIndex = group.reduce((sum, idx) => sum + idx, 0) / Math.max(1, group.length);
  if (avgIndex >= 11 && avgIndex <= 25) return 1.15;
  return 1.0;
};

// Compute an ROI score for a buildable color group (higher = better return per house cost).
export const getColorGroupRoiScore = (
  color: string,
  pack: LoadedPack,
): number => {
  const group = pack.colorGroups[color];
  if (!group || group.length === 0) return 0;

  let ratioSum = 0;
  let validTiles = 0;
  for (const tileID of group) {
    const tile = pack.tiles[tileID];
    if (!tile || !tile.houseCost || !tile.rentTiers || tile.rentTiers.length < 3) continue;
    // 3 houses is the classic Monopoly ROI sweet spot.
    ratioSum += tile.rentTiers[2] / tile.houseCost;
    validTiles += 1;
  }
  if (validTiles === 0) return 0;

  const avgRoi = ratioSum / validTiles;
  // Slightly prefer 3-tile groups over 2-tile groups for hit frequency.
  const sizeFactor = group.length >= 3 ? 1.1 : 0.9;
  return avgRoi * sizeFactor * getLandingZoneBonus(color, group);
};

// True when acquiring `tileID` would complete a full color group monopoly for `playerId`.
export const wouldCompleteMonopoly = (
  state: GameState,
  playerId: string,
  tileID: number,
  pack: LoadedPack,
): boolean => {
  const tile = pack.tiles[tileID];
  if (!tile || tile.tileType !== 'normal' || !tile.color) return false;
  const group = pack.colorGroups[tile.color];
  if (!group || group.length === 0) return false;
  return group.every((idx) => idx === tileID || state.boardState.ownedProps[idx]?.id === playerId);
};

// True when any opponent owns `group.length - 1` tiles of `tileID`'s color group.
export const wouldBlockOpponentMonopoly = (
  state: GameState,
  playerId: string,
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
    if (ownerId && ownerId !== playerId) {
      opponentCounts.set(ownerId, (opponentCounts.get(ownerId) ?? 0) + 1);
    }
  }
  return [...opponentCounts.values()].some((count) => count === group.length - 1);
};

// Strategic value of a tile for a specific player (used by buying, liquidation, auctions, trading).
export const evaluateTileStrategicValue = (
  state: GameState,
  playerId: string,
  tileID: number,
  pack: LoadedPack,
  config: BotConfig,
): number => {
  const tile = pack.tiles[tileID];
  if (!tile) return 0;
  const basePrice = tile.price ?? 0;
  let value = basePrice;

  if (tile.tileType === 'normal' && tile.color) {
    const group = pack.colorGroups[tile.color] ?? [];
    const ownCountExcludingThis = group.filter(
      (idx) => idx !== tileID && state.boardState.ownedProps[idx]?.id === playerId,
    ).length;

    // Monopoly completion or already part of own monopoly.
    if (group.length > 0 && ownCountExcludingThis === group.length - 1) {
      value += basePrice * 0.8 + 150;
    } else if (ownCountExcludingThis >= 1) {
      value += basePrice * 0.3;
    }

    // Check if any opponent would complete a monopoly with this tile.
    const blocksOpponentMonopoly = wouldBlockOpponentMonopoly(state, playerId, tileID, pack);
    if (blocksOpponentMonopoly) {
      const blockMultiplier = config.auctionBlockOpponent || config.tradeProtectOpponentMonopoly
        ? 0.6
        : 0.2;
      value += basePrice * blockMultiplier + (config.auctionBlockOpponent ? 80 : 0);
    }

    if (config.prioritizeHighRoiGroups) {
      value += getColorGroupRoiScore(tile.color, pack) * 15;
    }
  } else if (tile.tileType === 'railroad') {
    let ownedRailroads = 0;
    pack.tiles.forEach((candidate, idx) => {
      if (
        idx !== tileID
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
        && candidate.tileType === 'company'
        && state.boardState.ownedProps[idx]?.id === playerId
      ),
    );
    if (ownsOtherCompany) {
      value += 40;
    }
  }

  // Slight bonus if already part of a completed monopoly (for retention/liquidation ordering).
  if (tile.tileType === 'normal' && tile.color && ownsFullGroup(state, playerId, tile.color, pack)) {
    value += 100;
  }

  return Math.round(value);
};
