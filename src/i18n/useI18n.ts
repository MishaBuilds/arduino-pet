import { useContext, useEffect, useState } from 'react';
import type { Lang, Theme } from './ui';
import {
  I18nContext,
  type I18nContextValue,
  fallbackListeners,
  setFallbackLang,
  setFallbackTheme,
} from './I18nContext';

function getStoredLang(): Lang {
  try {
    const raw = localStorage.getItem('arduino-pet-lang-v1');
    if (raw === 'en' || raw === 'ru') return raw;
  } catch {
    // Storage is optional.
  }
  return 'en';
}

function getStoredTheme(): Theme {
  try {
    const raw = localStorage.getItem('arduino-pet-theme-v1');
    if (raw === 'light' || raw === 'dark') return raw;
  } catch {
    // Storage is optional.
  }
  return 'light';
}

export function useI18n(): I18nContextValue {
  const ctx = useContext(I18nContext);
  // Hooks must run unconditionally: always allocate state, ignore it when ctx exists.
  const [state, setState] = useState<{ lang: Lang; theme: Theme }>({
    lang: getStoredLang(),
    theme: getStoredTheme(),
  });

  // Always register the listener effect; when ctx exists it is a no-op.
  useEffect(() => {
    if (ctx) return;
    const handler = (v: { lang: Lang; theme: Theme }) => setState(v);
    fallbackListeners.add(handler);
    return () => {
      fallbackListeners.delete(handler);
    };
  }, [ctx]);

  if (ctx) return ctx;

  return {
    lang: state.lang,
    setLang: setFallbackLang,
    theme: state.theme,
    setTheme: setFallbackTheme,
  };
}
