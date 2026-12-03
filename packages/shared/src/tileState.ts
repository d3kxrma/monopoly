import rawTiles from '../../../packs/default/tiles.json';
import type {
  GameState, LocalizedText, Tile, TileType,
} from './types';

interface RawTile {
  name?: LocalizedText;
  shortName?: LocalizedText;
  badge?: string;
  nameKey?: string;
  tileType: string;
  logo?: string;
  icon?: string;
  color?: string;
  price?: number;
  rent?: number;
  rentTiers?: number[];
  houseCost?: number;
}

const plainName = (value: LocalizedText | undefined, fallback: string): string => {
  if (!value) return fallback;
  if (typeof value === 'string') return value;
  return value.uk ?? Object.values(value)[0] ?? fallback;
};

const tileState: Tile[] = (rawTiles as RawTile[]).map(raw => ({
  ...raw,
  tileType: raw.tileType as TileType,
  streetName: plainName(raw.name, raw.nameKey ?? raw.tileType),
}));

// Tile indices that make up each buildable colour group, derived from packs/default/tiles.json.
// Owning every tile in a group is a "monopoly": it doubles base rent and unlocks building houses.
export const colorGroups: Record<string, number[]> = {};
tileState.forEach((tile, index) => {
  if (tile.tileType === 'normal' && tile.color) {
    if (!colorGroups[tile.color]) colorGroups[tile.color] = [];
    colorGroups[tile.color].push(index);
  }
});

// Lifting a mortgage costs the mortgage (half the price) plus 10%, rounded up.
// Whole-number maths: `price / 2 * 1.1` gives 99.00000000000001 for 180.
export const unmortgageCost = (price: number): number => Math.ceil((price * 11) / 20);

// 10% interest on a mortgage (paid immediately when acquiring a mortgaged property
// without lifting it right away). Guarantees mortgageValue + interest === unmortgageCost.
export const mortgageInterest = (price: number): number => (
  unmortgageCost(price) - Math.floor(price / 2)
);

// Total worth of a player for the 10% Income Tax option:
// cash on hand + printed prices of all owned properties (mortgaged & unmortgaged)
// + purchase cost of all buildings (1 hotel = 5 houses = 5 * houseCost).
export const calculateNetWorth = (
  state: GameState,
  playerId: string,
  tiles: Tile[] = tileState,
): number => {
  const player = state.players[playerId];
  if (!player) return 0;
  let total = Math.max(0, player.accountBalance);
  Object.entries(state.boardState.ownedProps).forEach(([rawIndex, owned]) => {
    if (owned.id !== playerId) return;
    const tile = tiles[Number(rawIndex)];
    if (!tile) return;
    total += tile.price ?? 0;
    if (owned.houses > 0 && tile.houseCost) {
      total += owned.houses * tile.houseCost;
    }
  });
  return total;
};

// Percentage-based Income Tax amount derived from a player's total net worth.
export const calculateIncomeTaxPercent = (netWorth: number, percent = 10): number => (
  Math.floor((Math.max(0, netWorth) * percent) / 100)
);

// Refund received from the bank when selling one house/hotel (half its build cost).
export const houseSellRefund = (houseCost: number): number => Math.floor(Math.max(0, houseCost) / 2);

export default tileState;
