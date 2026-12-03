import { useSyncExternalStore } from 'react';
import { soundManager } from '../sound/soundManager';
import { t } from '../i18n';

export default function SoundControls() {
  const { volume, muted } = useSyncExternalStore(
    soundManager.subscribe,
    soundManager.getSnapshot,
  );

  const effectiveVolume = muted ? 0 : volume;
  const label = muted ? t('sound.unmute') : t('sound.mute');

  return (
    <div className="sound-controls">
      <button
        type="button"
        className="sound-controls__btn"
        aria-label={label}
        aria-pressed={muted}
        title={label}
        onClick={() => {
          soundManager.unlock();
          soundManager.toggleMuted();
        }}
      >
        <svg className="icon" viewBox="0 0 24 24" aria-hidden="true">
          <path d="M11 5 6 9H2v6h4l5 4V5Z" fill="none" stroke="currentColor" strokeWidth="2" strokeLinejoin="round" />
          {muted || volume === 0
            ? <path d="m22 9-6 6M16 9l6 6" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
            : <path d="M15.5 8.5a5 5 0 0 1 0 7M19 5a10 10 0 0 1 0 14" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />}
        </svg>
      </button>
      <input
        className="sound-controls__slider"
        name="sound-volume"
        type="range"
        min={0}
        max={1}
        step={0.05}
        value={effectiveVolume}
        aria-label={t('sound.volume')}
        title={t('sound.volume')}
        onChange={(e) => {
          const val = parseFloat(e.target.value);
          soundManager.unlock();
          if (muted && val > 0) soundManager.setMuted(false);
          soundManager.setVolume(val);
        }}
      />
    </div>
  );
}
