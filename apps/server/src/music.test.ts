import fs from 'fs';
import os from 'os';
import path from 'path';
import {
  afterEach, describe, expect, it, vi,
} from 'vitest';
import {
  getAvailableMusicStyles,
  getMusicTrackPath,
  initMusic,
  loadMusicFromDir,
} from './music';

const repoRoot = path.resolve(import.meta.dirname, '..', '..', '..');
const tempDirs: string[] = [];

const makeTempDir = (): string => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'monopoly-music-test-'));
  tempDirs.push(dir);
  return dir;
};

const writeFiles = (baseDir: string, styleName: string, fileNames: string[]) => {
  const dir = path.join(baseDir, styleName);
  fs.mkdirSync(dir, { recursive: true });
  fileNames.forEach((name) => {
    fs.writeFileSync(path.join(dir, name), 'fake-audio');
  });
};

afterEach(() => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop()!;
    fs.rmSync(dir, { recursive: true, force: true });
  }
  initMusic(path.join(repoRoot, 'music'), {
    log: () => {},
    warn: () => {},
    error: () => {},
  });
});

describe('music loader', () => {
  it('discovers subfolders as music styles, sorts default first, and skips empty custom folders', () => {
    const tmp = makeTempDir();
    writeFiles(tmp, 'jazz', ['track-10.mp3', 'track-2.mp3', 'cover.jpg', '.hidden.mp3']);
    writeFiles(tmp, 'default', ['01-theme.ogg']);
    writeFiles(tmp, 'ambient', ['pad.wav', 'chimes.m4a']);
    writeFiles(tmp, 'empty-style', ['notes.txt']);
    writeFiles(tmp, '.hidden-style', ['ignored.mp3']);

    const logger = { log: vi.fn(), warn: vi.fn(), error: vi.fn() };
    const loaded = loadMusicFromDir(tmp, logger);

    expect([...loaded.keys()]).toEqual(['default', 'ambient', 'jazz']);
    expect(loaded.get('default')?.info.tracks).toEqual([
      '/api/music/default/01-theme.ogg',
    ]);
    expect(loaded.get('jazz')?.info.tracks).toEqual([
      '/api/music/jazz/track-2.mp3',
      '/api/music/jazz/track-10.mp3',
    ]);
    expect(loaded.get('ambient')?.info.tracks).toEqual([
      '/api/music/ambient/chimes.m4a',
      '/api/music/ambient/pad.wav',
    ]);
    expect(logger.warn).toHaveBeenCalledWith(expect.stringContaining('empty-style'));
  });

  it('always includes default style even when music/default has no audio files', () => {
    const tmp = makeTempDir();
    writeFiles(tmp, 'default', ['.gitkeep']);
    writeFiles(tmp, 'lofi', ['beat.mp3']);

    const silent = { log: () => {}, warn: () => {}, error: () => {} };
    initMusic(tmp, silent);

    expect(getAvailableMusicStyles()).toEqual([
      { name: 'default', tracks: [] },
      { name: 'lofi', tracks: ['/api/music/lofi/beat.mp3'] },
    ]);
  });

  it('resolves valid track paths and blocks traversal or unsupported extensions', () => {
    const tmp = makeTempDir();
    writeFiles(tmp, 'lofi', ['beat 1.mp3', 'readme.txt']);

    const silent = { log: () => {}, warn: () => {}, error: () => {} };
    initMusic(tmp, silent);

    expect(getMusicTrackPath('lofi', 'beat 1.mp3')).toBe(path.join(tmp, 'lofi', 'beat 1.mp3'));
    expect(getMusicTrackPath('lofi', 'missing.mp3')).toBeNull();
    expect(getMusicTrackPath('lofi', 'readme.txt')).toBeNull();
    expect(getMusicTrackPath('lofi', '../lofi/beat 1.mp3')).toBeNull();
    expect(getMusicTrackPath('unknown', 'beat 1.mp3')).toBeNull();
  });
});
