import { createContext, useContext, useEffect, useMemo, useSyncExternalStore, type ReactNode } from 'react';
import { useStationStore } from '../state/StoreProvider';
import { SelectionContext, type SelectionHandlers, type SelectionState, type SelectionStore } from './selection';

function isEditable(t: EventTarget | null): boolean {
  if (!(t instanceof HTMLElement)) return false;
  return t.isContentEditable || t instanceof HTMLInputElement || t instanceof HTMLTextAreaElement || t instanceof HTMLSelectElement;
}

const SelectionStoreContext = createContext<SelectionStore | null>(null);

/** Real selection handlers for Pickable; prunes removed trains on every store change; Esc closes the newest. */
export function SelectionProvider({ store, children }: { store: SelectionStore; children: ReactNode }) {
  const station = useStationStore();

  useEffect(() => {
    const prune = () => {
      const snapshot = station.getState().station?.snapshot;
      if (snapshot) store.dispatch({ type: 'prune', snapshot });
    };
    prune();
    return station.subscribe(prune);
  }, [station, store]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || e.defaultPrevented || isEditable(e.target)) return;
      if (store.getState().open.length > 0) store.dispatch({ type: 'closeLast' });
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [store]);

  useEffect(
    () =>
      store.subscribe(() => {
        document.body.style.cursor = store.getState().hovered ? 'pointer' : '';
      }),
    [store],
  );

  const handlers = useMemo<SelectionHandlers>(
    () => ({
      onSelect: (target) => store.dispatch({ type: 'open', target }),
      onHover: (t) => store.hover(t),
      onHoverEnd: (t) => store.hoverEnd(t),
    }),
    [store],
  );

  return (
    <SelectionStoreContext.Provider value={store}>
      <SelectionContext.Provider value={handlers}>{children}</SelectionContext.Provider>
    </SelectionStoreContext.Provider>
  );
}

export function useSelectionStore(): SelectionStore {
  const store = useContext(SelectionStoreContext);
  if (!store) throw new Error('useSelectionStore requires SelectionProvider');
  return store;
}

/** Selectors must return primitives or stable references (useSyncExternalStore). */
export function useSelection<T>(select: (s: SelectionState) => T): T {
  const store = useSelectionStore();
  return useSyncExternalStore(store.subscribe, () => select(store.getState()));
}
