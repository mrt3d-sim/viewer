import { createContext, useContext, useMemo, useSyncExternalStore, type ReactNode } from 'react';
import type { StationStore, StoreState } from './store';

const StoreContext = createContext<StationStore | null>(null);

export function StoreProvider({ store, children }: { store: StationStore; children: ReactNode }) {
  return <StoreContext.Provider value={store}>{children}</StoreContext.Provider>;
}

export function useStation<T>(select: (s: StoreState) => T): T {
  const store = useContext(StoreContext);
  if (!store) throw new Error('useStation requires StoreProvider');
  return useSyncExternalStore(store.subscribe, () => select(store.getState()));
}

/**
 * useStation, notified at most once per `ms`: for wide DOM (the station panel) that need not follow every delta at
 * high replay rates. A render for any other reason still reads the current state.
 */
export function useStationThrottled<T>(select: (s: StoreState) => T, ms: number): T {
  const store = useContext(StoreContext);
  if (!store) throw new Error('useStationThrottled requires StoreProvider');
  const subscribe = useMemo(
    () => (notify: () => void) => {
      let timer: ReturnType<typeof setTimeout> | null = null;
      const unsubscribe = store.subscribe(() => {
        timer ??= setTimeout(() => {
          timer = null;
          notify();
        }, ms);
      });
      return () => {
        unsubscribe();
        if (timer !== null) clearTimeout(timer);
      };
    },
    [store, ms],
  );
  return useSyncExternalStore(subscribe, () => select(store.getState()));
}

/** The store instance, for per-frame readers (useFrame + getVersion) that must not re-render. */
export function useStationStore(): StationStore {
  const store = useContext(StoreContext);
  if (!store) throw new Error('useStationStore requires StoreProvider');
  return store;
}
