import { REPLAY_PARAM, type AppConfig } from '../config';
import type { Past, Replay, Show, StationStore } from '../state/store';
import type { DataSource } from './dataSource';
import { createReplaySource, parseRecording, startNow, type Recording, type ReplaySource } from './replaySource';
import { createWsSource } from './wsSource';

export interface SiteSource extends DataSource {
  /** To one of the recordings, or to real time (null). */
  see(show: Show | null): void;
  toArrival(): void;
}

/** The choice of a recording stays in the address bar, for a reload and for sharing; real time needs no word. */
function writeReplay(replay: Replay | null): void {
  const url = new URL(location.href);
  for (const name of Object.values(REPLAY_PARAM)) url.searchParams.delete(name);
  if (replay) url.searchParams.set(REPLAY_PARAM[replay.show], String(replay.t0));
  history.replaceState(history.state, '', url);
}

/**
 * The live site: the stream of the api or, where somebody chose one, a recording. The stream runs on until the recording is
 * there; one that does not come changes nothing but `recording` in the store, which says so.
 */
export function createSiteSource({ store, url, replay, load, loadPast, WebSocketImpl }: {
  store: StationStore;
  url: string;
  replay: AppConfig['replay'];
  load: (show: Show) => Promise<string>;
  loadPast: (stop: AbortSignal) => Promise<Past | undefined>;
  WebSocketImpl?: typeof WebSocket;
}): SiteSource {
  /** One download for all who ask while it runs; a failed one is asked for again. */
  const recordings: Partial<Record<Show, Promise<Recording>>> = {};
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
    live = createWsSource({ url, store, loadPast, ...(WebSocketImpl ? { WebSocketImpl } : {}) });
    live.start();
  }

  /** Whether it plays now. */
  async function play(show: Show, t0?: number): Promise<boolean> {
    const mine = ++turn;
    store.setRecording('loading');
    const asked = (recordings[show] ??= load(show).then(parseRecording));
    const came = await asked.catch((err: unknown) => {
      if (recordings[show] === asked) delete recordings[show];
      if (mine === turn) console.warn(`the recording "${show}" failed to load`, err);
      return null;
    });
    if (mine !== turn) return false;
    if (!came) {
      if (!live && !player) goLive();
      store.setRecording('missing');
      return false;
    }
    halt();
    player = createReplaySource({ recording: came, store, replay: { show, t0: t0 ?? startNow() } });
    player.start();
    return true;
  }

  return {
    start() {
      if (replay === null) goLive();
      else void play(replay.show, replay.t0);
    },
    stop: halt,
    retry: () => live?.retry(),
    see(show) {
      if (show === null) {
        goLive();
        writeReplay(null);
        return;
      }
      void play(show).then((plays) => {
        if (plays) writeReplay(store.getState().replay);
      });
    },
    toArrival() {
      player?.toArrival();
      const { replay: now } = store.getState();
      if (now && new URLSearchParams(location.search).has(REPLAY_PARAM[now.show])) writeReplay(now);
    },
  };
}
