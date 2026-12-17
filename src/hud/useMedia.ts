import { useSyncExternalStore } from 'react';

/** DESIGN Layout: the mobile tier (bottom sheet, compact strip). */
export const PHONE_QUERY = '(width < 600px)';

/** A media query's current match, followed on change; false where matchMedia is missing (tests). */
export function useMedia(query: string): boolean {
  return useSyncExternalStore(
    (notify) => {
      if (typeof window.matchMedia !== 'function') return () => undefined;
      const mq = window.matchMedia(query);
      mq.addEventListener('change', notify);
      return () => mq.removeEventListener('change', notify);
    },
    () => typeof window.matchMedia === 'function' && window.matchMedia(query).matches,
  );
}
