import type { StreamMessage } from '../contracts/types';
import { applyMessage, type ApplyResult, type StationState } from './reducer';

export type ConnectionStatus = 'connecting' | 'connected' | 'disconnected' | 'mock';

/** The recordings of the live site: the peak hour of a weekday, and a Sunday morning without cars. */
export type Show = 'peak' | 'sunday';

export interface Replay {
  show: Show;
  /** The unix time its first message would have played at: the same number shows the same second everywhere. */
  t0: number;
}

export interface StoreState {
  station: StationState | null;
  connection: ConnectionStatus;
  /** Set while the live site plays a recording. */
  replay: Replay | null;
}

export interface StationStore {
  getState(): StoreState;
  subscribe(fn: () => void): () => void;
  receive(msg: StreamMessage): ApplyResult;
  setConnection(c: ConnectionStatus): void;
  /** Changes to another world, the live stream (null) or a recording: nothing known of the old one stays. */
  restart(replay: Replay | null): void;
  setReplay(replay: Replay): void;
  getVersion(): number;
  lastAppliedAt(): number;
}

export function createStationStore(): StationStore {
  let state: StoreState = { station: null, connection: 'connecting', replay: null };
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
    restart(replay) {
      version += 1;
      set({ station: null, connection: replay === null ? 'connecting' : 'mock', replay });
    },
    setReplay: (replay) => set({ ...state, replay }),
  };
}
