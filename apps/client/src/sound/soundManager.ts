export type SoundName =
  | 'dice'
  | 'step'
  | 'buy'
  | 'pay'
  | 'collect'
  | 'card'
  | 'build'
  | 'jail'
  | 'bid'
  | 'auctionWin'
  | 'monopoly'
  | 'bankrupt'
  | 'victory';

export const SOUND_VOLUME_KEY = 'soundVolume';
export const SOUND_MUTED_KEY = 'soundMuted';
export const DEFAULT_VOLUME = 0.6;

export const MUSIC_VOLUME_KEY = 'musicVolume';
export const MUSIC_MUTED_KEY = 'musicMuted';
export const MUSIC_STYLE_KEY = 'musicStyle';
export const DEFAULT_MUSIC_VOLUME = 0.25;
export const DEFAULT_MUSIC_STYLE = 'default';

export interface SoundStorage {
  getItem: (key: string) => string | null;
  setItem: (key: string, value: string) => void;
}

export interface MusicStyle {
  name: string;
  tracks: string[];
}

export interface AudioPlayerLike {
  src: string;
  volume: number;
  currentTime: number;
  play: () => Promise<void> | void;
  pause: () => void;
  addEventListener: (event: 'ended' | 'error', listener: () => void) => void;
  removeEventListener: (event: 'ended' | 'error', listener: () => void) => void;
}

export type AudioFactory = () => AudioPlayerLike | null;

export interface SoundSnapshot {
  volume: number;
  muted: boolean;
  musicVolume: number;
  musicMuted: boolean;
  musicStyle: string;
  musicStyles: MusicStyle[];
}

export const clampVolume = (value: number, fallback = DEFAULT_VOLUME): number => {
  if (!Number.isFinite(value)) return fallback;
  return Math.min(1, Math.max(0, value));
};

function getDefaultStorage(): SoundStorage | undefined {
  try {
    return typeof localStorage !== 'undefined' ? localStorage : undefined;
  } catch {
    return undefined;
  }
}

const defaultAudioFactory: AudioFactory = () => (
  typeof Audio !== 'undefined' ? new Audio() : null
);

interface ToneSpec {
  freq: number;
  duration: number;
  delay?: number;
  type?: OscillatorType;
  gain?: number;
}

const SOUND_PATTERNS: Record<SoundName, ToneSpec[]> = {
  dice: [
    { freq: 260, duration: 0.05, delay: 0, type: 'triangle', gain: 0.3 },
    { freq: 340, duration: 0.05, delay: 0.05, type: 'triangle', gain: 0.28 },
    { freq: 420, duration: 0.06, delay: 0.1, type: 'triangle', gain: 0.25 },
  ],
  step: [{ freq: 520, duration: 0.035, type: 'sine', gain: 0.18 }],
  buy: [
    { freq: 523, duration: 0.08, delay: 0, type: 'sine', gain: 0.3 },
    { freq: 659, duration: 0.12, delay: 0.07, type: 'sine', gain: 0.32 },
  ],
  pay: [
    { freq: 360, duration: 0.09, delay: 0, type: 'sine', gain: 0.28 },
    { freq: 260, duration: 0.14, delay: 0.08, type: 'sine', gain: 0.26 },
  ],
  collect: [
    { freq: 587, duration: 0.07, delay: 0, type: 'sine', gain: 0.28 },
    { freq: 880, duration: 0.13, delay: 0.06, type: 'sine', gain: 0.3 },
  ],
  card: [
    { freq: 440, duration: 0.06, delay: 0, type: 'triangle', gain: 0.24 },
    { freq: 660, duration: 0.09, delay: 0.05, type: 'triangle', gain: 0.24 },
  ],
  build: [
    { freq: 330, duration: 0.07, delay: 0, type: 'square', gain: 0.18 },
    { freq: 440, duration: 0.09, delay: 0.07, type: 'square', gain: 0.18 },
  ],
  jail: [
    { freq: 220, duration: 0.14, delay: 0, type: 'sawtooth', gain: 0.2 },
    { freq: 165, duration: 0.2, delay: 0.12, type: 'sawtooth', gain: 0.2 },
  ],
  bid: [{ freq: 620, duration: 0.06, type: 'sine', gain: 0.24 }],
  auctionWin: [
    { freq: 523, duration: 0.08, delay: 0, type: 'triangle', gain: 0.3 },
    { freq: 659, duration: 0.08, delay: 0.08, type: 'triangle', gain: 0.3 },
    { freq: 784, duration: 0.16, delay: 0.16, type: 'triangle', gain: 0.32 },
  ],
  monopoly: [
    { freq: 523, duration: 0.09, delay: 0, type: 'sine', gain: 0.3 },
    { freq: 659, duration: 0.09, delay: 0.08, type: 'sine', gain: 0.3 },
    { freq: 784, duration: 0.09, delay: 0.16, type: 'sine', gain: 0.3 },
    { freq: 1046, duration: 0.22, delay: 0.24, type: 'sine', gain: 0.34 },
  ],
  bankrupt: [
    { freq: 280, duration: 0.14, delay: 0, type: 'sawtooth', gain: 0.22 },
    { freq: 210, duration: 0.16, delay: 0.14, type: 'sawtooth', gain: 0.22 },
    { freq: 140, duration: 0.26, delay: 0.28, type: 'sawtooth', gain: 0.22 },
  ],
  victory: [
    { freq: 523, duration: 0.1, delay: 0, type: 'triangle', gain: 0.3 },
    { freq: 659, duration: 0.1, delay: 0.1, type: 'triangle', gain: 0.3 },
    { freq: 784, duration: 0.1, delay: 0.2, type: 'triangle', gain: 0.3 },
    { freq: 1046, duration: 0.3, delay: 0.3, type: 'triangle', gain: 0.36 },
  ],
};

