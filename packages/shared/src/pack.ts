import tileState, { colorGroups as defaultColorGroups } from './tileState';
import chanceCards from './chanceCards';
import chestCards from './chestCards';
import type {
  GameCard,
  LoadedPack,
  LocalizedText,
  PackData,
  Tile,
  TileType,
} from './types';

export const BOARD_TILE_COUNT = 40;

const VALID_TILE_TYPES = new Set<TileType>([
  'start',
  'normal',
  'chest',
  'chance',
  'expense',
  'railroad',
  'jail',
  'gojail',
  'company',
  'parking',
]);

const isPlainObject = (value: unknown): value is Record<string, unknown> => (
  typeof value === 'object' && value !== null && !Array.isArray(value)
);

const isNonNegativeNumber = (value: unknown): value is number => (
  typeof value === 'number' && Number.isFinite(value) && value >= 0
);

const isPositiveNumber = (value: unknown): value is number => (
  typeof value === 'number' && Number.isFinite(value) && value > 0
);

const isValidLocalizedText = (value: unknown): value is LocalizedText => {
  if (typeof value === 'string') return value.trim().length > 0;
  if (!isPlainObject(value)) return false;
  const entries = Object.entries(value);
  if (entries.length === 0) return false;
  return entries.every(([, v]) => typeof v === 'string')
    && entries.some(([, v]) => (v as string).trim().length > 0);
};

const plainLocalizedText = (value: LocalizedText | undefined, fallback = ''): string => {
  if (!value) return fallback;
  if (typeof value === 'string') return value;
  return value.uk ?? Object.values(value)[0] ?? fallback;
};

// Derive buildable colour groups from any 40-tile board definition.
export const computeColorGroups = (tiles: Tile[]): Record<string, number[]> => {
  const groups: Record<string, number[]> = {};
  tiles.forEach((tile, index) => {
    if (tile.tileType === 'normal' && tile.color) {
      if (!groups[tile.color]) groups[tile.color] = [];
      groups[tile.color].push(index);
    }
  });
  return groups;
};

