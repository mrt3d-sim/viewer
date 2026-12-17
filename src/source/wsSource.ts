import type { StationStore } from '../state/store';
import type { DataSource } from './dataSource';
import { parseStreamMessage } from './streamMessage';

const DEFAULT_BACKOFF = [500, 1000, 2000, 4000];

export function createWsSource(o: {
  url: string;
  store: StationStore;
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

  function connect(): void {
    const ws = new Impl(url);
    socket = ws;
    ws.onmessage = (ev) => {
      if (socket !== ws) return;
      const msg = parseStreamMessage(ev.data);
      if (!msg) return;
      const result = store.receive(msg);
      if (result.kind === 'gap') {
        ws.close();
      } else if (result.kind === 'applied' && msg.type === 'snapshot') {
        attempt = 0;
        store.setConnection('connected');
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
      const ws = socket;
      socket = null;
      ws?.close();
    },
  };
}
