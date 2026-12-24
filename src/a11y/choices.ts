import { useSyncExternalStore } from 'react';

/** Accessibility choices (DESIGN "Accessibility choices", decision 635): public/head.js keeps them in the cookie of all apps and marks each on <html>. */
const NAMES = ['text', 'contrast', 'motion', 'links', 'focus', 'view', 'announce'] as const;
export type Choice = (typeof NAMES)[number];

/** Also when the system asks for it; an empty value takes the choice back. */
export function choose(name: Choice, value: string): void {
  window.sharePref(name, value);
}

export function resetChoices(): void {
  for (const name of NAMES) choose(name, '');
}

/** Told when a choice changes: in the panel, in another tab or app, or by the system. */
export function onChoice(names: readonly Choice[], fn: () => void): () => void {
  const seen = new MutationObserver(fn);
  seen.observe(document.documentElement, { attributeFilter: names.map((n) => `data-${n}`) });
  return () => seen.disconnect();
}

const subscribe = (fn: () => void): (() => void) => onChoice(NAMES, fn);

/** What holds now; undefined is off. */
export function useChoice(name: Choice): string | undefined {
  return useSyncExternalStore(subscribe, () => document.documentElement.dataset[name]);
}
