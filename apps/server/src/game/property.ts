import {
  defaultPack,
  unmortgageCost,
  type GameState,
  type LoadedPack,
} from '@monopoly/shared';
import { sendToLog } from './text';

// True when `ownerId` owns every tile in a colour group (a monopoly).
export const ownsFullGroup = (
  state: GameState,
  ownerId: string,
  color: string,
  pack: LoadedPack = defaultPack,
): boolean => {
  const group = pack.colorGroups[color];
  if (!group) return false;
  return group.every((tileIndex) => state.boardState.ownedProps[tileIndex]?.id === ownerId);
};

// Rent owed for landing on an owned street: nothing if mortgaged, the house-tier
// rent when built up, double the base rent for an unbuilt monopoly, else base.
export const streetRent = (
  state: GameState,
  tileIndex: number,
  pack: LoadedPack = defaultPack,
): number => {
  const owned = state.boardState.ownedProps[tileIndex];
  const tile = pack.tiles[tileIndex];
  if (!owned || owned.mortgaged) return 0;
  const base = tile.rent ?? 0;
  if (owned.houses > 0 && tile.rentTiers) return tile.rentTiers[owned.houses - 1];
  if (ownsFullGroup(state, owned.id, tile.color ?? '', pack)) return base * 2;
  return base;
};

// The building / mortgage actions below return the key of the reason (client:
// src/i18n/uk.ts) when they refuse, so the player can be told why; nothing when
// they went through or the refusal is already in the log.

// Build one house (or a hotel at level 5) on a monopolised street, respecting the
// even-building rule and available funds.
export const buildHouse = (
  state: GameState,
  playerId: string,
  tileID: number,
  pack: LoadedPack = defaultPack,
): string | undefined => {
  const owned = state.boardState.ownedProps[tileID];
  const tile = pack.tiles[tileID];
  const player = state.players[playerId];
  if (!player || !owned || owned.id !== playerId) return 'rejected.notYours';
  if (tile.tileType !== 'normal' || !tile.houseCost || !tile.rentTiers) return 'rejected.cantBuildHere';
  if (!ownsFullGroup(state, playerId, tile.color ?? '', pack)) return 'rejected.needGroup';
  if (owned.houses >= 5) return 'rejected.hasHotel';
  const group = pack.colorGroups[tile.color ?? ''] ?? [];
  // Can't build while any tile in the group is mortgaged.
  if (group.some((t) => state.boardState.ownedProps[t]?.mortgaged)) return 'rejected.groupMortgaged';
  // Even building: only add to a tile currently at the group's minimum.
  const minHouses = Math.min(...group.map((t) => state.boardState.ownedProps[t]?.houses ?? 0));
  if (owned.houses !== minHouses) return 'rejected.buildEvenly';
  if (player.accountBalance < tile.houseCost) {
    sendToLog(state, 'log.cantAffordBuild', { name: player.name, tile: tileID });
    return undefined;
  }
  player.accountBalance -= tile.houseCost;
  owned.houses += 1;
  const key = owned.houses === 5 ? 'log.builtHotel' : 'log.builtHouse';
  sendToLog(state, key, { name: player.name, tile: tileID, number: owned.houses });
  return undefined;
};

// Sell one house back to the bank for half its build cost, keeping the group even.
export const sellHouse = (
  state: GameState,
  playerId: string,
  tileID: number,
  pack: LoadedPack = defaultPack,
): string | undefined => {
  const owned = state.boardState.ownedProps[tileID];
  const tile = pack.tiles[tileID];
  const player = state.players[playerId];
  if (!player || !owned || owned.id !== playerId) return 'rejected.notYours';
  if (!tile.houseCost || owned.houses <= 0) return 'rejected.noHouses';
  const group = pack.colorGroups[tile.color ?? ''] ?? [];
  // Even selling: only remove from a tile currently at the group's maximum.
  const maxHouses = Math.max(...group.map((t) => state.boardState.ownedProps[t]?.houses ?? 0));
  if (owned.houses !== maxHouses) return 'rejected.sellEvenly';
  owned.houses -= 1;
  const refund = Math.floor(tile.houseCost / 2);
  player.accountBalance += refund;
  sendToLog(state, 'log.soldHouse', { name: player.name, tile: tileID, price: refund });
  return undefined;
};

// Mortgage a property for half its price. Only allowed with no houses on it.
export const mortgageProperty = (
  state: GameState,
  playerId: string,
  tileID: number,
  pack: LoadedPack = defaultPack,
): string | undefined => {
  const owned = state.boardState.ownedProps[tileID];
  const tile = pack.tiles[tileID];
  const player = state.players[playerId];
  if (!player || !owned || owned.id !== playerId) return 'rejected.notYours';
  if (owned.mortgaged) return 'rejected.alreadyMortgaged';
  if (owned.houses > 0) return 'rejected.sellHousesFirst';
  const value = Math.floor((tile.price ?? 0) / 2);
  if (value <= 0) return 'rejected.notYours';
  owned.mortgaged = true;
  player.accountBalance += value;
  sendToLog(state, 'log.mortgaged', { name: player.name, tile: tileID, price: value });
  return undefined;
};

// Lift a mortgage for half the price plus 10% interest.
export const unmortgageProperty = (
  state: GameState,
  playerId: string,
  tileID: number,
  pack: LoadedPack = defaultPack,
): string | undefined => {
  const owned = state.boardState.ownedProps[tileID];
  const tile = pack.tiles[tileID];
  const player = state.players[playerId];
  if (!player || !owned || owned.id !== playerId) return 'rejected.notYours';
  if (!owned.mortgaged) return 'rejected.notMortgaged';
  const cost = unmortgageCost(tile.price ?? 0);
  if (player.accountBalance < cost) {
    sendToLog(state, 'log.cantAffordUnmortgage', { name: player.name, tile: tileID });
    return undefined;
  }
  owned.mortgaged = false;
  player.accountBalance -= cost;
  sendToLog(state, 'log.unmortgaged', { name: player.name, tile: tileID, price: cost });
  return undefined;
};
