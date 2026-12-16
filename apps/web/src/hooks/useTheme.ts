import { useCallback, useEffect, useState } from 'react';

export type StudioTheme = 'light' | 'dark';

const THEME_STORAGE_KEY = 'openscript_theme';

export function readStoredTheme(): StudioTheme {
  if (typeof window === 'undefined') return 'light';
  try {
    return window.localStorage.getItem(THEME_STORAGE_KEY) === 'dark' ? 'dark' : 'light';
  } catch {
    return 'light';
  }
}

export function applyStudioTheme(theme: StudioTheme) {
  if (typeof document === 'undefined') return;
  const isDark = theme === 'dark';
  document.documentElement.classList.toggle('dark', isDark);
  const meta = document.querySelector('meta[name="theme-color"]');
  if (meta) {
    meta.setAttribute('content', isDark ? '#131410' : '#FCF9F3');
  }
}

/**
 * Shared studio theme state synced across document root, localStorage, and open views.
 */
export function useTheme() {
  const [theme, setThemeState] = useState<StudioTheme>(() => readStoredTheme());

  useEffect(() => {
    applyStudioTheme(theme);
  }, [theme]);

  useEffect(() => {
    const onThemeSync = (e: Event) => {
      const next = (e as CustomEvent<StudioTheme>).detail;
      if (next === 'light' || next === 'dark') {
        setThemeState(next);
      }
    };
    window.addEventListener('openscript-theme-change', onThemeSync);
    return () => window.removeEventListener('openscript-theme-change', onThemeSync);
  }, []);

  const setTheme = useCallback((next: StudioTheme) => {
    setThemeState(next);
    applyStudioTheme(next);
    try {
      window.localStorage.setItem(THEME_STORAGE_KEY, next);
    } catch {
      // Ignore storage failures in private/restricted environments.
    }
    window.dispatchEvent(new CustomEvent<StudioTheme>('openscript-theme-change', { detail: next }));
  }, []);

  const toggleTheme = useCallback(() => {
    setTheme(theme === 'dark' ? 'light' : 'dark');
  }, [theme, setTheme]);

  return {
    theme,
    isDark: theme === 'dark',
    setTheme,
    toggleTheme,
  };
}
