import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import {
  defaultPack,
  validatePack,
  type LoadedPack,
} from '@monopoly/shared';

const currentDir = path.dirname(fileURLToPath(import.meta.url));
const REQUIRED_FILES = ['tiles.json', 'chanceCards.json', 'chestCards.json'] as const;
const ALLOWED_LOGO_EXTS = new Set(['.png', '.jpg', '.jpeg', '.webp', '.gif', '.svg']);

type PackLogger = Pick<Console, 'log' | 'warn' | 'error'>;

interface RegisteredPack {
  pack: LoadedPack;
  dir: string;
}

const normalizeLogoFileName = (rawLogo: string): string | null => {
  const trimmed = rawLogo.trim();
  if (!trimmed) return null;
  const cleaned = trimmed.replace(/^\/?(?:logos\/)?/, '');
  if (!cleaned || cleaned.includes('/') || cleaned.includes('\\') || cleaned === '.' || cleaned === '..') {
    return null;
  }
  const ext = path.extname(cleaned).toLowerCase();
  if (!ALLOWED_LOGO_EXTS.has(ext)) return null;
  return cleaned;
};

// Resolve tile logos against `<packPath>/logos/<file>`:
// - if the file exists, rewrite `tile.logo` to the pack logo URL
// - if missing or invalid, strip `tile.logo` so nothing is shown.
const resolvePackLogos = (pack: LoadedPack, packPath: string): LoadedPack => {
  const logosDir = path.join(packPath, 'logos');
  const tiles = pack.tiles.map((tile) => {
    if (!tile.logo) return tile;
    const fileName = normalizeLogoFileName(tile.logo);
    if (!fileName) {
      const rest = { ...tile };
      delete rest.logo;
      return rest;
    }
    const fullPath = path.join(logosDir, fileName);
    if (!fs.existsSync(fullPath) || !fs.statSync(fullPath).isFile()) {
      const rest = { ...tile };
      delete rest.logo;
      return rest;
    }
    return {
      ...tile,
      logo: `/api/packs/${encodeURIComponent(pack.name)}/logos/${encodeURIComponent(fileName)}`,
    };
  });
  return { ...pack, tiles };
};

const resolveDefaultPacksDir = (): string => {
  if (process.env.PACKS_DIR) {
    return path.resolve(process.env.PACKS_DIR);
  }
  const candidates = [
    // Monorepo dev/test layout: apps/server/src -> ../../../packs
    path.resolve(currentDir, '..', '..', '..', 'packs'),
    // Standalone / Docker layout: /app/server/src -> /app/packs
    path.resolve(currentDir, '..', '..', 'packs'),
    path.resolve(process.cwd(), 'packs'),
  ];
  return candidates.find((dir) => fs.existsSync(dir)) ?? candidates[0];
};

const readJsonFile = (
  filePath: string,
  fileName: string,
  errors: string[],
): unknown => {
  if (!fs.existsSync(filePath)) {
    errors.push(`missing ${fileName}`);
    return undefined;
  }
  try {
    const raw = fs.readFileSync(filePath, 'utf-8');
    return JSON.parse(raw) as unknown;
  } catch (err) {
    const detail = err instanceof Error ? err.message : String(err);
    errors.push(`invalid JSON in ${fileName}: ${detail}`);
    return undefined;
  }
};

// Scan `packsDir` for subdirectories, validate each pack's 3 JSON files, and
// return only the valid packs. Invalid packs are logged and omitted.
export const loadPacksFromDir = (
  packsDir: string,
  logger: PackLogger = console,
): Map<string, LoadedPack> => {
  const validPacks = new Map<string, LoadedPack>();

  if (!fs.existsSync(packsDir) || !fs.statSync(packsDir).isDirectory()) {
    logger.warn(`[packs] Packs directory not found: ${packsDir}`);
    return validPacks;
  }

  const entries = fs.readdirSync(packsDir, { withFileTypes: true });
  const dirNames = entries
    .filter((entry) => entry.isDirectory() && !entry.name.startsWith('.'))
    .map((entry) => entry.name)
    .sort((a, b) => {
      if (a === 'default') return -1;
      if (b === 'default') return 1;
      return a.localeCompare(b);
    });

  dirNames.forEach((packName) => {
    const packPath = path.join(packsDir, packName);
    const readErrors: string[] = [];
    const [rawTiles, rawChance, rawChest] = REQUIRED_FILES.map((fileName) => (
      readJsonFile(path.join(packPath, fileName), fileName, readErrors)
    ));

    if (readErrors.length > 0) {
      logger.warn(`[packs] Pack "${packName}" failed validation: ${readErrors.join('; ')}`);
      return;
    }

    const result = validatePack(packName, rawTiles, rawChance, rawChest);
    if (!result.ok) {
      logger.warn(`[packs] Pack "${packName}" failed validation: ${result.errors.join('; ')}`);
      return;
    }

    validPacks.set(packName, resolvePackLogos(result.pack, packPath));
  });

  if (validPacks.size > 0) {
    logger.log(`[packs] Loaded ${validPacks.size} pack(s): ${[...validPacks.keys()].join(', ')}`);
  } else {
    logger.warn(`[packs] No valid packs found in ${packsDir}; falling back to built-in default pack.`);
  }

  return validPacks;
};

let initialized = false;
let registry = new Map<string, RegisteredPack>();

export const initPacks = (
  packsDir: string = resolveDefaultPacksDir(),
  logger: PackLogger = console,
): string[] => {
  const loaded = loadPacksFromDir(packsDir, logger);
  registry = new Map(
    [...loaded.entries()].map(([name, pack]) => [
      name,
      { pack, dir: path.join(packsDir, name) },
    ]),
  );
  initialized = true;
  return [...registry.keys()];
};

const ensureInitialized = (): void => {
  if (!initialized) initPacks();
};

export const getAvailablePackNames = (): string[] => {
  ensureInitialized();
  return [...registry.keys()];
};

export const getPack = (name: string | undefined): LoadedPack | undefined => {
  ensureInitialized();
  if (!name) return undefined;
  return registry.get(name)?.pack;
};

export const getPackLogoPath = (packName: string, rawFileName: string): string | null => {
  ensureInitialized();
  const entry = registry.get(packName);
  if (!entry) return null;
  const fileName = normalizeLogoFileName(rawFileName);
  if (!fileName) return null;
  const fullPath = path.join(entry.dir, 'logos', fileName);
  if (!fs.existsSync(fullPath) || !fs.statSync(fullPath).isFile()) return null;
  return fullPath;
};

export const resolvePack = (name: string | undefined): LoadedPack => {
  ensureInitialized();
  if (name && registry.has(name)) {
    return registry.get(name)!.pack;
  }
  const first = registry.values().next().value;
  return first?.pack ?? defaultPack;
};
