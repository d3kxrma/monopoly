import { formatMoney } from './dashboard/format';
import { plural, t, tileName } from '../i18n';
import { getActivePack } from '../packStore';

export interface BackCard {
  cardName: string;
  clicked: boolean;
  type?: string;
  ownedBy?: boolean;
  color?: string;
  price?: number;
  rent?: number;
  details1?: string;
  details2?: string;
  details3?: string;
  details4?: string;
  details5?: string;
  houseCost?: number;
  mortgage?: number;
}

// BackOfCard splits these at "|" into a label and a price.
const houseRent = (houses: number, rent: number) => (
  `${houses === 5 ? t('hotel') : plural(houses, 'plural.house')}|${formatMoney(rent)}`
);
const railroadRent = (railroads: number, rent: number) => `${plural(railroads, 'plural.railroad')}|${formatMoney(rent)}`;

export const getBackOfCards = (): BackCard[] => getActivePack().tiles.map((tile, id) => {
  const cardName = tileName(id);
  const mortgage = tile.price ? Math.floor(tile.price / 2) : undefined;

  if (tile.tileType === 'normal') {
    const tiers = tile.rentTiers ?? [];
    return {
      cardName,
      color: tile.color,
      type: 'Property',
      price: tile.price,
      rent: tile.rent,
      details1: tiers[0] !== undefined ? houseRent(1, tiers[0]) : undefined,
      details2: tiers[1] !== undefined ? houseRent(2, tiers[1]) : undefined,
      details3: tiers[2] !== undefined ? houseRent(3, tiers[2]) : undefined,
      details4: tiers[3] !== undefined ? houseRent(4, tiers[3]) : undefined,
      details5: tiers[4] !== undefined ? houseRent(5, tiers[4]) : undefined,
      houseCost: tile.houseCost,
      mortgage,
      ownedBy: false,
      clicked: false,
    };
  }

  if (tile.tileType === 'railroad') {
    return {
      cardName,
      color: tile.color,
      price: tile.price,
      details1: railroadRent(1, 25),
      details2: railroadRent(2, 50),
      details3: railroadRent(3, 100),
      details4: railroadRent(4, 200),
      mortgage,
      ownedBy: false,
      clicked: false,
    };
  }

  if (tile.tileType === 'company') {
    return {
      cardName,
      price: tile.price,
      details1: t('back.utilityRent1', { times: 4 }),
      details2: t('back.utilityRent2', { times: 10 }),
      mortgage,
      ownedBy: false,
      clicked: false,
    };
  }

  if (tile.tileType === 'chance') {
    return {
      cardName,
      details1: t('back.chance'),
      clicked: false,
    };
  }

  if (tile.tileType === 'chest') {
    return {
      cardName,
      details1: t('back.chest'),
      clicked: false,
    };
  }

  if (tile.tileType === 'start') {
    return {
      cardName,
      type: 'Event',
      details1: t('back.start'),
      ownedBy: false,
      clicked: false,
    };
  }

  if (tile.tileType === 'jail') {
    return {
      cardName,
      details1: t('back.jail'),
      clicked: false,
    };
  }

  if (tile.tileType === 'parking') {
    return {
      cardName,
      details1: t('back.parking'),
      clicked: false,
    };
  }

  if (tile.tileType === 'gojail') {
    return {
      cardName,
      details1: t('back.gojail'),
      clicked: false,
    };
  }

  if (tile.tileType === 'expense') {
    return {
      cardName,
      price: tile.price,
      details1: tile.taxPercent ? t('back.incomeTax') : t('back.luxuryTax'),
      clicked: false,
    };
  }

  return {
    cardName,
    ownedBy: false,
    clicked: false,
  };
});

export default getBackOfCards;
