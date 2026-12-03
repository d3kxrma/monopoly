import { describe, expect, it } from 'vitest';
import {
  AVATAR_STORAGE_KEY,
  clearSavedAvatar,
  loadSavedAvatar,
  saveAvatar,
  type AvatarStorage,
} from './avatar';

const createMemoryStorage = (): AvatarStorage => {
  const data = new Map<string, string>();
  return {
    getItem: (key) => data.get(key) ?? null,
    setItem: (key, value) => { data.set(key, value); },
    removeItem: (key) => { data.delete(key); },
  };
};

describe('avatar localStorage helpers', () => {
  const sampleWebp = 'data:image/webp;base64,UklGRh4AAABXRUJQVlA4TBEAAAAvAAAAAAfQ//73v/+BiOh/AAA=';
  const sampleJpeg = 'data:image/jpeg;base64,/9j/4AAQSkZJRgABAQAAAQABAAD/';

  it('saves and loads a valid avatar data URL', () => {
    const storage = createMemoryStorage();
    expect(loadSavedAvatar(storage)).toBe('');

    expect(saveAvatar(sampleWebp, storage)).toBe(true);
    expect(storage.getItem(AVATAR_STORAGE_KEY)).toBe(sampleWebp);
    expect(loadSavedAvatar(storage)).toBe(sampleWebp);

    expect(saveAvatar(sampleJpeg, storage)).toBe(true);
    expect(loadSavedAvatar(storage)).toBe(sampleJpeg);
  });

  it('clears saved avatar from storage', () => {
    const storage = createMemoryStorage();
    saveAvatar(sampleWebp, storage);
    clearSavedAvatar(storage);
    expect(storage.getItem(AVATAR_STORAGE_KEY)).toBeNull();
    expect(loadSavedAvatar(storage)).toBe('');
  });

  it('rejects non-image data URLs on save and ignores corrupted stored values on load', () => {
    const storage = createMemoryStorage();
    expect(saveAvatar('', storage)).toBe(false);
    expect(saveAvatar('https://example.com/a.png', storage)).toBe(false);
    expect(storage.getItem(AVATAR_STORAGE_KEY)).toBeNull();

    storage.setItem(AVATAR_STORAGE_KEY, 'not-a-data-url');
    expect(loadSavedAvatar(storage)).toBe('');
  });

  it('handles localStorage quota and access errors gracefully without throwing', () => {
    const throwingStorage: AvatarStorage = {
      getItem: () => { throw new Error('SecurityError'); },
      setItem: () => { throw new Error('QuotaExceededError'); },
      removeItem: () => { throw new Error('SecurityError'); },
    };

    expect(saveAvatar(sampleWebp, throwingStorage)).toBe(false);
    expect(loadSavedAvatar(throwingStorage)).toBe('');
    expect(() => clearSavedAvatar(throwingStorage)).not.toThrow();
  });
});
