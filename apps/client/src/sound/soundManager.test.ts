import { describe, expect, it } from 'vitest';
import {
  clampVolume,
  createSoundManager,
  DEFAULT_VOLUME,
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

  it('persists volume and mute state to storage and restores them on reload', () => {
    const storage = createMemoryStorage();
    const mgr1 = createSoundManager(storage);
    expect(mgr1.getSnapshot()).toEqual({ volume: DEFAULT_VOLUME, muted: false });

    mgr1.setVolume(0.35);
    mgr1.toggleMuted();
    expect(mgr1.getSnapshot()).toEqual({ volume: 0.35, muted: true });
    expect(storage.getItem(SOUND_VOLUME_KEY)).toBe('0.35');
    expect(storage.getItem(SOUND_MUTED_KEY)).toBe('true');

    // Simulate reload with a fresh manager reading the same storage
    const mgr2 = createSoundManager(storage);
    expect(mgr2.getSnapshot()).toEqual({ volume: 0.35, muted: true });

    mgr2.setVolume(2.5);
    mgr2.setMuted(false);
    expect(mgr2.getSnapshot()).toEqual({ volume: 1, muted: false });
  });

  it('handles storage errors gracefully without throwing', () => {
    const brokenStorage: SoundStorage = {
      getItem: () => { throw new Error('blocked'); },
      setItem: () => { throw new Error('QuotaExceededError'); },
    };
    const mgr = createSoundManager(brokenStorage);
    expect(mgr.getSnapshot()).toEqual({ volume: DEFAULT_VOLUME, muted: false });
    expect(() => mgr.setVolume(0.8)).not.toThrow();
    expect(() => mgr.toggleMuted()).not.toThrow();
    expect(mgr.getSnapshot()).toEqual({ volume: 0.8, muted: true });
  });
});
