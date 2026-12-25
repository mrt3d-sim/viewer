import type { AppConfig } from '../config';
import type { StationStore } from '../state/store';
import type { DataSource } from './dataSource';
import { createReplaySource, parseRecording, startNow, type Recording, type ReplaySource } from './replaySource';
import { createWsSource } from './wsSource';

export interface SiteSource extends DataSource {
  seeLive(): void;
  seePeak(): void;
  toArrival(): void;
}

/** The choice of the recording stays in the address bar, for a reload and for sharing; real time needs no word. */
function writeReplay(value: number | null): void {
  const url = new URL(location.href);
  if (value === null) url.searchParams.delete('replay');
  else url.searchParams.set('replay', String(value));
  history.replaceState(history.state, '', url);
}

/**
 * The live site: the stream of the api or, where somebody chose it, the recording of the peak hour. The stream runs on until the
 * recording is there, so a recording that does not load changes nothing.
 */
export function createSiteSource({ store, url, replay, load, WebSocketImpl }: {
  store: StationStore;
  url: string;
  replay: AppConfig['replay'];
  load: () => Promise<string>;
  WebSocketImpl?: typeof WebSocket;
}): SiteSource {
  let recording: Recording | null = null;
  let live: DataSource | null = null;
  let player: ReplaySource | null = null;
  /** Counts the choices: a recording that arrives after a later one is not played. */
  let turn = 0;

  function halt(): void {
    turn += 1;
    live?.stop();
    player?.stop();
    live = player = null;
  }

  function goLive(): void {
    halt();
    store.restart(null);
    live = createWsSource({ url, store, ...(WebSocketImpl ? { WebSocketImpl } : {}) });
    live.start();
  }

  /** Whether it plays now. */
  async function play(t0?: number): Promise<boolean> {
    const mine = ++turn;
    try {
      recording ??= parseRecording(await load());
    } catch (err) {
      console.warn('the recording of the peak hour failed to load', err);
      return false;
    }
    if (mine !== turn) return false;
    halt();
    player = createReplaySource({ recording, store, t0: t0 ?? startNow() });
    player.start();
    return true;
  }

  return {
    start() {
      if (replay === null) {
        goLive();
        return;
      }
      const mine = turn + 1;
      void play(replay).then((plays) => {
        if (!plays && mine === turn) goLive();
      });
    },
    stop: halt,
    retry: () => live?.retry(),
    seeLive() {
      goLive();
      writeReplay(null);
    },
    seePeak() {
      void play().then((plays) => {
        if (plays) writeReplay(store.getState().replay!);
      });
    },
    toArrival() {
      player?.toArrival();
      const { replay: now } = store.getState();
      if (now !== null && new URLSearchParams(location.search).has('replay')) writeReplay(now);
    },
  };
}
