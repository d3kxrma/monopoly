import {
  availableLocales, setLocale, t, useLocale,
} from '../i18n';
import './style/LocaleSwitcher.css';

// Compact language switcher; hides itself when only one locale exists.
export default function LocaleSwitcher() {
  const current = useLocale();
  if (availableLocales.length < 2) return null;

  return (
    <div className="locale-switcher" role="group" aria-label={t('locale.label')}>
      {availableLocales.map(locale => (
        <button
          key={locale.code}
          type="button"
          className={`locale-switcher__btn${locale.code === current ? ' locale-switcher__btn--active' : ''}`}
          aria-pressed={locale.code === current}
          title={locale.name}
          onClick={() => setLocale(locale.code)}
        >
          {locale.code.toUpperCase()}
        </button>
      ))}
    </div>
  );
}
