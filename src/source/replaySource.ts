import type { StreamMessage } from '../contracts/types';
import type { Replay, StationStore } from '../state/store';
import type { DataSource } from './dataSource';
import { parseMessages } from './streamMessage';

export interface Recording {
  messages: StreamMessage[];
  /** Seconds after the first message, for each message. */
  at: number[];
  /** Seconds of one round. */
  length: number;
}

/** 07:22:30. At the peak hour 20 s after the doors of TS-16 opened: about 26 people on the platform and more every second. On Sunday a train stands there too, and the road is full. */
export const START_S = 27.5 * 60;
/** An arriving train this close to its stop (`STOP_POSITION_M` 150) stands 10 s later: after the flight it has 38 m left, on which it brakes (`drawnX`). */
const ROLL_IN_M = 225;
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
  /** Forward to where the next train rolls in, unless none does within five minutes. */
  toArrival(): void;
}

/**
 * Plays the recording in the browser at 1×, placed by the clock alone: every tab with the same `t0` shows the same second,
 * also one that slept. All of it up to there is applied first, so the chart and the key figures have their history.
 */
export function createReplaySource({ recording, store, replay }: { recording: Recording; store: StationStore; replay: Replay }): ReplaySource {
  const { messages, at, length } = recording;
  let { t0 } = replay;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let next = 0;
  let played = 0;
  const position = (): number => positionAt(t0, unixNow(), length);

  function step(): void {
    const to = position();
    // A new round; a clock set back by a moment is none.
    if (to < played - 1) next = 0;
    played = to;
    while (next < messages.length && at[next]! <= to) store.receive(messages[next++]!);
    timer = setTimeout(step, Math.ceil(((at[next] ?? length) - to) * 1000));
  }

  return {
    start() {
      store.restart(replay);
      step();
    },
    stop: () => clearTimeout(timer),
    retry() {},
    toArrival() {
      const i = messages.findIndex((m, k) => k >= next && m.trains?.some((t) => t.state === 'arriving' && t.position_m <= ROLL_IN_M));
      const ahead = i < 0 ? 0 : Math.floor(at[i]! - position());
      // Messages come once a second: one second ahead means it rolls in already.
      if (ahead <= 1 || ahead > MAX_JUMP_S) return;
      t0 -= ahead;
      store.setReplay({ ...replay, t0 });
      clearTimeout(timer);
      step();
    },
  };
}
