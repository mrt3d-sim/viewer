import { useSyncExternalStore } from 'react';

/** `sim`: light from simulated sunrise to sunset, dark otherwise (decision 109, off by default). */
export type ThemePref = 'light' | 'dark' | 'system' | 'sim';
export type ResolvedTheme = 'light' | 'dark';

const KEY = 'theme';
const DARK_QUERY = '(prefers-color-scheme: dark)';

export function readTheme(): ThemePref {
  try {
    const v = localStorage.getItem(KEY);
    if (v === 'light' || v === 'dark' || v === 'system' || v === 'sim') return v;
  } catch {
    // storage unavailable
  }
  return 'system';
}

/** Same rule as the inline script in index.html: an attribute only for light/dark, none for system (tokens.css follows the OS). */
export function applyTheme(pref: ThemePref): void {
  if (pref === 'system') delete document.documentElement.dataset['theme'];
  else document.documentElement.dataset['theme'] = pref === 'sim' ? (simDay ? 'light' : 'dark') : pref;
}

/** Simulated daylight; light until the first clock arrives. */
let simDay = true;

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

/** The simulation clock crossed sunrise or sunset (only `sim` follows it). */
export function setSimDay(day: boolean): void {
  if (day === simDay) return;
  simDay = day;
  if (pref !== 'sim') return;
  applyTheme(pref);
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
  if (pref === 'sim') return simDay ? 'light' : 'dark';
  return pref === 'dark' || (pref === 'system' && media()?.matches === true) ? 'dark' : 'light';
}

export function useTheme(): { pref: ThemePref; resolved: ResolvedTheme; setPref(p: ThemePref): void } {
  const current = useSyncExternalStore(subscribe, () => pref);
  const resolved = useSyncExternalStore(subscribe, resolve);
  return { pref: current, resolved, setPref: setTheme };
}
