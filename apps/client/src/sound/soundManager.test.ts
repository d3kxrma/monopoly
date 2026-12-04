import { describe, expect, it } from 'vitest';
import {
  clampVolume,
  createSoundManager,
  DEFAULT_MUSIC_STYLE,
  DEFAULT_MUSIC_VOLUME,
  DEFAULT_VOLUME,
  MUSIC_MUTED_KEY,
  MUSIC_STYLE_KEY,
  MUSIC_VOLUME_KEY,
  SOUND_MUTED_KEY,
  SOUND_VOLUME_KEY,
  type AudioPlayerLike,
  type SoundStorage,
} from './soundManager';

const createMemoryStorage = (): SoundStorage => {
  const data = new Map<string, string>();
  return {
    getItem: (key) => data.get(key) ?? null,
    setItem: (key, value) => { data.set(key, value); },
  };
};

interface FakeAudio extends AudioPlayerLike {
  playCount: number;
  pauseCount: number;
  emit: (event: 'ended' | 'error') => void;
}

const createFakeAudio = (): FakeAudio => {
  const listeners: Record<'ended' | 'error', Set<() => void>> = {
    ended: new Set(),
    error: new Set(),
  };
  const fake: FakeAudio = {
    src: '',
    volume: 1,
    currentTime: 0,
    playCount: 0,
    pauseCount: 0,
    play: () => {
      fake.playCount += 1;
      return Promise.resolve();
    },
    pause: () => {
      fake.pauseCount += 1;
    },
    addEventListener: (event, listener) => {
      listeners[event].add(listener);
    },
    removeEventListener: (event, listener) => {
      listeners[event].delete(listener);
    },
    emit: (event) => {
      listeners[event].forEach((fn) => fn());
    },
  };
  return fake;
};

