import { createContext, useContext, useSyncExternalStore, type ReactNode } from 'react';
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

/** The store instance, for per-frame readers (useFrame + getVersion) that must not re-render. */
export function useStationStore(): StationStore {
  const store = useContext(StoreContext);
  if (!store) throw new Error('useStationStore requires StoreProvider');
  return store;
}
