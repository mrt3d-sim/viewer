import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Train } from '../contracts/types';
import { createStationStore } from '../state/store';
import { makeDelta, makeSnapshot } from '../state/testMessages';
import { FakeWebSocket, FakeWebSocketCtor } from './fakeWebSocket';
import { createWsSource } from './wsSource';

function setup() {
  const store = createStationStore();
  const source = createWsSource({ url: 'ws://x/stream', store, WebSocketImpl: FakeWebSocketCtor });
  return { store, source };
}
const sock = (i = FakeWebSocket.instances.length - 1) => FakeWebSocket.instances[i]!;

beforeEach(() => {
  vi.useFakeTimers();
  FakeWebSocket.reset();
});
afterEach(() => vi.useRealTimers());

describe('ws source', () => {
  it('status connecting -> connected on first snapshot', () => {
    const { store, source } = setup();
    source.start();
    expect(store.getState().connection).toBe('connecting');
    expect(sock().url).toBe('ws://x/stream');
    sock().open();
    expect(store.getState().connection).toBe('connecting');
    sock().message(makeSnapshot());
    expect(store.getState().connection).toBe('connected');
    sock().message(makeDelta(101));
    expect(store.getState().station?.snapshot.seq).toBe(101);
  });

  it('ignores invalid JSON, non-objects and unknown types', () => {
    const { store, source } = setup();
    source.start();
    sock().open();
    sock().message('not json{');
    sock().message('42');
    sock().message('null');
    sock().message({ type: 'hello' });
    expect(store.getState().station).toBeNull();
    expect(store.getState().connection).toBe('connecting');
  });

  it('gap closes socket and reconnects', () => {
    const { store, source } = setup();
    source.start();
    sock().open();
    sock().message(makeSnapshot());
    sock().message(makeDelta(150));
    expect(sock(0).closeCalls).toBe(1);
    expect(store.getState().connection).toBe('disconnected');
    expect(store.getState().station?.snapshot.seq).toBe(100);
    expect(FakeWebSocket.instances).toHaveLength(1);
    vi.advanceTimersByTime(499);
    expect(FakeWebSocket.instances).toHaveLength(1);
    vi.advanceTimersByTime(1);
    expect(FakeWebSocket.instances).toHaveLength(2);
  });

  it('close -> disconnected, reconnect after 500 ms, then 1000 ms, last repeats', () => {
    const { store, source } = setup();
    source.start();
    sock().open();
    sock().message(makeSnapshot());
    sock().close();
    expect(store.getState().connection).toBe('disconnected');
    vi.advanceTimersByTime(500);
    expect(FakeWebSocket.instances).toHaveLength(2);
    expect(store.getState().connection).toBe('disconnected');
    sock().close();
    vi.advanceTimersByTime(999);
    expect(FakeWebSocket.instances).toHaveLength(2);
    vi.advanceTimersByTime(1);
    expect(FakeWebSocket.instances).toHaveLength(3);
    sock().close();
    vi.advanceTimersByTime(2000);
    expect(FakeWebSocket.instances).toHaveLength(4);
    sock().close();
    vi.advanceTimersByTime(4000);
    expect(FakeWebSocket.instances).toHaveLength(5);
    sock().close();
    vi.advanceTimersByTime(3999);
    expect(FakeWebSocket.instances).toHaveLength(5);
    vi.advanceTimersByTime(1);
    expect(FakeWebSocket.instances).toHaveLength(6);
  });

  it('error then close schedules only one reconnect', () => {
    const { source } = setup();
    source.start();
    sock().onerror?.();
    sock().close();
    vi.advanceTimersByTime(500);
    expect(FakeWebSocket.instances).toHaveLength(2);
    vi.advanceTimersByTime(10000);
    expect(FakeWebSocket.instances).toHaveLength(2);
  });

  it('backoff resets after a snapshot', () => {
    const { source } = setup();
    source.start();
    sock().close();
    vi.advanceTimersByTime(500);
    sock().close();
    vi.advanceTimersByTime(1000);
    expect(FakeWebSocket.instances).toHaveLength(3);
    sock().open();
    sock().message(makeSnapshot());
    sock().close();
    vi.advanceTimersByTime(500);
    expect(FakeWebSocket.instances).toHaveLength(4);
  });

  it('stop() closes and never reconnects', () => {
    const { source } = setup();
    source.start();
    sock().open();
    source.stop();
    expect(sock().closeCalls).toBe(1);
    vi.advanceTimersByTime(60000);
    expect(FakeWebSocket.instances).toHaveLength(1);
  });

  it('retry() during backoff connects once, now; a no-op while connected', () => {
    const { store, source } = setup();
    source.start();
    sock().message(makeSnapshot());
    source.retry();
    expect(FakeWebSocket.instances).toHaveLength(1);
    sock().close();
    expect(store.getState().connection).toBe('disconnected');
    source.retry();
    expect(store.getState().connection).toBe('connecting');
    expect(FakeWebSocket.instances).toHaveLength(2);
    source.retry();
    vi.advanceTimersByTime(60000);
    expect(FakeWebSocket.instances).toHaveLength(2);
  });

  it('stop() cancels a pending reconnect', () => {
    const { source } = setup();
    source.start();
    sock().close();
    source.stop();
    vi.advanceTimersByTime(60000);
    expect(FakeWebSocket.instances).toHaveLength(1);
  });

  it('close code 1013 reconnects like any close', () => {
    const { store, source } = setup();
    source.start();
    sock().open();
    sock().close(1013);
    expect(store.getState().connection).toBe('disconnected');
    vi.advanceTimersByTime(500);
    expect(FakeWebSocket.instances).toHaveLength(2);
  });

  it('1013 close then reconnect: next snapshot replaces state and reports connected', () => {
    const { store, source } = setup();
    const train = (id: string) => ({ id }) as unknown as Train;
    source.start();
    sock().open();
    sock().message(makeSnapshot(100, { trains: [train('T1'), train('T2')] }));
    expect(store.getState().station?.snapshot.trains.map((t) => t.id)).toEqual(['T1', 'T2']);
    sock().close(1013);
    expect(store.getState().connection).toBe('disconnected');
    vi.advanceTimersByTime(500);
    expect(FakeWebSocket.instances).toHaveLength(2);
    sock().open();
    sock().message(makeSnapshot(300, { trains: [train('T1')] }));
    expect(store.getState().connection).toBe('connected');
    expect(store.getState().station?.snapshot.seq).toBe(300);
    expect(store.getState().station?.snapshot.trains.map((t) => t.id)).toEqual(['T1']);
  });

  it('honours custom backoff', () => {
    const store = createStationStore();
    const source = createWsSource({
      url: 'ws://x',
      store,
      WebSocketImpl: FakeWebSocketCtor,
      backoffMs: [10],
    });
    source.start();
    sock().close();
    vi.advanceTimersByTime(10);
    expect(FakeWebSocket.instances).toHaveLength(2);
  });
});