describe('soundManager', () => {
  it('clamps volume to [0, 1] and falls back to default for non-finite values', () => {
    expect(clampVolume(-0.5)).toBe(0);
    expect(clampVolume(0)).toBe(0);
    expect(clampVolume(0.45)).toBe(0.45);
    expect(clampVolume(1.8)).toBe(1);
    expect(clampVolume(Number.NaN)).toBe(DEFAULT_VOLUME);
    expect(clampVolume(Number.POSITIVE_INFINITY)).toBe(DEFAULT_VOLUME);
  });

  it('persists SFX, music volume/mute, and music style independently and restores them on reload', () => {
    const storage = createMemoryStorage();
    const mgr1 = createSoundManager(storage);
    expect(mgr1.getSnapshot()).toEqual({
      volume: DEFAULT_VOLUME,
      muted: false,
      musicVolume: DEFAULT_MUSIC_VOLUME,
      musicMuted: false,
      musicStyle: DEFAULT_MUSIC_STYLE,
      musicStyles: [{ name: DEFAULT_MUSIC_STYLE, tracks: [] }],
    });

    mgr1.setVolume(0.35);
    mgr1.toggleMuted();
    mgr1.setMusicVolume(0.5);
    mgr1.toggleMusicMuted();
    mgr1.setMusicStyle('jazz');
    expect(mgr1.getSnapshot()).toEqual({
      volume: 0.35,
      muted: true,
      musicVolume: 0.5,
      musicMuted: true,
      musicStyle: 'jazz',
      musicStyles: [{ name: DEFAULT_MUSIC_STYLE, tracks: [] }],
    });
    expect(storage.getItem(SOUND_VOLUME_KEY)).toBe('0.35');
    expect(storage.getItem(SOUND_MUTED_KEY)).toBe('true');
    expect(storage.getItem(MUSIC_VOLUME_KEY)).toBe('0.5');
    expect(storage.getItem(MUSIC_MUTED_KEY)).toBe('true');
    expect(storage.getItem(MUSIC_STYLE_KEY)).toBe('jazz');

    // Simulate reload with a fresh manager reading the same storage
    const mgr2 = createSoundManager(storage);
    expect(mgr2.getSnapshot()).toEqual({
      volume: 0.35,
      muted: true,
      musicVolume: 0.5,
      musicMuted: true,
      musicStyle: 'jazz',
      musicStyles: [{ name: DEFAULT_MUSIC_STYLE, tracks: [] }],
    });

    mgr2.setVolume(2.5);
    mgr2.setMuted(false);
    mgr2.setMusicVolume(-1);
    mgr2.setMusicMuted(false);
    expect(mgr2.getSnapshot()).toEqual({
      volume: 1,
      muted: false,
      musicVolume: 0,
      musicMuted: false,
      musicStyle: 'jazz',
      musicStyles: [{ name: DEFAULT_MUSIC_STYLE, tracks: [] }],
    });
  });

  it('gates background music behind user gesture unlock, active room, mute, and tab visibility', () => {
    const mgr = createSoundManager(createMemoryStorage());
    expect(mgr.isMusicPlaying()).toBe(false);

    // Active room before unlock -> still not playing (respects autoplay policy)
    mgr.setMusicActive(true);
    expect(mgr.isMusicPlaying()).toBe(false);

    // User gesture unlocks -> music starts
    mgr.unlock();
    expect(mgr.isMusicPlaying()).toBe(true);

    // Muting SFX does not stop background music
    mgr.setMuted(true);
    expect(mgr.isMusicPlaying()).toBe(true);

    // Switching to hidden tab pauses music; returning resumes it
    mgr.handleVisibilityChange(true);
    expect(mgr.isMusicPlaying()).toBe(false);
    mgr.handleVisibilityChange(false);
    expect(mgr.isMusicPlaying()).toBe(true);

    // Muting music stops it; leaving room stops it
    mgr.setMusicMuted(true);
    expect(mgr.isMusicPlaying()).toBe(false);
    mgr.setMusicMuted(false);
    expect(mgr.isMusicPlaying()).toBe(true);
    mgr.setMusicActive(false);
    expect(mgr.isMusicPlaying()).toBe(false);
  });

  it('loops tracks within the selected music style and switches playlists cleanly', () => {
    const storage = createMemoryStorage();
    const fakeAudio = createFakeAudio();
    const mgr = createSoundManager(storage, () => fakeAudio);

    mgr.setMusicStyles([
      { name: 'default', tracks: ['/api/music/default/01.mp3', '/api/music/default/02.mp3'] },
      { name: 'lofi', tracks: ['/api/music/lofi/beat.mp3'] },
    ]);

    mgr.setMusicActive(true);
    mgr.unlock();

    expect(fakeAudio.src).toBe('/api/music/default/01.mp3');
    expect(fakeAudio.volume).toBe(DEFAULT_MUSIC_VOLUME);
    expect(fakeAudio.playCount).toBe(1);

    // Track 1 ends -> advances to track 2
    fakeAudio.emit('ended');
    expect(fakeAudio.src).toBe('/api/music/default/02.mp3');
    expect(fakeAudio.playCount).toBe(2);

    // Track 2 ends -> loops back to track 1
    fakeAudio.emit('ended');
    expect(fakeAudio.src).toBe('/api/music/default/01.mp3');
    expect(fakeAudio.playCount).toBe(3);

    // Switching style starts from track 0 of the new style
    mgr.setMusicStyle('lofi');
    expect(fakeAudio.src).toBe('/api/music/lofi/beat.mp3');
    expect(fakeAudio.playCount).toBe(4);

    // Single-track style loops back to itself on ended
    fakeAudio.currentTime = 42;
    fakeAudio.emit('ended');
    expect(fakeAudio.src).toBe('/api/music/lofi/beat.mp3');
    expect(fakeAudio.currentTime).toBe(0);
    expect(fakeAudio.playCount).toBe(5);

    // Volume change updates audio element volume
    mgr.setMusicVolume(0.7);
    expect(fakeAudio.volume).toBe(0.7);

    // Missing saved style falls back to first available style when styles load
    mgr.setMusicStyle('removed-style');
    mgr.setMusicStyles([
      { name: 'default', tracks: ['/api/music/default/01.mp3'] },
    ]);
    expect(mgr.getSnapshot().musicStyle).toBe('default');
    expect(fakeAudio.src).toBe('/api/music/default/01.mp3');
  });

  it('handles storage errors gracefully without throwing', () => {
    const brokenStorage: SoundStorage = {
      getItem: () => { throw new Error('blocked'); },
      setItem: () => { throw new Error('QuotaExceededError'); },
    };
    const mgr = createSoundManager(brokenStorage);
    expect(mgr.getSnapshot()).toEqual({
      volume: DEFAULT_VOLUME,
      muted: false,
      musicVolume: DEFAULT_MUSIC_VOLUME,
      musicMuted: false,
      musicStyle: DEFAULT_MUSIC_STYLE,
      musicStyles: [{ name: DEFAULT_MUSIC_STYLE, tracks: [] }],
    });
    expect(() => mgr.setVolume(0.8)).not.toThrow();
    expect(() => mgr.toggleMuted()).not.toThrow();
    expect(() => mgr.setMusicVolume(0.4)).not.toThrow();
    expect(() => mgr.toggleMusicMuted()).not.toThrow();
    expect(() => mgr.setMusicStyle('jazz')).not.toThrow();
    expect(mgr.getSnapshot()).toEqual({
      volume: 0.8,
      muted: true,
      musicVolume: 0.4,
      musicMuted: true,
      musicStyle: 'jazz',
      musicStyles: [{ name: DEFAULT_MUSIC_STYLE, tracks: [] }],
    });
  });
});
