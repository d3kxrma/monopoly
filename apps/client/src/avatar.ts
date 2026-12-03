const AVATAR_SIZE = 160;
const MAX_INPUT_BYTES = 10 * 1024 * 1024;
export const AVATAR_STORAGE_KEY = 'playerAvatar';

export interface AvatarStorage {
  getItem: (key: string) => string | null;
  setItem: (key: string, value: string) => void;
  removeItem: (key: string) => void;
}

function getDefaultStorage(): AvatarStorage | undefined {
  try {
    return typeof localStorage !== 'undefined' ? localStorage : undefined;
  } catch {
    return undefined;
  }
}

export function loadSavedAvatar(storage: AvatarStorage | undefined = getDefaultStorage()): string {
  try {
    const saved = storage?.getItem(AVATAR_STORAGE_KEY);
    if (typeof saved === 'string' && saved.startsWith('data:image/')) {
      return saved;
    }
  } catch {
    // Ignore storage access errors (e.g. private mode / blocked storage).
  }
  return '';
}

export function saveAvatar(
  dataUrl: string,
  storage: AvatarStorage | undefined = getDefaultStorage(),
): boolean {
  if (!dataUrl || !dataUrl.startsWith('data:image/')) return false;
  try {
    storage?.setItem(AVATAR_STORAGE_KEY, dataUrl);
    return Boolean(storage);
  } catch {
    // Ignore quota or storage access errors so joining still succeeds.
    return false;
  }
}

export function clearSavedAvatar(storage: AvatarStorage | undefined = getDefaultStorage()): void {
  try {
    storage?.removeItem(AVATAR_STORAGE_KEY);
  } catch {
    // Ignore storage access errors.
  }
}

// Load an uploaded image file, centre-crop it to a square, resize to 160x160,
// and encode as a compact data URL (WebP with JPEG fallback).
export async function processAvatarFile(file: File): Promise<string> {
  if (!file.type.startsWith('image/')) {
    throw new Error('error.avatarInvalid');
  }
  if (file.size > MAX_INPUT_BYTES) {
    throw new Error('error.avatarTooLarge');
  }

  const objectUrl = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const image = new Image();
      image.onload = () => resolve(image);
      image.onerror = () => reject(new Error('error.avatarInvalid'));
      image.src = objectUrl;
    });

    const canvas = document.createElement('canvas');
    canvas.width = AVATAR_SIZE;
    canvas.height = AVATAR_SIZE;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('error.avatarInvalid');

    const side = Math.min(img.naturalWidth, img.naturalHeight);
    const sx = (img.naturalWidth - side) / 2;
    const sy = (img.naturalHeight - side) / 2;
    ctx.drawImage(img, sx, sy, side, side, 0, 0, AVATAR_SIZE, AVATAR_SIZE);

    const webp = canvas.toDataURL('image/webp', 0.82);
    if (webp.startsWith('data:image/webp;base64,')) return webp;
    return canvas.toDataURL('image/jpeg', 0.85);
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}
