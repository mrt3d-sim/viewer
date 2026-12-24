import { useSyncExternalStore } from 'react';

/** A choice that is on until somebody switches it off, kept in this browser. */
export function storedSwitch(key: string) {
  let on = true;
  try {
    on = localStorage.getItem(key) !== 'off';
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

/** The names of the buildings round the station. */
export const buildingNames = storedSwitch('building-names');
