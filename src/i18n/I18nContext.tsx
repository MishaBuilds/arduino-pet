import { createContext, useState } from 'react';
import type { Lang, Theme } from './ui';
import { DEFAULT_LANG, DEFAULT_THEME, LANG_STORAGE_KEY, THEME_STORAGE_KEY } from './ui';

export type I18nContextValue = {
  lang: Lang;
  setLang: (lang: Lang) => void;
  theme: Theme;
  setTheme: (theme: Theme) => void;
};

export const I18nContext = createContext<I18nContextValue | null>(null);

// Module-level fallback state so useI18n works even without I18nProvider
// (e.g. when App is rendered directly in tests). Listeners allow components
// to react to changes from a provider mounted elsewhere.
export let fallbackLang: Lang = DEFAULT_LANG;
export let fallbackTheme: Theme = DEFAULT_THEME;
export const fallbackListeners = new Set<(v: { lang: Lang; theme: Theme }) => void>();

export function setFallbackLang(next: Lang) {  fallbackLang = next;
  try {
    localStorage.setItem(LANG_STORAGE_KEY, next);
  } catch {
    // Ignore quota / private-mode failures.
  }
  document.documentElement.lang = next;
  fallbackListeners.forEach((l) => l({ lang: next, theme: fallbackTheme }));
}

export function setFallbackTheme(next: Theme) {
  fallbackTheme = next;
  try {
    localStorage.setItem(THEME_STORAGE_KEY, next);
  } catch {
    // Ignore quota / private-mode failures.
  }
  document.documentElement.dataset.theme = next;
  document.documentElement.style.colorScheme = next;
  fallbackListeners.forEach((l) => l({ lang: fallbackLang, theme: next }));
}

// Restore fallback preferences from storage at module load.
try {
  const rawLang = localStorage.getItem(LANG_STORAGE_KEY);
  if (rawLang === 'en' || rawLang === 'ru') fallbackLang = rawLang;
  const rawTheme = localStorage.getItem(THEME_STORAGE_KEY);
  if (rawTheme === 'light' || rawTheme === 'dark') fallbackTheme = rawTheme;
} catch {
  // Storage is optional.
}
document.documentElement.lang = fallbackLang;
document.documentElement.dataset.theme = fallbackTheme;
document.documentElement.style.colorScheme = fallbackTheme;

export function I18nProvider({ children }: { children: React.ReactNode }) {
  const [lang, setLangState] = useState<Lang>(fallbackLang);
  const [theme, setThemeState] = useState<Theme>(fallbackTheme);

  const setLang = (next: Lang) => {
    setLangState(next);
    setFallbackLang(next);
  };

  const setTheme = (next: Theme) => {
    setThemeState(next);
    setFallbackTheme(next);
  };

  return (
    <I18nContext.Provider value={{ lang, setLang, theme, setTheme }}>
      {children}
    </I18nContext.Provider>
  );
}
