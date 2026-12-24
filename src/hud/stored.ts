import { useSyncExternalStore } from 'react';

/** A choice that is as it starts until somebody switches it, kept in this browser. */
export function storedSwitch(key: string, start: boolean) {
  let on = start;
  try {
    const kept = localStorage.getItem(key);
    on = start ? kept !== 'off' : kept === 'on';
  } catch {
    // storage unavailable
  }
  const listeners = new Set<() => void>();
  const subscribe = (fn: () => void) => {
    listeners.add(fn);
    return () => listeners.delete(fn);
  };
  const get = (): boolean => on;
  return {
    get,
    set(next: boolean): void {
      on = next;
      try {
        localStorage.setItem(key, next ? 'on' : 'off');
      } catch {
        // storage unavailable
      }
      for (const fn of [...listeners]) fn();
    },
    use: (): boolean => useSyncExternalStore(subscribe, get),
  };
}

/** The names of the buildings round the station: the best known ones, and the others (decision 650). Neither depends on the other. */
export const buildingNames = storedSwitch('building-names', true);
export const otherNames = storedSwitch('other-building-names', false);
