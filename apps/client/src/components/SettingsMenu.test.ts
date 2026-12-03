import { describe, expect, it } from 'vitest';
import { createSoundManager, type SoundStorage } from '../sound/soundManager';
import { applyMusicVolumeChange, applySfxVolumeChange } from './SettingsMenu';

const createMemoryStorage = (): SoundStorage => {
  const data = new Map<string, string>();
  return {
    getItem: (key) => data.get(key) ?? null,
    setItem: (key, value) => { data.set(key, value); },
  };
};

describe('SettingsMenu audio channel helpers', () => {
  it('adjusts SFX volume and auto-unmutes SFX without affecting music', () => {
    const mgr = createSoundManager(createMemoryStorage());
    mgr.setMuted(true);
    mgr.setMusicMuted(true);
    mgr.setMusicVolume(0.2);

    applySfxVolumeChange(mgr, 0.75);

    expect(mgr.getSnapshot()).toEqual({
      volume: 0.75,
      muted: false,
      musicVolume: 0.2,
      musicMuted: true,
    });
  });

  it('adjusts Music volume and auto-unmutes Music without affecting SFX', () => {
    const mgr = createSoundManager(createMemoryStorage());
    mgr.setMuted(true);
    mgr.setVolume(0.4);
    mgr.setMusicMuted(true);

    applyMusicVolumeChange(mgr, 0.6);

    expect(mgr.getSnapshot()).toEqual({
      volume: 0.4,
      muted: true,
      musicVolume: 0.6,
      musicMuted: false,
    });
  });

  it('keeps channel muted if volume slider is set to 0', () => {
    const mgr = createSoundManager(createMemoryStorage());
    mgr.setMuted(true);
    mgr.setMusicMuted(true);

    applySfxVolumeChange(mgr, 0);
    applyMusicVolumeChange(mgr, 0);

    expect(mgr.getSnapshot().muted).toBe(true);
    expect(mgr.getSnapshot().musicMuted).toBe(true);
  });
});