// Warm lounge chord progression (Cmaj7 -> Am7 -> Fmaj7 -> G6) played softly in a loop
// when the selected music style has no audio files (e.g. empty `music/default/`).
const MUSIC_BAR_SECONDS = 2.4;
const MUSIC_CHORDS: number[][] = [
  [130.81, 261.63, 329.63, 392.0, 493.88],
  [110.0, 220.0, 261.63, 329.63, 392.0],
  [87.31, 174.61, 220.0, 261.63, 329.63],
  [98.0, 196.0, 246.94, 293.66, 329.63],
];

const tracksEqual = (a: string[], b: string[]): boolean => (
  a.length === b.length && a.every((url, idx) => url === b[idx])
);

export function createSoundManager(
  storage: SoundStorage | undefined = getDefaultStorage(),
  createAudio: AudioFactory = defaultAudioFactory,
) {
  const loadNumber = (key: string, fallback: number): number => {
    try {
      const raw = storage?.getItem(key);
      if (raw !== null && raw !== undefined && raw !== '') {
        return clampVolume(Number(raw), fallback);
      }
    } catch {
      // Ignore storage errors.
    }
    return fallback;
  };

  const loadBool = (key: string): boolean => {
    try {
      return storage?.getItem(key) === 'true';
    } catch {
      return false;
    }
  };

  const loadString = (key: string, fallback: string): string => {
    try {
      const raw = storage?.getItem(key);
      if (raw !== null && raw !== undefined && raw.trim() !== '') {
        return raw;
      }
    } catch {
      // Ignore storage errors.
    }
    return fallback;
  };

  let snapshot: SoundSnapshot = {
    volume: loadNumber(SOUND_VOLUME_KEY, DEFAULT_VOLUME),
    muted: loadBool(SOUND_MUTED_KEY),
    musicVolume: loadNumber(MUSIC_VOLUME_KEY, DEFAULT_MUSIC_VOLUME),
    musicMuted: loadBool(MUSIC_MUTED_KEY),
    musicStyle: loadString(MUSIC_STYLE_KEY, DEFAULT_MUSIC_STYLE),
    musicStyles: [{ name: DEFAULT_MUSIC_STYLE, tracks: [] }],
  };

  const listeners = new Set<() => void>();
  let ctx: AudioContext | null = null;
  let musicGain: GainNode | null = null;
  let musicFilter: BiquadFilterNode | null = null;
  let musicTimer: ReturnType<typeof setInterval> | null = null;
  let chordIndex = 0;
  let audioEl: AudioPlayerLike | null = null;
  let currentTrackUrl = '';
  let trackIndex = 0;
  let consecutiveTrackErrors = 0;
  let musicActive = false;
  let unlocked = false;
  let pageHidden = typeof document !== 'undefined' ? document.hidden : false;
  let musicPlaying = false;

  const notify = () => {
    listeners.forEach((fn) => fn());
  };

  const getActiveTracks = (): string[] => {
    const style = snapshot.musicStyles.find((s) => s.name === snapshot.musicStyle)
      ?? snapshot.musicStyles[0];
    return style?.tracks ?? [];
  };

  const ensureContext = (): AudioContext | null => {
    if (typeof window === 'undefined') return null;
    const AudioCtx = window.AudioContext
      ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return null;
    if (!ctx) {
      try {
        ctx = new AudioCtx();
      } catch {
        return null;
      }
    }
    if (ctx.state === 'suspended') {
      void ctx.resume().catch(() => {});
    }
    return ctx;
  };

  const ensureMusicBus = (audioCtx: AudioContext): GainNode => {
    if (!musicGain || !musicFilter) {
      musicFilter = audioCtx.createBiquadFilter();
      musicFilter.type = 'lowpass';
      musicFilter.frequency.setValueAtTime(900, audioCtx.currentTime);
      musicGain = audioCtx.createGain();
      musicGain.gain.setValueAtTime(snapshot.musicMuted ? 0 : snapshot.musicVolume, audioCtx.currentTime);
      musicFilter.connect(musicGain);
      musicGain.connect(audioCtx.destination);
    }
    return musicGain;
  };

  const updateMusicGain = () => {
    const target = snapshot.musicMuted ? 0 : snapshot.musicVolume;
    if (ctx && musicGain) {
      musicGain.gain.setTargetAtTime(target, ctx.currentTime, 0.05);
    }
    if (audioEl) {
      audioEl.volume = target;
    }
  };

  const scheduleChord = (audioCtx: AudioContext) => {
    if (!musicFilter) ensureMusicBus(audioCtx);
    if (!musicFilter) return;
    const chord = MUSIC_CHORDS[chordIndex % MUSIC_CHORDS.length];
    chordIndex = (chordIndex + 1) % MUSIC_CHORDS.length;
    const start = audioCtx.currentTime + 0.02;
    const duration = MUSIC_BAR_SECONDS;

    chord.forEach((freq, idx) => {
      const osc = audioCtx.createOscillator();
      const noteGain = audioCtx.createGain();
      osc.type = idx === 0 ? 'sine' : 'triangle';
      osc.frequency.setValueAtTime(freq, start);
      const peak = idx === 0 ? 0.12 : 0.055;
      noteGain.gain.setValueAtTime(0.0001, start);
      noteGain.gain.exponentialRampToValueAtTime(peak, start + 0.35);
      noteGain.gain.exponentialRampToValueAtTime(0.0001, start + duration);
      osc.connect(noteGain);
      noteGain.connect(musicFilter!);
      osc.start(start);
      osc.stop(start + duration + 0.05);
    });
  };

  const stopSynthLoop = () => {
    if (musicTimer !== null) {
      clearInterval(musicTimer);
      musicTimer = null;
    }
    if (ctx && musicGain) {
      musicGain.gain.setTargetAtTime(0, ctx.currentTime, 0.05);
    }
  };

  const startTrackAt = (tracks: string[], index: number, forceRestart = false) => {
    if (!audioEl) {
      audioEl = createAudio();
      if (!audioEl) return;
      audioEl.addEventListener('ended', handleTrackEnded);
      audioEl.addEventListener('error', handleTrackError);
    }
    const safeIdx = ((index % tracks.length) + tracks.length) % tracks.length;
    trackIndex = safeIdx;
    const targetUrl = tracks[safeIdx];
    audioEl.volume = snapshot.musicMuted ? 0 : snapshot.musicVolume;
    if (currentTrackUrl !== targetUrl) {
      currentTrackUrl = targetUrl;
      audioEl.src = targetUrl;
      audioEl.currentTime = 0;
    } else if (forceRestart) {
      audioEl.currentTime = 0;
    }
    const playResult = audioEl.play();
    if (playResult && typeof playResult.catch === 'function') {
      void playResult.catch(() => {});
    }
  };

  const handleTrackEnded = () => {
    consecutiveTrackErrors = 0;
    if (!musicPlaying) return;
    const tracks = getActiveTracks();
    if (tracks.length === 0) return;
    startTrackAt(tracks, (trackIndex + 1) % tracks.length, true);
  };

  const handleTrackError = () => {
    if (!musicPlaying) return;
    const tracks = getActiveTracks();
    consecutiveTrackErrors += 1;
    if (tracks.length === 0 || consecutiveTrackErrors >= tracks.length) {
      return;
    }
    startTrackAt(tracks, (trackIndex + 1) % tracks.length, true);
  };

  const pauseAudioTrack = (resetTrack = false) => {
    if (audioEl) {
      audioEl.pause();
      if (resetTrack) {
        audioEl.currentTime = 0;
      }
    }
    if (resetTrack) {
      currentTrackUrl = '';
      trackIndex = 0;
      consecutiveTrackErrors = 0;
    }
  };

  const syncMusicPlayback = () => {
    const shouldPlay = musicActive
      && unlocked
      && !pageHidden
      && !snapshot.musicMuted
      && snapshot.musicVolume > 0;

    if (!shouldPlay) {
      stopSynthLoop();
      pauseAudioTrack(false);
      musicPlaying = false;
      return;
    }

    musicPlaying = true;
    const tracks = getActiveTracks();
    if (tracks.length > 0) {
      stopSynthLoop();
      startTrackAt(tracks, trackIndex, false);
      return;
    }

    pauseAudioTrack(false);
    const audioCtx = ensureContext();
    if (!audioCtx) return;
    ensureMusicBus(audioCtx);
    updateMusicGain();

    if (musicTimer === null) {
      scheduleChord(audioCtx);
      musicTimer = setInterval(() => {
        if (!ctx || ctx.state !== 'running') return;
        scheduleChord(ctx);
      }, MUSIC_BAR_SECONDS * 1000);
    }
  };

  const unlock = () => {
    unlocked = true;
    ensureContext();
    syncMusicPlayback();
  };

  const setMusicActive = (active: boolean) => {
    musicActive = Boolean(active);
    syncMusicPlayback();
  };

  const handleVisibilityChange = (hidden: boolean) => {
    pageHidden = Boolean(hidden);
    syncMusicPlayback();
  };

  const setVolume = (nextVolume: number) => {
    const clamped = clampVolume(nextVolume, DEFAULT_VOLUME);
    if (clamped === snapshot.volume) return;
    snapshot = { ...snapshot, volume: clamped };
    try {
      storage?.setItem(SOUND_VOLUME_KEY, String(clamped));
    } catch {
      // Ignore storage errors.
    }
    notify();
  };

  const setMuted = (nextMuted: boolean) => {
    const flag = Boolean(nextMuted);
    if (flag === snapshot.muted) return;
    snapshot = { ...snapshot, muted: flag };
    try {
      storage?.setItem(SOUND_MUTED_KEY, String(flag));
    } catch {
      // Ignore storage errors.
    }
    notify();
  };

  const toggleMuted = () => setMuted(!snapshot.muted);

  const setMusicVolume = (nextVolume: number) => {
    const clamped = clampVolume(nextVolume, DEFAULT_MUSIC_VOLUME);
    if (clamped === snapshot.musicVolume) return;
    snapshot = { ...snapshot, musicVolume: clamped };
    try {
      storage?.setItem(MUSIC_VOLUME_KEY, String(clamped));
    } catch {
      // Ignore storage errors.
    }
    updateMusicGain();
    syncMusicPlayback();
    notify();
  };

  const setMusicMuted = (nextMuted: boolean) => {
    const flag = Boolean(nextMuted);
    if (flag === snapshot.musicMuted) return;
    snapshot = { ...snapshot, musicMuted: flag };
    try {
      storage?.setItem(MUSIC_MUTED_KEY, String(flag));
    } catch {
      // Ignore storage errors.
    }
    syncMusicPlayback();
    notify();
  };

  const toggleMusicMuted = () => setMusicMuted(!snapshot.musicMuted);

  const setMusicStyle = (nextStyle: string) => {
    const trimmed = nextStyle.trim();
    if (!trimmed || trimmed === snapshot.musicStyle) return;
    snapshot = { ...snapshot, musicStyle: trimmed };
    try {
      storage?.setItem(MUSIC_STYLE_KEY, trimmed);
    } catch {
      // Ignore storage errors.
    }
    pauseAudioTrack(true);
    stopSynthLoop();
    syncMusicPlayback();
    notify();
  };

  const setMusicStyles = (styles: MusicStyle[]) => {
    const normalized: MusicStyle[] = styles.length > 0
      ? styles.map((s) => ({ name: s.name, tracks: [...s.tracks] }))
      : [{ name: DEFAULT_MUSIC_STYLE, tracks: [] }];

    const prevTracks = getActiveTracks();
    const hasCurrent = normalized.some((s) => s.name === snapshot.musicStyle);
    const nextStyle = hasCurrent ? snapshot.musicStyle : normalized[0].name;

    snapshot = {
      ...snapshot,
      musicStyles: normalized,
      musicStyle: nextStyle,
    };

    if (!hasCurrent) {
      try {
        storage?.setItem(MUSIC_STYLE_KEY, nextStyle);
      } catch {
        // Ignore storage errors.
      }
    }

    const nextTracks = getActiveTracks();
    if (!tracksEqual(prevTracks, nextTracks)) {
      pauseAudioTrack(true);
      stopSynthLoop();
    }
    syncMusicPlayback();
    notify();
  };

  const isMusicPlaying = (): boolean => musicPlaying;

  const getCurrentTrackUrl = (): string => currentTrackUrl;

  const getSnapshot = (): SoundSnapshot => snapshot;

  const subscribe = (listener: () => void): (() => void) => {
    listeners.add(listener);
    return () => listeners.delete(listener);
  };

  const playTones = (audioCtx: AudioContext, name: SoundName) => {
    const pattern = SOUND_PATTERNS[name];
    const now = audioCtx.currentTime;
    pattern.forEach((tone) => {
      const osc = audioCtx.createOscillator();
      const gain = audioCtx.createGain();
      const start = now + (tone.delay ?? 0);
      const peak = (tone.gain ?? 0.25) * snapshot.volume;
      osc.type = tone.type ?? 'sine';
      osc.frequency.setValueAtTime(tone.freq, start);
      gain.gain.setValueAtTime(0.0001, start);
      gain.gain.exponentialRampToValueAtTime(Math.max(0.0001, peak), start + 0.01);
      gain.gain.exponentialRampToValueAtTime(0.0001, start + tone.duration);
      osc.connect(gain);
      gain.connect(audioCtx.destination);
      osc.start(start);
      osc.stop(start + tone.duration + 0.02);
    });
  };

  const play = (name: SoundName) => {
    if (snapshot.muted || snapshot.volume <= 0) return;
    if (typeof document !== 'undefined' && document.hidden) return;
    const audioCtx = ensureContext();
    if (!audioCtx) return;
    if (audioCtx.state === 'suspended') {
      void audioCtx.resume().then(() => {
        if (!snapshot.muted && snapshot.volume > 0 && audioCtx.state === 'running') {
          playTones(audioCtx, name);
        }
      }).catch(() => {});
      return;
    }
    playTones(audioCtx, name);
  };

  return {
    getSnapshot,
    setVolume,
    setMuted,
    toggleMuted,
    setMusicVolume,
    setMusicMuted,
    toggleMusicMuted,
    setMusicStyle,
    setMusicStyles,
    setMusicActive,
    handleVisibilityChange,
    isMusicPlaying,
    getCurrentTrackUrl,
    subscribe,
    unlock,
    play,
  };
}

