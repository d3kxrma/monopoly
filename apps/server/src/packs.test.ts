import fs from 'fs';
import os from 'os';
import path from 'path';
import {
  describe, it, expect, vi, afterEach,
} from 'vitest';
import { validatePack } from '@monopoly/shared';
import {
  loadPacksFromDir, initPacks, getAvailablePackNames, getPackLogoPath, resolvePack,
} from './packs';
import { deleteRoom, getOrCreateRoom } from './rooms';

const repoRoot = path.resolve(import.meta.dirname, '..', '..', '..');
const defaultPackDir = path.join(repoRoot, 'packs', 'default');

const readDefaultFiles = () => ({
  tiles: JSON.parse(fs.readFileSync(path.join(defaultPackDir, 'tiles.json'), 'utf-8')) as unknown[],
  chanceCards: JSON.parse(fs.readFileSync(path.join(defaultPackDir, 'chanceCards.json'), 'utf-8')) as unknown[],
  chestCards: JSON.parse(fs.readFileSync(path.join(defaultPackDir, 'chestCards.json'), 'utf-8')) as unknown[],
});

const tempDirs: string[] = [];

const makeTempDir = (): string => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'monopoly-packs-test-'));
  tempDirs.push(dir);
  return dir;
};

const writePackFiles = (
  baseDir: string,
  packName: string,
  files: Partial<Record<'tiles.json' | 'chanceCards.json' | 'chestCards.json', string>>,
) => {
  const dir = path.join(baseDir, packName);
  fs.mkdirSync(dir, { recursive: true });
  Object.entries(files).forEach(([fileName, content]) => {
    if (content !== undefined) {
      fs.writeFileSync(path.join(dir, fileName), content, 'utf-8');
    }
  });
};

afterEach(() => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop()!;
    fs.rmSync(dir, { recursive: true, force: true });
  }
  // Restore default repo packs for other test files.
  initPacks(path.join(repoRoot, 'packs'), {
    log: () => {},
    warn: () => {},
    error: () => {},
  });
});

describe('validatePack', () => {
  it('accepts the default pack', () => {
    const { tiles, chanceCards, chestCards } = readDefaultFiles();
    const result = validatePack('default', tiles, chanceCards, chestCards);
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.pack.name).toBe('default');
      expect(result.pack.tiles).toHaveLength(40);
      expect(result.pack.chanceCards.length).toBeGreaterThan(0);
      expect(result.pack.chestCards.length).toBeGreaterThan(0);
      expect(result.pack.colorGroups.brown).toEqual([1, 3]);
    }
  });

  it('rejects tiles with wrong count or invalid tileType', () => {
    const { tiles, chanceCards, chestCards } = readDefaultFiles();
    const shortResult = validatePack('short', tiles.slice(0, 10), chanceCards, chestCards);
    expect(shortResult.ok).toBe(false);
    if (!shortResult.ok) {
      expect(shortResult.errors.some((e) => e.includes('40'))).toBe(true);
    }

    const badTile = structuredClone(tiles) as Record<string, unknown>[];
    badTile[1] = { ...badTile[1], tileType: 'invalid-type' };
    const badTypeResult = validatePack('bad-type', badTile, chanceCards, chestCards);
    expect(badTypeResult.ok).toBe(false);
  });

  it('rejects empty card decks or out-of-range moveToTile', () => {
    const { tiles, chestCards } = readDefaultFiles();
    const emptyChance = validatePack('empty-chance', tiles, [], chestCards);
    expect(emptyChance.ok).toBe(false);

    const badCard = [{ text: 'Bad move', moveToTile: 99 }];
    const badMove = validatePack('bad-move', tiles, badCard, chestCards);
    expect(badMove.ok).toBe(false);
    if (!badMove.ok) {
      expect(badMove.errors.some((e) => e.includes('moveToTile'))).toBe(true);
    }
  });
});

