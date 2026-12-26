import type { Past, StationStore } from '../state/store';
import type { DataSource } from './dataSource';
import { parseStreamMessage } from './streamMessage';

const DEFAULT_BACKOFF = [500, 1000, 2000, 4000];
/** So long a chart waits for the past. Then it shows what the page has seen itself, and a late answer still fills it. */
const PATIENCE_MS = 5000;

export function createWsSource(o: {
  url: string;
  store: StationStore;
  loadPast: (stop: AbortSignal) => Promise<Past | undefined>;
  WebSocketImpl?: typeof WebSocket;
  backoffMs?: number[];
}): DataSource {
  const { url, store } = o;
  const Impl = o.WebSocketImpl ?? WebSocket;
  const backoff = o.backoffMs && o.backoffMs.length > 0 ? o.backoffMs : DEFAULT_BACKOFF;
  let socket: WebSocket | null = null;
  let timer: ReturnType<typeof setTimeout> | null = null;
  let attempt = 0;
  let running = false;
  let asked: AbortController | null = null;
  let patience: ReturnType<typeof setTimeout> | undefined;

  /** An open question is out of date from here on, and the wait for the next answer begins. */
  function waitForPast(): AbortController {
    asked?.abort();
    clearTimeout(patience);
    patience = setTimeout(() => store.setPast(undefined), PATIENCE_MS);
    return (asked = new AbortController());
  }

  /** The stream says nothing of the past, so each snapshot of it asks: after a connection, a jump and a reset. */
  async function askForPast(): Promise<void> {
    const mine = waitForPast();
    store.setPast('awaited');
    const past = await o.loadPast(mine.signal);
    if (asked !== mine) return;
    clearTimeout(patience);
    // An answer that is ahead of the stream is the newer state; the deltas up to it are dropped when they come.
    if (past && past.seq > store.getState().station!.snapshot.seq) store.receive(past);
    else store.setPast(past);
  }

  function connect(): void {
    const ws = new Impl(url);
    socket = ws;
    ws.onmessage = (ev) => {
      if (socket !== ws) return;
      const msg = parseStreamMessage(ev.data);
      if (!msg) return;
      // First: what was known belongs to the run that this snapshot ends.
      if (msg.type === 'snapshot') void askForPast();
      const result = store.receive(msg);
      if (result.kind === 'gap') {
        ws.close();
      } else if (result.kind === 'applied' && msg.type === 'snapshot') {
        attempt = 0;
        store.setConnection('connected');
      } else if (result.kind === 'applied' && result.anew) {
        // Its snapshot comes next and asks again.
        waitForPast();
      }
    };
    const onEnd = (): void => {
      if (socket !== ws) return;
      socket = null;
      if (!running) return;
      store.setConnection('disconnected');
      const delay = backoff[Math.min(attempt, backoff.length - 1)] ?? 0;
      attempt += 1;
      timer = setTimeout(() => {
        timer = null;
        if (running) connect();
      }, delay);
    };
    ws.onclose = onEnd;
    ws.onerror = () => {
      if (socket === ws && ws.readyState !== 3) ws.close();
    };
  }

  return {
    start() {
      if (running) return;
      running = true;
      attempt = 0;
      store.setConnection('connecting');
      connect();
    },
    retry() {
      if (!running || timer === null) return;
      clearTimeout(timer);
      timer = null;
      store.setConnection('connecting');
      connect();
    },
    stop() {
      running = false;
      if (timer !== null) clearTimeout(timer);
      timer = null;
      asked?.abort();
      asked = null;
      clearTimeout(patience);
      const ws = socket;
      socket = null;
      ws?.close();
    },
  };
}
