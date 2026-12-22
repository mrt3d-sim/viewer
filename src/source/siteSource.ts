import type { AppConfig } from '../config';
import { isBusy } from '../state/simTime';
import type { StationStore } from '../state/store';
import type { DataSource } from './dataSource';
import { createReplaySource, parseRecording, startNow, type Recording, type ReplaySource } from './replaySource';
import { createWsSource } from './wsSource';

export interface SiteSource extends DataSource {
  /** The loading screen is gone. */
  opened(): void;
  seeLive(): void;
  seePeak(): void;
  toArrival(): void;
}

/** The choice stays in the address bar, for a reload and for sharing. */
function writeReplay(value: number | 'off'): void {
  const url = new URL(location.href);
  url.searchParams.set('replay', String(value));
  history.replaceState(history.state, '', url);
}

/**
 * The live site: the stream of the api or, in its place, the recording of the peak hour. Without `replay` the first snapshot
 * decides, once: real time and quiet means the recording, a demo somebody gives (`simulated`) never does. The stream runs on
 * until the recording is there, so a recording that does not load changes nothing.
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
  let open = false;
  /** Counts the choices: a recording that arrives after a later one is not played. */
  let turn = 0;
  let unwatch = (): void => {};

  function halt(): void {
    turn += 1;
    unwatch();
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

  /** Whether it plays now; `null`: from the start, once the loading screen is gone. */
  async function play(t0: number | null): Promise<boolean> {
    const mine = ++turn;
    try {
      recording ??= parseRecording(await load());
    } catch (err) {
      console.warn('the recording of the peak hour failed to load', err);
      return false;
    }
    if (mine !== turn) return false;
    halt();
    player = createReplaySource({ recording, store, t0: t0 ?? (open ? startNow() : null) });
    player.start();
    return true;
  }

  return {
    start() {
      if (typeof replay === 'number') {
        const mine = turn + 1;
        void play(replay).then((plays) => {
          if (!plays && mine === turn) goLive();
        });
        return;
      }
      goLive();
      if (replay === 'off') return;
      unwatch = store.subscribe(() => {
        const s = store.getState().station?.snapshot;
        if (!s) return;
        unwatch();
        if (s.clock.mode === 'realtime' && !isBusy(s)) void play(null);
      });
    },
    stop: halt,
    retry: () => live?.retry(),
    opened() {
      open = true;
      player?.release();
    },
    seeLive() {
      goLive();
      writeReplay('off');
    },
    seePeak() {
      void play(null).then((plays) => {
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
