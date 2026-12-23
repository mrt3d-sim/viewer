import { useSyncExternalStore } from 'react';
import { flushSync } from 'react-dom';
import type { Choice } from '../a11y/choices';
import { lessMotion } from '../a11y/motion';

/** `sim`: light from simulated sunrise to sunset, dark otherwise (decision 109, off by default). */
export type ThemePref = 'light' | 'dark' | 'system' | 'sim';
export type ResolvedTheme = 'light' | 'dark';

declare global {
  interface Window {
    /** public/head.js: keeps a choice in the cookie that every app reads (decision 580); an empty value removes it. */
    sharePref(name: 'theme' | 'lang' | Choice, value: string): void;
  }
}

const KEY = 'theme';
const DARK_QUERY = '(prefers-color-scheme: dark)';

export function readTheme(): ThemePref {
  try {
    const v = localStorage.getItem(KEY);
    if (v === 'light' || v === 'dark' || v === 'system' || v === 'sim') return v;
  } catch {
    // Nothing is kept here: public/head.js has put on the page what the address or the cookie says.
    const { theme } = document.documentElement.dataset;
    if (theme === 'light' || theme === 'dark') return theme;
  }
  return 'system';
}

/** Same rule as public/head.js: an attribute only for light/dark, none for system (tokens.css follows the OS). */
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
// While this file was on its way, a tab that came to the front may have taken over a newer choice (public/head.js).
if (pref !== 'sim') applyTheme(pref);
const listeners = new Set<() => void>();

export function setTheme(next: ThemePref): void {
  try {
    window.sharePref(KEY, next);
    localStorage.setItem(KEY, next);
  } catch {
    // storage unavailable
  }
  pref = next;
  crossFade(swap);
}

function swap(): void {
  applyTheme(pref);
  for (const fn of [...listeners]) fn();
}

/**
 * public/head.js: something else may have been chosen in another tab (decision 588). At once: a cross-fade would swallow the
 * click that brought this window to the front. `sim` stays until the page loads again: a link to another app puts the light or
 * dark of the moment into the cookie, and nobody chose that.
 */
window.addEventListener('prefs', () => {
  const next = readTheme();
  if (next === pref || pref === 'sim') return;
  pref = next;
  swap();
});

/**
 * Decision 144: a theme change cross-fades the page (200 ms, app.css); at once under reduced motion or without View
 * Transitions. The 3D colours lerp alongside (scene/themeFade). The first paint never comes through here.
 */
function crossFade(swap: () => void): void {
  if (lessMotion() || typeof document.startViewTransition !== 'function') swap();
  else document.startViewTransition(() => flushSync(swap));
}

/** The simulation clock crossed sunrise or sunset (only `sim` follows it). */
export function setSimDay(day: boolean): void {
  if (day === simDay) return;
  simDay = day;
  if (pref !== 'sim') return;
  crossFade(swap);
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

/** Decision 144: the other apps know light, dark and system; "follow simulated day/night" sends what shows now. */
export function useLinkTheme(): 'light' | 'dark' | 'system' {
  const { pref, resolved } = useTheme();
  return pref === 'sim' ? resolved : pref;
}

export function useTheme(): { pref: ThemePref; resolved: ResolvedTheme; setPref(p: ThemePref): void } {
  const current = useSyncExternalStore(subscribe, () => pref);
  const resolved = useSyncExternalStore(subscribe, resolve);
  return { pref: current, resolved, setPref: setTheme };
}
