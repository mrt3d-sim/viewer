import type { StreamMessage } from '../contracts/types';
import type { StationStore } from '../state/store';
import type { DataSource } from './dataSource';
import { parseMessages } from './streamMessage';

export interface Recording {
  messages: StreamMessage[];
  /** Seconds after the first message, for each message. */
  at: number[];
  /** Seconds of one round. */
  length: number;
}

/** 07:22:30, 20 s after the doors of TS-16 opened: about 26 people on the platform and more every second. */
export const START_S = 27.5 * 60;
/** An arriving train this close to its stop (`STOP_POSITION_M` 150) stands 5 s later: the flight, then it rolls in. */
const ROLL_IN_M = 190;
/** The longest jump to an arrival. */
const MAX_JUMP_S = 5 * 60;

export function parseRecording(text: string): Recording {
  const messages = parseMessages(text);
  const first = messages[0];
  if (!first) throw new Error('the recording has no valid messages');
  const at = messages.map((m) => (Date.parse(m.emitted_at) - Date.parse(first.emitted_at)) / 1000);
  return { messages, at, length: at.at(-1)! + 1 };
}

/** Seconds into the recording at `now`, when its first message played at `t0` (both unix seconds). It goes round and round. */
export function positionAt(t0: number, now: number, length: number): number {
  return (((now - t0) % length) + length) % length;
}

const unixNow = (): number => Date.now() / 1000;
export const startNow = (): number => Math.floor(unixNow()) - START_S;

export interface ReplaySource extends DataSource {
  /** Runs a recording that waits at its start. */
  release(): void;
  /** Forward to where the next train rolls in, unless none does within five minutes. */
  toArrival(): void;
}

/**
 * Plays the recording in the browser at 1×, placed by the clock alone: every tab with the same `t0` shows the same second,
 * also one that slept. All of it up to there is applied first, so the chart and the key figures have their history.
 * Without `t0` it stands at START_S until `release`.
 */
export function createReplaySource({ recording, store, t0: from }: { recording: Recording; store: StationStore; t0: number | null }): ReplaySource {
  const { messages, at, length } = recording;
  let t0 = from;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let next = 0;
  let played = 0;
  const position = (): number => (t0 === null ? START_S : positionAt(t0, unixNow(), length));

  function step(): void {
    const to = position();
    // A new round; a clock set back by a moment is none.
    if (to < played - 1) next = 0;
    played = to;
    while (next < messages.length && at[next]! <= to) store.receive(messages[next++]!);
    if (t0 !== null) timer = setTimeout(step, Math.ceil(((at[next] ?? length) - to) * 1000));
  }

  function moveTo(start: number): void {
    t0 = start;
    store.setReplay(start);
    clearTimeout(timer);
    step();
  }

  return {
    start() {
      store.restart(t0 ?? startNow());
      step();
    },
    stop: () => clearTimeout(timer),
    retry() {},
    release() {
      if (t0 === null) moveTo(startNow());
    },
    toArrival() {
      if (t0 === null) return;
      const i = messages.findIndex((m, k) => k >= next && m.trains?.some((t) => t.state === 'arriving' && t.position_m <= ROLL_IN_M));
      const ahead = i < 0 ? 0 : Math.floor(at[i]! - position());
      // Messages come once a second: one second ahead means it rolls in already.
      if (ahead > 1 && ahead <= MAX_JUMP_S) moveTo(t0 - ahead);
    },
  };
}
