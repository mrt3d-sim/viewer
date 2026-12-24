import { useSyncExternalStore } from 'react';
import { onChoice } from './choices';

const media = (): MediaQueryList | null => (typeof window.matchMedia === 'function' ? window.matchMedia('(prefers-reduced-motion: reduce)') : null);

/** The system or the accessibility panel asks for less motion. */
export function lessMotion(): boolean {
  return document.documentElement.dataset['motion'] === 'less' || media()?.matches === true;
}

export function onLessMotion(fn: () => void): () => void {
  const off = onChoice(['motion'], fn);
  const mq = media();
  mq?.addEventListener('change', fn);
  return () => {
    off();
    mq?.removeEventListener('change', fn);
  };
}

export function useLessMotion(): boolean {
  return useSyncExternalStore(onLessMotion, lessMotion);
}