describe('loadPacksFromDir', () => {
  it('loads valid packs, skips and logs invalid packs', () => {
    const tmp = makeTempDir();
    const { tiles, chanceCards, chestCards } = readDefaultFiles();

    const customTiles = structuredClone(tiles) as Record<string, unknown>[];
    customTiles[1] = { ...customTiles[1], name: 'Custom Shop' };

    writePackFiles(tmp, 'default', {
      'tiles.json': JSON.stringify(tiles),
      'chanceCards.json': JSON.stringify(chanceCards),
      'chestCards.json': JSON.stringify(chestCards),
    });

    writePackFiles(tmp, 'custom-pack', {
      'tiles.json': JSON.stringify(customTiles),
      'chanceCards.json': JSON.stringify(chanceCards),
      'chestCards.json': JSON.stringify(chestCards),
    });

    // Missing chestCards.json
    writePackFiles(tmp, 'missing-file', {
      'tiles.json': JSON.stringify(tiles),
      'chanceCards.json': JSON.stringify(chanceCards),
    });

    // Broken JSON
    writePackFiles(tmp, 'broken-json', {
      'tiles.json': '{not json',
      'chanceCards.json': JSON.stringify(chanceCards),
      'chestCards.json': JSON.stringify(chestCards),
    });

    // Invalid schema (empty chanceCards)
    writePackFiles(tmp, 'invalid-schema', {
      'tiles.json': JSON.stringify(tiles),
      'chanceCards.json': '[]',
      'chestCards.json': JSON.stringify(chestCards),
    });

    const logger = {
      log: vi.fn(),
      warn: vi.fn(),
      error: vi.fn(),
    };

    const packs = loadPacksFromDir(tmp, logger);
    expect([...packs.keys()]).toEqual(['default', 'custom-pack']);
    expect(packs.get('custom-pack')?.tiles[1].streetName).toBe('Custom Shop');

    // Every invalid pack should have been logged as a warning.
    const warnings = logger.warn.mock.calls.map((args) => String(args[0]));
    expect(warnings.some((w) => w.includes('missing-file'))).toBe(true);
    expect(warnings.some((w) => w.includes('broken-json'))).toBe(true);
    expect(warnings.some((w) => w.includes('invalid-schema'))).toBe(true);
  });

  it('binds the chosen pack when creating a room and falls back for unknown pack names', () => {
    const tmp = makeTempDir();
    const { tiles, chanceCards, chestCards } = readDefaultFiles();
    const altTiles = structuredClone(tiles) as Record<string, unknown>[];
    altTiles[1] = { ...altTiles[1], name: 'Alt Biz' };

    writePackFiles(tmp, 'default', {
      'tiles.json': JSON.stringify(tiles),
      'chanceCards.json': JSON.stringify(chanceCards),
      'chestCards.json': JSON.stringify(chestCards),
    });
    writePackFiles(tmp, 'alt', {
      'tiles.json': JSON.stringify(altTiles),
      'chanceCards.json': JSON.stringify(chanceCards),
      'chestCards.json': JSON.stringify(chestCards),
    });

    const silent = { log: () => {}, warn: () => {}, error: () => {} };
    initPacks(tmp, silent);
    expect(getAvailablePackNames()).toEqual(['default', 'alt']);

    const roomA = getOrCreateRoom('PACK-TEST-A', 'alt');
    expect(roomA.pack.name).toBe('alt');
    expect(roomA.pack.tiles[1].streetName).toBe('Alt Biz');

    const roomB = getOrCreateRoom('PACK-TEST-B', 'non-existent');
    expect(roomB.pack.name).toBe('default');
    expect(resolvePack('non-existent').name).toBe('default');

    deleteRoom('PACK-TEST-A');
    deleteRoom('PACK-TEST-B');
  });

  it('resolves existing pack logos to pack-scoped URLs and strips missing ones', () => {
    const tmp = makeTempDir();
    const { tiles, chanceCards, chestCards } = readDefaultFiles();
    const logoTiles = structuredClone(tiles) as Record<string, unknown>[];
    logoTiles[1] = { ...logoTiles[1], logo: 'brand.png' };
    logoTiles[3] = { ...logoTiles[3], logo: 'missing.png' };

    writePackFiles(tmp, 'with-logos', {
      'tiles.json': JSON.stringify(logoTiles),
      'chanceCards.json': JSON.stringify(chanceCards),
      'chestCards.json': JSON.stringify(chestCards),
    });
    const logosDir = path.join(tmp, 'with-logos', 'logos');
    fs.mkdirSync(logosDir, { recursive: true });
    fs.writeFileSync(path.join(logosDir, 'brand.png'), 'fake-png');

    const silent = { log: () => {}, warn: () => {}, error: () => {} };
    initPacks(tmp, silent);

    const pack = resolvePack('with-logos');
    expect(pack.tiles[1].logo).toBe('/api/packs/with-logos/logos/brand.png');
    expect(pack.tiles[3].logo).toBeUndefined();
    expect(getPackLogoPath('with-logos', 'brand.png')).toBe(path.join(logosDir, 'brand.png'));
    expect(getPackLogoPath('with-logos', 'missing.png')).toBeNull();
    expect(getPackLogoPath('with-logos', '../tiles.json')).toBeNull();
  });

  it('loads complete localized Chance and Community Chest card lists for default and work packs', () => {
    const packs = loadPacksFromDir(path.join(repoRoot, 'packs'), {
      log: () => {}, warn: () => {}, error: () => {},
    });
    ['default', 'work'].forEach((name) => {
      const pack = packs.get(name);
      expect(pack).toBeDefined();
      [pack!.chanceCards, pack!.chestCards].forEach((deck) => {
        expect(deck.length).toBeGreaterThan(0);
        const ids = new Set<string>();
        deck.forEach((card) => {
          const key = card.id ?? card.message;
          expect(key.trim().length).toBeGreaterThan(0);
          expect(ids.has(key)).toBe(false);
          ids.add(key);
          if (card.text && typeof card.text === 'object') {
            expect(card.text.en?.trim().length).toBeGreaterThan(0);
            expect(card.text.uk?.trim().length).toBeGreaterThan(0);
          }
        });
      });
    });
  });
});
