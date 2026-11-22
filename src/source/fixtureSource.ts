import type { StreamMessage } from '../contracts/types';
import type { StationStore } from '../state/store';
import type { DataSource } from './dataSource';
import { parseStreamMessage } from './streamMessage';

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
    const step = (): void => {
      timer = null;
      if (!running) return;
      const msg = messages[i];
      if (!msg) return;
      store.receive(msg);
      const next = messages[i + 1];
      const delay = next ? gapMs(msg, next, rate) : 1000 / rate;
      i = next ? i + 1 : 0;
      timer = setTimeout(step, delay);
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
    stop() {
      running = false;
      if (timer !== null) clearTimeout(timer);
      timer = null;
    },
  };
}
