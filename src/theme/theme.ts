import { useSyncExternalStore } from 'react';

export type ThemePref = 'light' | 'dark' | 'system';
export type ResolvedTheme = 'light' | 'dark';

const KEY = 'theme';
const DARK_QUERY = '(prefers-color-scheme: dark)';

export function readTheme(): ThemePref {
  try {
    const v = localStorage.getItem(KEY);
    if (v === 'light' || v === 'dark' || v === 'system') return v;
  } catch {
    // storage unavailable
  }
  return 'system';
}

/** Same rule as the inline script in index.html: an attribute only for light/dark, none for system (tokens.css follows the OS). */
export function applyTheme(pref: ThemePref): void {
  if (pref === 'system') delete document.documentElement.dataset['theme'];
  else document.documentElement.dataset['theme'] = pref;
}

function media(): MediaQueryList | null {
  return typeof window.matchMedia === 'function' ? window.matchMedia(DARK_QUERY) : null;
}

let pref: ThemePref = readTheme();
const listeners = new Set<() => void>();

export function setTheme(next: ThemePref): void {
  pref = next;
  try {
    localStorage.setItem(KEY, next);
  } catch {
    // storage unavailable
  }
  applyTheme(next);
  for (const fn of [...listeners]) fn();
}

function subscribe(fn: () => void): () => void {
  listeners.add(fn);
  const mq = media();
  mq?.addEventListener('change', fn);
  return () => {
    listeners.delete(fn);
    mq?.removeEventListener('change', fn);
  };
}

function resolve(): ResolvedTheme {
  return pref === 'dark' || (pref === 'system' && media()?.matches === true) ? 'dark' : 'light';
}

export function useTheme(): { pref: ThemePref; resolved: ResolvedTheme; setPref(p: ThemePref): void } {
  const current = useSyncExternalStore(subscribe, () => pref);
  const resolved = useSyncExternalStore(subscribe, resolve);
  return { pref: current, resolved, setPref: setTheme };
}
