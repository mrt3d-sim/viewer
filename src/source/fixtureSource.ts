import type { StreamMessage } from '../contracts/types';
import type { StationStore } from '../state/store';
import type { DataSource } from './dataSource';
import { parseStreamMessage } from './streamMessage';

/** Playback that falls further behind than this (hidden tab, sleep) resumes from where it is. */
const MAX_LAG_MS = 2000;
/** Messages applied by one timer at most, so that a very high rate cannot freeze the page. */
const MAX_BATCH = 200;

function gapMs(prev: StreamMessage, next: StreamMessage, rate: number): number {
  const ms = (Date.parse(next.emitted_at) - Date.parse(prev.emitted_at)) / rate;
  return Number.isFinite(ms) && ms > 0 ? ms : 0;
}

export function createFixtureSource(o: {
  load: () => Promise<string>;
  store: StationStore;
  rate: number;
}): DataSource {
  const { store, rate } = o;
  let timer: ReturnType<typeof setTimeout> | null = null;
  let running = false;

  function play(messages: StreamMessage[]): void {
    let i = 0;
    // A schedule, not a chain of delays: timers that fire late on a busy page would slow the replay down.
    let due = performance.now();
    const step = (): void => {
      timer = null;
      if (!running) return;
      const now = performance.now();
      if (now - due > MAX_LAG_MS) due = now;
      let applied = 0;
      do {
        const msg = messages[i];
        if (!msg) return;
        store.receive(msg);
        const next = messages[i + 1];
        due += next ? gapMs(msg, next, rate) : 1000 / rate;
        i = next ? i + 1 : 0;
        applied += 1;
      } while (due < now && applied < MAX_BATCH);
      timer = setTimeout(step, Math.max(0, due - performance.now()));
    };
    step();
  }

  return {
    start() {
      if (running) return;
      running = true;
      store.setConnection('mock');
      o.load().then(
        (text) => {
          if (!running) return;
          const messages = text
            .split('\n')
            .filter((line) => line.trim() !== '')
            .map(parseStreamMessage)
            .filter((m): m is StreamMessage => m !== null);
          if (messages.length === 0) {
            console.warn('mock fixture has no valid messages');
            return;
          }
          play(messages);
        },
        (err: unknown) => {
          console.warn('mock fixture failed to load', err);
        },
      );
    },
    retry() {},
    stop() {
      running = false;
      if (timer !== null) clearTimeout(timer);
      timer = null;
    },
  };
}
