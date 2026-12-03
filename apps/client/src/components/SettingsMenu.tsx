import { useEffect, useState, useSyncExternalStore } from 'react';
import { setEffectsOn } from '../effects/effects';
import { useEffectsOn } from './EffectsToggle';
import { soundManager } from '../sound/soundManager';
import { t } from '../i18n';
import Icon from './Icon';

type AudioController = Pick<
  typeof soundManager,
  'getSnapshot' | 'unlock' | 'setMuted' | 'setVolume' | 'setMusicMuted' | 'setMusicVolume'
>;

export const applySfxVolumeChange = (manager: AudioController, value: number): void => {
  manager.unlock();
  if (manager.getSnapshot().muted && value > 0) manager.setMuted(false);
  manager.setVolume(value);
};

export const applyMusicVolumeChange = (manager: AudioController, value: number): void => {
  manager.unlock();
  if (manager.getSnapshot().musicMuted && value > 0) manager.setMusicMuted(false);
  manager.setMusicVolume(value);
};

export default function SettingsMenu() {
  const [open, setOpen] = useState(false);
  const effectsEnabled = useEffectsOn();
  const {
    volume, muted, musicVolume, musicMuted,
  } = useSyncExternalStore(
    soundManager.subscribe,
    soundManager.getSnapshot,
  );

  useEffect(() => {
    if (!open) return undefined;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setOpen(false);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open]);

  const effectiveSfxVolume = muted ? 0 : volume;
  const effectiveMusicVolume = musicMuted ? 0 : musicVolume;

  return (
    <>
      <button
        type="button"
        className="sound-controls__btn"
        aria-label={t('settings.title')}
        aria-expanded={open}
        title={t('settings.title')}
        onClick={() => setOpen((prev) => !prev)}
      >
        <Icon name="settings" />
      </button>

      {open
        ? (
          <div className="modal__overlay" role="presentation" onClick={() => setOpen(false)}>
            <div
              className="modal__card settings-modal"
              role="dialog"
              aria-label={t('settings.title')}
              onClick={(e) => e.stopPropagation()}
            >
              <div className="settings-modal__head">
                <h2 className="modal__title">{t('settings.title')}</h2>
                <button
                  type="button"
                  className="icon-btn"
                  aria-label={t('close')}
                  onClick={() => setOpen(false)}
                >
                  <Icon name="close" />
                </button>
              </div>

              <div className="settings-list">
                <div className="settings-group">
                  <label className="settings-row" title={t('effects.title')}>
                    <span className="settings-row__label">{t('settings.effects')}</span>
                    <span className="fx-toggle">
                      <input
                        type="checkbox"
                        name="settings-effects"
                        checked={effectsEnabled}
                        onChange={(e) => setEffectsOn(e.target.checked)}
                      />
                      <span className="fx-toggle__switch" aria-hidden="true" />
                    </span>
                  </label>
                </div>

                <div className="settings-group">
                  <label className="settings-row">
                    <span className="settings-row__label">{t('settings.sfx')}</span>
                    <span className="fx-toggle">
                      <input
                        type="checkbox"
                        name="settings-sfx"
                        checked={!muted}
                        onChange={(e) => {
                          soundManager.unlock();
                          soundManager.setMuted(!e.target.checked);
                        }}
                      />
                      <span className="fx-toggle__switch" aria-hidden="true" />
                    </span>
                  </label>
                  <label className="settings-slider-row">
                    <span className="settings-slider-row__label">{t('settings.sfxVolume')}</span>
                    <input
                      className="settings-slider"
                      name="settings-sfx-volume"
                      type="range"
                      min={0}
                      max={1}
                      step={0.05}
                      value={effectiveSfxVolume}
                      aria-label={t('settings.sfxVolume')}
                      onChange={(e) => applySfxVolumeChange(soundManager, parseFloat(e.target.value))}
                    />
                    <span className="settings-slider-row__value">
                      {Math.round(effectiveSfxVolume * 100)}
                      %
                    </span>
                  </label>
                </div>

                <div className="settings-group">
                  <label className="settings-row">
                    <span className="settings-row__label">{t('settings.music')}</span>
                    <span className="fx-toggle">
                      <input
                        type="checkbox"
                        name="settings-music"
                        checked={!musicMuted}
                        onChange={(e) => {
                          soundManager.unlock();
                          soundManager.setMusicMuted(!e.target.checked);
                        }}
                      />
                      <span className="fx-toggle__switch" aria-hidden="true" />
                    </span>
                  </label>
                  <label className="settings-slider-row">
                    <span className="settings-slider-row__label">{t('settings.musicVolume')}</span>
                    <input
                      className="settings-slider"
                      name="settings-music-volume"
                      type="range"
                      min={0}
                      max={1}
                      step={0.05}
                      value={effectiveMusicVolume}
                      aria-label={t('settings.musicVolume')}
                      onChange={(e) => applyMusicVolumeChange(soundManager, parseFloat(e.target.value))}
                    />
                    <span className="settings-slider-row__value">
                      {Math.round(effectiveMusicVolume * 100)}
                      %
                    </span>
                  </label>
                </div>
              </div>
            </div>
          </div>
        )
        : null}
    </>
  );
}