const validateTiles = (rawTiles: unknown, errors: string[]): Tile[] => {
  if (!Array.isArray(rawTiles)) {
    errors.push('tiles.json must be an array');
    return [];
  }
  if (rawTiles.length !== BOARD_TILE_COUNT) {
    errors.push(`tiles.json must contain exactly ${BOARD_TILE_COUNT} tiles (got ${rawTiles.length})`);
    return [];
  }

  const tiles: Tile[] = [];

  rawTiles.forEach((raw, index) => {
    const prefix = `tiles[${index}]`;
    if (!isPlainObject(raw)) {
      errors.push(`${prefix} must be an object`);
      return;
    }

    const { tileType } = raw;
    if (typeof tileType !== 'string' || !VALID_TILE_TYPES.has(tileType as TileType)) {
      errors.push(`${prefix}.tileType is invalid (${String(tileType)})`);
      return;
    }

    if (raw.name !== undefined && !isValidLocalizedText(raw.name)) {
      errors.push(`${prefix}.name must be a non-empty string or locale map`);
    }
    if (raw.shortName !== undefined && !isValidLocalizedText(raw.shortName)) {
      errors.push(`${prefix}.shortName must be a non-empty string or locale map`);
    }
    if (raw.badge !== undefined && typeof raw.badge !== 'string') {
      errors.push(`${prefix}.badge must be a string`);
    }
    if (raw.nameKey !== undefined && typeof raw.nameKey !== 'string') {
      errors.push(`${prefix}.nameKey must be a string`);
    }
    if (raw.logo !== undefined && typeof raw.logo !== 'string') {
      errors.push(`${prefix}.logo must be a string`);
    }
    if (raw.icon !== undefined && typeof raw.icon !== 'string') {
      errors.push(`${prefix}.icon must be a string`);
    }
    if (raw.color !== undefined && (typeof raw.color !== 'string' || raw.color.trim().length === 0)) {
      errors.push(`${prefix}.color must be a non-empty string`);
    }
    if (raw.price !== undefined && !isNonNegativeNumber(raw.price)) {
      errors.push(`${prefix}.price must be a non-negative number`);
    }
    if (raw.rent !== undefined && !isNonNegativeNumber(raw.rent)) {
      errors.push(`${prefix}.rent must be a non-negative number`);
    }
    if (raw.houseCost !== undefined && !isPositiveNumber(raw.houseCost)) {
      errors.push(`${prefix}.houseCost must be a positive number`);
    }
    if (raw.taxPercent !== undefined && !isPositiveNumber(raw.taxPercent)) {
      errors.push(`${prefix}.taxPercent must be a positive number`);
    }
    if (raw.rentTiers !== undefined) {
      if (
        !Array.isArray(raw.rentTiers)
        || raw.rentTiers.length !== 5
        || !raw.rentTiers.every(isNonNegativeNumber)
      ) {
        errors.push(`${prefix}.rentTiers must be an array of 5 non-negative numbers`);
      }
    }

    if (tileType === 'normal') {
      if (typeof raw.color !== 'string' || raw.color.trim().length === 0) {
        errors.push(`${prefix} (normal) requires a color`);
      }
      if (!isPositiveNumber(raw.price)) {
        errors.push(`${prefix} (normal) requires a positive price`);
      }
      if (!isNonNegativeNumber(raw.rent)) {
        errors.push(`${prefix} (normal) requires a non-negative rent`);
      }
      if (!isPositiveNumber(raw.houseCost)) {
        errors.push(`${prefix} (normal) requires a positive houseCost`);
      }
      if (
        !Array.isArray(raw.rentTiers)
        || raw.rentTiers.length !== 5
        || !raw.rentTiers.every(isNonNegativeNumber)
      ) {
        errors.push(`${prefix} (normal) requires rentTiers with 5 non-negative numbers`);
      }
    } else if (tileType === 'railroad' || tileType === 'company') {
      if (!isPositiveNumber(raw.price)) {
        errors.push(`${prefix} (${tileType}) requires a positive price`);
      }
    } else if (tileType === 'expense') {
      if (!isNonNegativeNumber(raw.rent)) {
        errors.push(`${prefix} (expense) requires a non-negative rent`);
      }
    }

    const name = raw.name as LocalizedText | undefined;
    const nameKey = raw.nameKey as string | undefined;
    tiles.push({
      ...(name !== undefined ? { name } : {}),
      ...(raw.shortName !== undefined ? { shortName: raw.shortName as LocalizedText } : {}),
      ...(raw.badge !== undefined ? { badge: raw.badge as string } : {}),
      ...(nameKey !== undefined ? { nameKey } : {}),
      ...(raw.logo !== undefined ? { logo: raw.logo as string } : {}),
      ...(raw.icon !== undefined ? { icon: raw.icon as string } : {}),
      ...(raw.color !== undefined ? { color: raw.color as string } : {}),
      ...(raw.price !== undefined ? { price: raw.price as number } : {}),
      ...(raw.rent !== undefined ? { rent: raw.rent as number } : {}),
      ...(raw.rentTiers !== undefined ? { rentTiers: raw.rentTiers as number[] } : {}),
      ...(raw.houseCost !== undefined ? { houseCost: raw.houseCost as number } : {}),
      ...(raw.taxPercent !== undefined ? { taxPercent: raw.taxPercent as number } : {}),
      tileType: tileType as TileType,
      streetName: plainLocalizedText(name, nameKey ?? tileType),
    });
  });

  if (tiles.length === BOARD_TILE_COUNT) {
    if (tiles[0].tileType !== 'start') {
      errors.push('tiles[0].tileType must be "start"');
    }
    if (tiles[10].tileType !== 'jail') {
      errors.push('tiles[10].tileType must be "jail"');
    }
  }

  return tiles;
};

