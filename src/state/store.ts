import type { History, Snapshot, StreamMessage } from '../contracts/types';
import { applyMessage, type ApplyResult, type StationState } from './reducer';

export type ConnectionStatus = 'connecting' | 'connected' | 'disconnected' | 'mock';

/** The recordings of the live site: the peak hour of a weekday, and a Sunday morning without cars. */
export type Show = 'peak' | 'sunday';

export interface Replay {
  show: Show;
  /** The unix time its first message would have played at: the same number shows the same second everywhere. */
  t0: number;
}

/** A state with the 110 minutes before it (platform/contracts/README.md "History"). */
export type Past = Snapshot & { history: History };

export interface StoreState {
  station: StationState | null;
  connection: ConnectionStatus;
  /** What came before this page, or before the recording; `awaited` until the answer for a new connection or a new day, absent when nobody can say. */
  past?: Past | 'awaited' | undefined;
  /** Set while the live site plays a recording. */
  replay: Replay | null;
  /** That somebody asked for a recording and it is still on its way, or did not come. */
  recording: 'loading' | 'missing' | null;
}

const hasPast = (msg: StreamMessage): msg is Past => msg.type === 'snapshot' && msg.history !== undefined;

export interface StationStore {
  getState(): StoreState;
  subscribe(fn: () => void): () => void;
  receive(msg: StreamMessage): ApplyResult;
  setPast(past: StoreState['past']): void;
  setConnection(c: ConnectionStatus): void;
  /** Changes to another world, the live stream (null) or a recording: nothing known of the old one stays. */
  restart(replay: Replay | null): void;
  setReplay(replay: Replay): void;
  setRecording(recording: StoreState['recording']): void;
  getVersion(): number;
  lastAppliedAt(): number;
}

export function createStationStore(): StationStore {
  let state: StoreState = { station: null, connection: 'connecting', replay: null, recording: null };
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
        set({ ...state, station: result.state, past: hasPast(msg) ? msg : result.anew && state.past ? 'awaited' : state.past });
      }
      return result;
    },
    setPast: (past) => set({ ...state, past }),
    getVersion: () => version,
    lastAppliedAt: () => appliedAt,
    setConnection(c) {
      if (c !== state.connection) set({ ...state, connection: c });
    },
    restart(replay) {
      version += 1;
      set({ station: null, connection: replay === null ? 'connecting' : 'mock', replay, recording: null });
    },
    setReplay: (replay) => set({ ...state, replay }),
    setRecording: (recording) => set({ ...state, recording }),
  };
}
