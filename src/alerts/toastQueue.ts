import type { Alert } from '../contracts/types';
import { alertKey, type LoggedAlert } from '../state/reducer';

export interface ToastItem {
  key: string;
  alert: Alert;
  cleared: boolean;
  shownAt: number;
  clearedAt?: number;
}

/** `seen`: log key → cleared when last seen. An expired toast stays gone unless its alert is raised again. */
export interface ToastState {
  items: ToastItem[];
  seen: ReadonlyMap<string, boolean>;
}

export const EMPTY_TOASTS: ToastState = { items: [], seen: new Map() };

/** DESIGN "Alert toast": info auto-dismisses after 6 s; a cleared toast stays 4 s; max 3 visible. */
export const INFO_TTL_MS = 6000;
export const CLEARED_TTL_MS = 4000;
export const MAX_VISIBLE = 3;

function expiresAt(t: ToastItem): number | null {
  const ends: number[] = [];
  if (t.alert.severity === 'info') ends.push(t.shownAt + INFO_TTL_MS);
  if (t.clearedAt !== undefined) ends.push(t.clearedAt + CLEARED_TTL_MS);
  return ends.length > 0 ? Math.min(...ends) : null;
}

/** Toasts from the alert log (newest first). Returns `prev` itself when nothing changed. */
export function toastQueue(prev: ToastState, alertLog: readonly LoggedAlert[], now: number): ToastState {
  let changed = false;
  const byKey = new Map(alertLog.map((l) => [alertKey(l.alert), l]));

  const fresh: ToastItem[] = [];
  const seen = new Map<string, boolean>();
  for (const [key, l] of byKey) {
    const wasCleared = prev.seen.get(key);
    seen.set(key, l.cleared);
    if (wasCleared !== l.cleared) changed = true;
    // One already over when it is first seen (the history of a recording, a jump) is for the bell only.
    if (l.cleared || wasCleared === false) continue;
    fresh.push({ key, alert: l.alert, cleared: false, shownAt: now });
  }

  const replaced = new Set(fresh.map((t) => t.key));
  const kept: ToastItem[] = [];
  for (const item of [...fresh, ...prev.items.filter((t) => !replaced.has(t.key))]) {
    let next = item;
    const l = byKey.get(item.key);
    if (l && l.cleared && !item.cleared) {
      next = { ...item, alert: l.alert, cleared: true, clearedAt: now };
    }
    const end = expiresAt(next);
    if (end !== null && now >= end) {
      changed = true;
      continue;
    }
    kept.push(next);
  }

  if (seen.size !== prev.seen.size) changed = true;

  return changed ? { items: kept, seen } : prev;
}

export function visibleToasts(s: ToastState): ToastItem[] {
  return s.items.slice(0, MAX_VISIBLE);
}

export function nextExpiry(s: ToastState): number | null {
  let min: number | null = null;
  for (const t of s.items) {
    const end = expiresAt(t);
    if (end !== null && (min === null || end < min)) min = end;
  }
  return min;
}

/** The user closed a toast: it goes to the bell; `seen` keeps it from coming back until its alert is raised again. */
export function dismissToast(s: ToastState, key: string): ToastState {
  const items = s.items.filter((t) => t.key !== key);
  return items.length === s.items.length ? s : { ...s, items };
}