const validateCards = (rawCards: unknown, fileName: string, errors: string[]): GameCard[] => {
  if (!Array.isArray(rawCards)) {
    errors.push(`${fileName} must be an array`);
    return [];
  }
  if (rawCards.length === 0) {
    errors.push(`${fileName} must contain at least one card`);
    return [];
  }

  const cards: GameCard[] = [];

  rawCards.forEach((raw, index) => {
    const prefix = `${fileName}[${index}]`;
    if (!isPlainObject(raw)) {
      errors.push(`${prefix} must be an object`);
      return;
    }

    if (!isValidLocalizedText(raw.text)) {
      errors.push(`${prefix}.text must be a non-empty string or locale map`);
    }
    if (raw.id !== undefined && (typeof raw.id !== 'string' || raw.id.trim().length === 0)) {
      errors.push(`${prefix}.id must be a non-empty string`);
    }
    if (raw.task !== undefined && typeof raw.task !== 'string') {
      errors.push(`${prefix}.task must be a string`);
    }

    const numericFields = [
      'reward',
      'penalty',
      'collectFromEachPlayer',
      'payEachPlayer',
      'payPerHouse',
      'payPerHotel',
    ] as const;

    numericFields.forEach((field) => {
      if (raw[field] !== undefined && !isNonNegativeNumber(raw[field])) {
        errors.push(`${prefix}.${field} must be a non-negative number`);
      }
    });

    if (raw.moveToTile !== undefined) {
      if (
        typeof raw.moveToTile !== 'number'
        || !Number.isInteger(raw.moveToTile)
        || raw.moveToTile < 0
        || raw.moveToTile >= BOARD_TILE_COUNT
      ) {
        errors.push(`${prefix}.moveToTile must be an integer between 0 and ${BOARD_TILE_COUNT - 1}`);
      }
    }

    if (raw.moveBy !== undefined) {
      if (typeof raw.moveBy !== 'number' || !Number.isInteger(raw.moveBy)) {
        errors.push(`${prefix}.moveBy must be an integer`);
      }
    }

    if (raw.goToJail !== undefined && typeof raw.goToJail !== 'boolean') {
      errors.push(`${prefix}.goToJail must be a boolean`);
    }
    if (raw.getOutOfJailFree !== undefined && typeof raw.getOutOfJailFree !== 'boolean') {
      errors.push(`${prefix}.getOutOfJailFree must be a boolean`);
    }
    if (raw.moveToNearest !== undefined && raw.moveToNearest !== 'railroad' && raw.moveToNearest !== 'company') {
      errors.push(`${prefix}.moveToNearest must be "railroad" or "company"`);
    }
    if (raw.rentMultiplier !== undefined && !isPositiveNumber(raw.rentMultiplier)) {
      errors.push(`${prefix}.rentMultiplier must be a positive number`);
    }

    const text = raw.text as LocalizedText;
    const id = raw.id as string | undefined;
    cards.push({
      ...(id !== undefined ? { id } : {}),
      text,
      message: id ?? plainLocalizedText(text),
      ...(raw.task !== undefined ? { task: raw.task as string } : {}),
      ...(raw.reward !== undefined ? { reward: raw.reward as number } : {}),
      ...(raw.penalty !== undefined ? { penalty: raw.penalty as number } : {}),
      ...(raw.moveToTile !== undefined ? { moveToTile: raw.moveToTile as number } : {}),
      ...(raw.moveBy !== undefined ? { moveBy: raw.moveBy as number } : {}),
      ...(raw.goToJail !== undefined ? { goToJail: raw.goToJail as boolean } : {}),
      ...(raw.collectFromEachPlayer !== undefined ? { collectFromEachPlayer: raw.collectFromEachPlayer as number } : {}),
      ...(raw.payEachPlayer !== undefined ? { payEachPlayer: raw.payEachPlayer as number } : {}),
      ...(raw.getOutOfJailFree !== undefined ? { getOutOfJailFree: raw.getOutOfJailFree as boolean } : {}),
      ...(raw.moveToNearest !== undefined ? { moveToNearest: raw.moveToNearest as 'railroad' | 'company' } : {}),
      ...(raw.rentMultiplier !== undefined ? { rentMultiplier: raw.rentMultiplier as number } : {}),
      ...(raw.payPerHouse !== undefined ? { payPerHouse: raw.payPerHouse as number } : {}),
      ...(raw.payPerHotel !== undefined ? { payPerHotel: raw.payPerHotel as number } : {}),
    });
  });

  return cards;
};

export type PackValidationResult =
  | { ok: true; pack: LoadedPack }
  | { ok: false; errors: string[] };

export const validatePack = (
  name: string,
  rawTiles: unknown,
  rawChanceCards: unknown,
  rawChestCards: unknown,
): PackValidationResult => {
  const errors: string[] = [];
  const tiles = validateTiles(rawTiles, errors);
  const parsedChanceCards = validateCards(rawChanceCards, 'chanceCards.json', errors);
  const parsedChestCards = validateCards(rawChestCards, 'chestCards.json', errors);

  if (errors.length > 0) {
    return { ok: false, errors };
  }

  return {
    ok: true,
    pack: {
      name,
      tiles,
      chanceCards: parsedChanceCards,
      chestCards: parsedChestCards,
      colorGroups: computeColorGroups(tiles),
    },
  };
};

export const toLoadedPack = (data: PackData): LoadedPack => ({
  ...data,
  colorGroups: computeColorGroups(data.tiles),
});

export const toPackData = (pack: LoadedPack): PackData => ({
  name: pack.name,
  tiles: pack.tiles,
  chanceCards: pack.chanceCards,
  chestCards: pack.chestCards,
});

export const defaultPack: LoadedPack = {
  name: 'default',
  tiles: tileState,
  chanceCards,
  chestCards,
  colorGroups: defaultColorGroups,
};
