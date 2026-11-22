import { createContext } from 'react';
import type { FacilityId, Snapshot, Track } from '../contracts/types';

export type SelectionTarget =
  | { kind: 'train'; id: string }
  | { kind: 'platform'; track: Track }
  | { kind: 'facility'; id: FacilityId };

export interface SelectionHandlers {
  onSelect(t: SelectionTarget): void;
  onHover(t: SelectionTarget): void;
  /** Clears the hover only if `t` is still the hovered target (pointer-out may follow the next pointer-over). */
  onHoverEnd(t: SelectionTarget): void;
}

export const SelectionContext = createContext<SelectionHandlers>({
  onSelect: () => {},
  onHover: () => {},
  onHoverEnd: () => {},
});

export function targetKey(t: SelectionTarget): string {
  switch (t.kind) {
    case 'train':
      return `train:${t.id}`;
    case 'platform':
      return `platform:${t.track}`;
    case 'facility':
      return `facility:${t.id}`;
  }
}

export const MAX_POPUPS = 2;

export type SelectionAction =
  | { type: 'open'; target: SelectionTarget }
  | { type: 'close'; key: string }
  | { type: 'closeLast' }
  | { type: 'prune'; snapshot: Snapshot };

/** Open popups, oldest first: max 2, a third replaces the oldest, removed trains close (VIEW-05…08). */
export function selectionReducer(state: SelectionTarget[], action: SelectionAction): SelectionTarget[] {
  switch (action.type) {
    case 'open': {
      const key = targetKey(action.target);
      if (state.some((t) => targetKey(t) === key)) return state;
      return [...state, action.target].slice(-MAX_POPUPS);
    }
    case 'close': {
      const next = state.filter((t) => targetKey(t) !== action.key);
      return next.length === state.length ? state : next;
    }
    case 'closeLast':
      return state.length === 0 ? state : state.slice(0, -1);
    case 'prune': {
      const ids = new Set(action.snapshot.trains.map((t) => t.id));
      const next = state.filter((t) => t.kind !== 'train' || ids.has(t.id));
      return next.length === state.length ? state : next;
    }
  }
}

export interface SelectionState {
  open: SelectionTarget[];
  hovered: SelectionTarget | null;
}

export interface SelectionStore {
  getState(): SelectionState;
  subscribe(fn: () => void): () => void;
  dispatch(action: SelectionAction): void;
  hover(t: SelectionTarget): void;
  hoverEnd(t: SelectionTarget): void;
}

/** Tiny external store so hover/selection changes re-render only their subscribers, not the canvas tree. */
export function createSelectionStore(): SelectionStore {
  let state: SelectionState = { open: [], hovered: null };
  const listeners = new Set<() => void>();
  const set = (next: SelectionState): void => {
    state = next;
    for (const fn of [...listeners]) fn();
  };
  return {
    getState: () => state,
    subscribe(fn) {
      listeners.add(fn);
      return () => {
        listeners.delete(fn);
      };
    },
    dispatch(action) {
      const open = selectionReducer(state.open, action);
      if (open !== state.open) set({ ...state, open });
    },
    hover(t) {
      if (state.hovered && targetKey(state.hovered) === targetKey(t)) return;
      set({ ...state, hovered: t });
    },
    hoverEnd(t) {
      if (state.hovered && targetKey(state.hovered) === targetKey(t)) set({ ...state, hovered: null });
    },
  };
}
