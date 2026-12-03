import { describe, expect, it } from 'vitest';
import {
  clampVolume,
  createSoundManager,
  DEFAULT_MUSIC_VOLUME,
  DEFAULT_VOLUME,
  MUSIC_MUTED_KEY,
  MUSIC_VOLUME_KEY,
  SOUND_MUTED_KEY,
  SOUND_VOLUME_KEY,
  type SoundStorage,
} from './soundManager';

const createMemoryStorage = (): SoundStorage => {
  const data = new Map<string, string>();
  return {
    getItem: (key) => data.get(key) ?? null,
    setItem: (key, value) => { data.set(key, value); },
  };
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

  it('persists SFX and music volume/mute state independently and restores them on reload', () => {
    const storage = createMemoryStorage();
    const mgr1 = createSoundManager(storage);
    expect(mgr1.getSnapshot()).toEqual({
      volume: DEFAULT_VOLUME,
      muted: false,
      musicVolume: DEFAULT_MUSIC_VOLUME,
      musicMuted: false,
    });

    mgr1.setVolume(0.35);
    mgr1.toggleMuted();
    mgr1.setMusicVolume(0.5);
    mgr1.toggleMusicMuted();
    expect(mgr1.getSnapshot()).toEqual({
      volume: 0.35,
      muted: true,
      musicVolume: 0.5,
      musicMuted: true,
    });
    expect(storage.getItem(SOUND_VOLUME_KEY)).toBe('0.35');
    expect(storage.getItem(SOUND_MUTED_KEY)).toBe('true');
    expect(storage.getItem(MUSIC_VOLUME_KEY)).toBe('0.5');
    expect(storage.getItem(MUSIC_MUTED_KEY)).toBe('true');

    // Simulate reload with a fresh manager reading the same storage
    const mgr2 = createSoundManager(storage);
    expect(mgr2.getSnapshot()).toEqual({
      volume: 0.35,
      muted: true,
      musicVolume: 0.5,
      musicMuted: true,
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
    });
    expect(() => mgr.setVolume(0.8)).not.toThrow();
    expect(() => mgr.toggleMuted()).not.toThrow();
    expect(() => mgr.setMusicVolume(0.4)).not.toThrow();
    expect(() => mgr.toggleMusicMuted()).not.toThrow();
    expect(mgr.getSnapshot()).toEqual({
      volume: 0.8,
      muted: true,
      musicVolume: 0.4,
      musicMuted: true,
    });
  });
});
