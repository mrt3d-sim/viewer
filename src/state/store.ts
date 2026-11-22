import type { StreamMessage } from '../contracts/types';
import { applyMessage, type ApplyResult, type StationState } from './reducer';

export type ConnectionStatus = 'connecting' | 'connected' | 'disconnected' | 'mock';

export interface StoreState {
  station: StationState | null;
  connection: ConnectionStatus;
}

export interface StationStore {
  getState(): StoreState;
  subscribe(fn: () => void): () => void;
  receive(msg: StreamMessage): ApplyResult;
  setConnection(c: ConnectionStatus): void;
  getVersion(): number;
  lastAppliedAt(): number;
}

export function createStationStore(): StationStore {
  let state: StoreState = { station: null, connection: 'connecting' };
  let version = 0;
  let appliedAt = 0;
  const listeners = new Set<() => void>();

  const set = (next: StoreState): void => {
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
    receive(msg) {
      const result = applyMessage(state.station, msg);
      if (result.kind === 'applied') {
        version += 1;
        appliedAt = performance.now();
        set({ ...state, station: result.state });
      }
      return result;
    },
    getVersion: () => version,
    lastAppliedAt: () => appliedAt,
    setConnection(c) {
      if (c !== state.connection) set({ ...state, connection: c });
    },
  };
}
