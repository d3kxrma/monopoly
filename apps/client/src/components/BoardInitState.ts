import type { Tile } from '@monopoly/shared';
import { getActivePack } from '../packStore';

export interface BoardInitTile {
  streetName: string;
  color?: string;
  price?: number;
  ownedBy?: boolean;
  houses?: number;
}

export const getBoardInitState = (tiles: Tile[] = getActivePack().tiles): BoardInitTile[] => (
  tiles.map(tile => ({
    streetName: tile.tileType === 'start' || tile.tileType === 'parking' ? '' : tile.streetName,
    color: tile.color,
    price: tile.tileType === 'expense' ? tile.rent : tile.price,
    ...(tile.tileType === 'normal' ? { ownedBy: false, houses: 0 } : {}),
  }))
);

export default getBoardInitState;
