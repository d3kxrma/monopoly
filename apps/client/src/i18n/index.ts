import { useSyncExternalStore } from 'react';
import type { LocalizedText } from '@monopoly/shared';
import { getActivePack } from '../packStore';

export interface CurrencyConfig {
  symbol: string;
  position: 'before' | 'after';
  space?: boolean;
}

export interface LocaleData {
  code: string;
  name: string;
  numberLocale: string;
  currency: CurrencyConfig;
  messages: Record<string, string>;
}

const modules = import.meta.glob<LocaleData>('../../../../locales/*.json', {
  eager: true,
  import: 'default',
});

const locales: Record<string, LocaleData> = {};
Object.values(modules).forEach((locale) => {
  if (locale?.code) locales[locale.code] = locale;
});

const FALLBACK_CODE = 'uk';
const STORAGE_KEY = 'locale';

const defaultCode = (() => {
  const configured = typeof __DEFAULT_LOCALE__ !== 'undefined' ? __DEFAULT_LOCALE__ : '';
  if (configured && locales[configured]) return configured;
  if (locales[FALLBACK_CODE]) return FALLBACK_CODE;
  return Object.keys(locales)[0] ?? FALLBACK_CODE;
})();

const resolveInitialLocale = (): string => {
  try {
    const saved = localStorage.getItem(STORAGE_KEY);
    if (saved && locales[saved]) return saved;
  } catch {
    // Ignore storage access errors.
  }
  return defaultCode;
};

let currentCode = resolveInitialLocale();
const listeners = new Set<() => void>();

export const availableLocales: LocaleData[] = Object.values(locales).sort((a, b) => {
  if (a.code === defaultCode) return -1;
  if (b.code === defaultCode) return 1;
  return a.code.localeCompare(b.code);
});

export const getLocale = (): string => currentCode;

export const getLocaleData = (): LocaleData => locales[currentCode] ?? locales[defaultCode];

const syncDocument = () => {
  if (typeof document === 'undefined') return;
  const active = getLocaleData();
  document.documentElement.lang = active.code;
  const title = active.messages['page.title'];
  if (title) document.title = title;
};

export const setLocale = (code: string): void => {
  if (!locales[code] || code === currentCode) return;
  currentCode = code;
  try {
    localStorage.setItem(STORAGE_KEY, code);
  } catch {
    // Ignore storage access errors.
  }
  syncDocument();
  listeners.forEach(listener => listener());
};

export const subscribeLocale = (listener: () => void): (() => void) => {
  listeners.add(listener);
  return () => listeners.delete(listener);
};

export const useLocale = (): string => useSyncExternalStore(subscribeLocale, getLocale);

export const getCurrencySymbol = (): string => getLocaleData().currency.symbol;

// Format an in-game amount using the active locale's currency and number rules.
export const formatMoney = (amount: number): string => {
  const { numberLocale, currency } = getLocaleData();
  const sign = amount < 0 ? '-' : '';
  const formatted = Math.abs(amount).toLocaleString(numberLocale);
  const sep = currency.space ? '\u00A0' : '';
  return currency.position === 'before'
    ? `${sign}${currency.symbol}${sep}${formatted}`
    : `${sign}${formatted}${sep}${currency.symbol}`;
};

export const formatTime = (timestamp: number): string => (
  new Date(timestamp).toLocaleTimeString(getLocaleData().numberLocale)
);

const pluralRulesCache = new Map<string, Intl.PluralRules>();
const getPluralRules = (locale: string): Intl.PluralRules => {
  let rules = pluralRulesCache.get(locale);
  if (!rules) {
    rules = new Intl.PluralRules(locale);
    pluralRulesCache.set(locale, rules);
  }
  return rules;
};

// Fill {placeholders}, {money:N} and {currency} inside any template string.
export const interpolate = (
  template: string,
  params: Record<string, string | number> = {},
): string => {
  const active = getLocaleData();
  return template.replace(/\{(\w+)(?::(-?\d+(?:\.\d+)?))?\}/g, (_match, name: string, arg?: string) => {
    if (name === 'money' && arg !== undefined) return formatMoney(Number(arg));
    if (name === 'currency' && params.currency === undefined) return active.currency.symbol;
    return String(params[name] ?? '');
  });
};

// Look up a general UI text key and fill in its placeholders. Unknown keys are shown as is.
export const t = (key: string, params: Record<string, string | number> = {}): string => {
  const active = getLocaleData();
  const fallback = locales[FALLBACK_CODE];
  const template = active.messages[key] ?? fallback?.messages[key] ?? key;
  return interpolate(template, params);
};

// Resolve localized text from pack JSON files (either a plain string or a per-locale object).
export const resolveLocalizedText = (value: LocalizedText | undefined): string => {
  if (!value) return '';
  if (typeof value === 'string') return interpolate(value);
  const picked = value[currentCode] ?? value[FALLBACK_CODE] ?? Object.values(value)[0] ?? '';
  return interpolate(picked);
};

// Display name of a board tile: custom name from active pack's tiles.json, or generic
// localized fallback for standard tiles (Start, Jail, Chance, Chest, Taxes, etc.).
export const tileName = (id: number): string => {
  const tile = getActivePack().tiles[id];
  if (!tile) return '';
  if (tile.name) return resolveLocalizedText(tile.name);
  if (tile.nameKey) return t(tile.nameKey);
  return t(`tile.${tile.tileType}`);
};

// Display text of a drawn Chance / Community Chest card from the active pack.
export const cardText = (cardRef: string): string => {
  const { chanceCards, chestCards } = getActivePack();
  const card = [...chanceCards, ...chestCards].find(c => c.id === cardRef || c.message === cardRef);
  if (card?.text) return resolveLocalizedText(card.text);
  return interpolate(cardRef);
};

// Formats a count with the locale's plural form (e.g. "1 house", "2 houses", or 3-form Slavic plurals).
export const plural = (count: number, key: string): string => {
  const forms = t(key).split('|');
  const category = getPluralRules(getLocaleData().numberLocale).select(Math.abs(count));
  let word = forms[forms.length - 1] ?? '';
  if (forms.length === 2) {
    word = category === 'one' ? forms[0] : forms[1];
  } else if (forms.length >= 3) {
    if (category === 'one') word = forms[0];
    else if (category === 'few') word = forms[1];
    else word = forms[2];
  }
  return `${count} ${word}`;
};

syncDocument();
