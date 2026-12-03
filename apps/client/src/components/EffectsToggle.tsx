import { useSyncExternalStore } from 'react';
import { effectsOn, setEffectsOn, subscribeEffects } from '../effects/effects';
import { t } from '../i18n';

export const useEffectsOn = (): boolean => useSyncExternalStore(subscribeEffects, effectsOn);

// A small switch for the visual effects; the choice is kept in localStorage.
export default function EffectsToggle() {
  const on = useEffectsOn();
  return (
    <label className="fx-toggle" title={t('effects.title')}>
      <input type="checkbox" name="effects-toggle" checked={on} onChange={e => setEffectsOn(e.target.checked)} />
      <span className="fx-toggle__switch" aria-hidden="true" />
      {t('effects.toggle')}
    </label>
  );
}
