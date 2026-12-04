import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const currentDir = path.dirname(fileURLToPath(import.meta.url));
const ALLOWED_AUDIO_EXTS = new Set([
  '.mp3',
  '.ogg',
  '.wav',
  '.m4a',
  '.aac',
  '.flac',
  '.webm',
]);

type MusicLogger = Pick<Console, 'log' | 'warn' | 'error'>;

export interface MusicStyleInfo {
  name: string;
  tracks: string[];
}

interface RegisteredMusicStyle {
  info: MusicStyleInfo;
  dir: string;
}

export const normalizeTrackFileName = (rawFileName: string): string | null => {
  const trimmed = rawFileName.trim();
  if (
    !trimmed
    || trimmed.includes('/')
    || trimmed.includes('\\')
    || trimmed === '.'
    || trimmed === '..'
    || trimmed.startsWith('.')
  ) {
    return null;
  }
  const ext = path.extname(trimmed).toLowerCase();
  if (!ALLOWED_AUDIO_EXTS.has(ext)) return null;
  return trimmed;
};

const resolveDefaultMusicDir = (): string => {
  if (process.env.MUSIC_DIR) {
    return path.resolve(process.env.MUSIC_DIR);
  }
  const candidates = [
    // Monorepo dev/test layout: apps/server/src -> ../../../music
    path.resolve(currentDir, '..', '..', '..', 'music'),
    // Standalone / Docker layout: /app/server/src -> /app/music
    path.resolve(currentDir, '..', '..', 'music'),
    path.resolve(process.cwd(), 'music'),
  ];
  return candidates.find((dir) => fs.existsSync(dir)) ?? candidates[0];
};

const listAudioFiles = (styleDir: string): string[] => (
  fs.readdirSync(styleDir, { withFileTypes: true })
    .filter((entry) => entry.isFile() && normalizeTrackFileName(entry.name) !== null)
    .map((entry) => entry.name)
    .sort((a, b) => a.localeCompare(b, undefined, { numeric: true }))
);

// Scan `musicDir` for subdirectories; each subdirectory becomes a selectable music
// style whose audio files play in a loop. Always includes `default` first (even if
// `music/default` has no audio files yet, so the client can fall back to built-in music).
export const loadMusicFromDir = (
  musicDir: string,
  logger: MusicLogger = console,
): Map<string, RegisteredMusicStyle> => {
  const styles = new Map<string, RegisteredMusicStyle>();

  if (!fs.existsSync(musicDir) || !fs.statSync(musicDir).isDirectory()) {
    logger.warn(`[music] Music directory not found: ${musicDir}`);
    styles.set('default', { info: { name: 'default', tracks: [] }, dir: path.join(musicDir, 'default') });
    return styles;
  }

  const entries = fs.readdirSync(musicDir, { withFileTypes: true });
  const dirNames = entries
    .filter((entry) => entry.isDirectory() && !entry.name.startsWith('.'))
    .map((entry) => entry.name)
    .sort((a, b) => {
      if (a === 'default') return -1;
      if (b === 'default') return 1;
      return a.localeCompare(b, undefined, { numeric: true });
    });

  if (!dirNames.includes('default')) {
    styles.set('default', { info: { name: 'default', tracks: [] }, dir: path.join(musicDir, 'default') });
  }

  dirNames.forEach((styleName) => {
    const styleDir = path.join(musicDir, styleName);
    const files = listAudioFiles(styleDir);
    if (files.length === 0 && styleName !== 'default') {
      logger.warn(`[music] Style "${styleName}" has no supported audio tracks; skipping.`);
      return;
    }
    const tracks = files.map(
      (fileName) => `/api/music/${encodeURIComponent(styleName)}/${encodeURIComponent(fileName)}`,
    );
    styles.set(styleName, { info: { name: styleName, tracks }, dir: styleDir });
  });

  logger.log(`[music] Loaded ${styles.size} music style(s): ${[...styles.keys()].join(', ')}`);
  return styles;
};

let initialized = false;
let registry = new Map<string, RegisteredMusicStyle>();

export const initMusic = (
  musicDir: string = resolveDefaultMusicDir(),
  logger: MusicLogger = console,
): MusicStyleInfo[] => {
  registry = loadMusicFromDir(musicDir, logger);
  initialized = true;
  return [...registry.values()].map((entry) => entry.info);
};

const ensureInitialized = (): void => {
  if (!initialized) initMusic();
};

export const getAvailableMusicStyles = (): MusicStyleInfo[] => {
  ensureInitialized();
  return [...registry.values()].map((entry) => entry.info);
};

export const getMusicTrackPath = (styleName: string, rawFileName: string): string | null => {
  ensureInitialized();
  const entry = registry.get(styleName);
  if (!entry) return null;
  const fileName = normalizeTrackFileName(rawFileName);
  if (!fileName) return null;
  const fullPath = path.join(entry.dir, fileName);
  if (!fs.existsSync(fullPath) || !fs.statSync(fullPath).isFile()) return null;
  return fullPath;
};