export const soundManager = createSoundManager();

let musicStylesPromise: Promise<MusicStyle[]> | null = null;

export const loadMusicStyles = (apiBase = ''): Promise<MusicStyle[]> => {
  if (musicStylesPromise) return musicStylesPromise;
  const base = apiBase.replace(/\/$/, '');
  musicStylesPromise = fetch(`${base}/api/music`)
    .then((res) => (res.ok ? res.json() : Promise.reject(new Error('Failed to load music styles'))))
    .then((data: { styles?: unknown }) => {
      const list: MusicStyle[] = Array.isArray(data.styles)
        ? data.styles.filter((item): item is MusicStyle => (
          typeof item === 'object'
          && item !== null
          && typeof (item as MusicStyle).name === 'string'
          && Array.isArray((item as MusicStyle).tracks)
        )).map((item) => ({
          name: item.name,
          tracks: item.tracks
            .filter((track): track is string => typeof track === 'string')
            .map((track) => (base && track.startsWith('/') ? `${base}${track}` : track)),
        }))
        : [];
      soundManager.setMusicStyles(list);
      return list;
    })
    .catch(() => {
      musicStylesPromise = null;
      return soundManager.getSnapshot().musicStyles;
    });
  return musicStylesPromise;
};

// Unlock Web Audio on the first user gesture and pause music when tab is hidden.
if (typeof window !== 'undefined') {
  const handleUnlock = () => {
    soundManager.unlock();
    window.removeEventListener('pointerdown', handleUnlock);
    window.removeEventListener('keydown', handleUnlock);
  };
  window.addEventListener('pointerdown', handleUnlock, { passive: true });
  window.addEventListener('keydown', handleUnlock, { passive: true });
}
if (typeof document !== 'undefined') {
  document.addEventListener('visibilitychange', () => {
    soundManager.handleVisibilityChange(document.hidden);
  });
}

export const playSound = (name: SoundName): void => soundManager.play(name);
