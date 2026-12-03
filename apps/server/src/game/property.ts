import {
  defaultPack,
  mortgageInterest,
  unmortgageCost,
  type GameState,
  type LoadedPack,
} from '@monopoly/shared';
import { recordTransaction, sendToLog } from './text';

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

// Return the distinct colour group keys completed by `playerId` among the
// newly acquired `acquiredTileIDs`.
export const detectNewMonopolies = (
  state: GameState,
  playerId: string,
  acquiredTileIDs: number[],
  pack: LoadedPack = defaultPack,
): string[] => {
  const checked = new Set<string>();
  const completed: string[] = [];
  acquiredTileIDs.forEach((tileID) => {
    const color = pack.tiles[tileID]?.color;
    if (!color || checked.has(color) || !pack.colorGroups[color]) return;
    checked.add(color);
    if (ownsFullGroup(state, playerId, color, pack)) {
      completed.push(color);
    }
  });
  return completed;
};

// Log a `log.monopolyCompleted` entry for each colour group completed by
// `playerId` via `acquiredTileIDs`.
export const logNewMonopolies = (
  state: GameState,
  playerId: string,
  acquiredTileIDs: number[],
  pack: LoadedPack = defaultPack,
): string[] => {
  const player = state.players[playerId];
  if (!player || acquiredTileIDs.length === 0) return [];
  const completed = detectNewMonopolies(state, playerId, acquiredTileIDs, pack);
  completed.forEach((color) => {
    sendToLog(state, 'log.monopolyCompleted', { name: player.name, color });
  });
  return completed;
};

// True when any tile in `tileID`'s colour group currently has houses or a hotel.
// Classic rules forbid mortgaging or selling any property in a group until all
// buildings on that entire colour group have been sold back to the Bank.
export const groupHasBuildings = (
  state: GameState,
  tileID: number,
  pack: LoadedPack = defaultPack,
): boolean => {
  const tile = pack.tiles[tileID];
  if (!tile) return false;
  if (tile.tileType === 'normal' && tile.color) {
    const group = pack.colorGroups[tile.color] ?? [tileID];
    return group.some((t) => (state.boardState.ownedProps[t]?.houses ?? 0) > 0);
  }
  return (state.boardState.ownedProps[tileID]?.houses ?? 0) > 0;
};

// Total worth of a player for the 10% Income Tax option:
// cash on hand + printed prices of all owned properties (mortgaged & unmortgaged)
// + purchase cost of all buildings (1 hotel = 5 houses = 5 * houseCost).
export const calculateNetWorth = (
  state: GameState,
  playerId: string,
  pack: LoadedPack = defaultPack,
): number => {
  const player = state.players[playerId];
  if (!player) return 0;
  let total = Math.max(0, player.accountBalance);
  Object.entries(state.boardState.ownedProps).forEach(([rawIndex, owned]) => {
    if (owned.id !== playerId) return;
    const tile = pack.tiles[Number(rawIndex)];
    if (!tile) return;
    total += tile.price ?? 0;
    if (owned.houses > 0 && tile.houseCost) {
      total += owned.houses * tile.houseCost;
    }
  });
  return total;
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

// Enqueue the mandatory 10% interest decision when a player acquires a mortgaged
// property (via trade or creditor inheritance on bankruptcy).
export const enqueueMortgageDecision = (
  state: GameState,
  playerId: string,
  tileID: number,
  pack: LoadedPack = defaultPack,
): void => {
  const owned = state.boardState.ownedProps[tileID];
  const tile = pack.tiles[tileID];
  if (!owned || !owned.mortgaged || !tile?.price) return;
  if (!state.boardState.pendingMortgageDecisions) {
    state.boardState.pendingMortgageDecisions = [];
  }
  const mortgageValue = Math.floor(tile.price / 2);
  const interest = mortgageInterest(tile.price);
  const unmortgageTotal = unmortgageCost(tile.price);
  state.boardState.pendingMortgageDecisions.push({
    playerId,
    tileID,
    mortgageValue,
    interest,
    unmortgageTotal,
  });
};

// The building / mortgage actions below return the key of the reason (client:
// locales/*.json) when they refuse, so the player can be told why; nothing when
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
  recordTransaction(state, playerId, -tile.houseCost, 'tx.buildHouse', { tileID });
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
  recordTransaction(state, playerId, refund, 'tx.sellHouse', { tileID });
  sendToLog(state, 'log.soldHouse', { name: player.name, tile: tileID, price: refund });
  return undefined;
};

// Mortgage a property for half its price. Allowed only when NO property in its
// colour group has houses or a hotel.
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
  if (groupHasBuildings(state, tileID, pack)) return 'rejected.sellHousesFirst';
  const value = Math.floor((tile.price ?? 0) / 2);
  if (value <= 0) return 'rejected.notYours';
  owned.mortgaged = true;
  player.accountBalance += value;
  recordTransaction(state, playerId, value, 'tx.mortgage', { tileID });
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
  recordTransaction(state, playerId, -cost, 'tx.unmortgage', { tileID });
  sendToLog(state, 'log.unmortgaged', { name: player.name, tile: tileID, price: cost });
  return undefined;
};
