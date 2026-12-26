import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Train } from '../contracts/types';
import { createStationStore, type Past } from '../state/store';
import { makeDelta, makePast, makeSnapshot } from '../state/testMessages';
import { FakeWebSocket, FakeWebSocketCtor } from './fakeWebSocket';
import { createWsSource } from './wsSource';

function setup() {
  const store = createStationStore();
  /** The questions for the past, to be answered by the test. */
  const asked: { stop: AbortSignal; answer: (past: Past | undefined) => Promise<void> }[] = [];
  const loadPast = (stop: AbortSignal) =>
    new Promise<Past | undefined>((resolve) => {
      asked.push({
        stop,
        async answer(past) {
          resolve(past);
          await vi.advanceTimersByTimeAsync(0);
        },
      });
    });
  const source = createWsSource({ url: 'ws://x/stream', store, loadPast, WebSocketImpl: FakeWebSocketCtor });
  return { store, source, asked };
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
      loadPast: () => Promise.resolve(undefined),
      WebSocketImpl: FakeWebSocketCtor,
      backoffMs: [10],
    });
    source.start();
    sock().close();
    vi.advanceTimersByTime(10);
    expect(FakeWebSocket.instances).toHaveLength(2);
  });
});

describe('the past, which the stream leaves out', () => {
  it('is asked for once per snapshot, not per delta, and is awaited until the answer', async () => {
    const { store, source, asked } = setup();
    source.start();
    expect(asked).toHaveLength(0);
    sock().message(makeSnapshot(100));
    sock().message(makeDelta(101));
    expect(asked).toHaveLength(1);
    expect(store.getState().past).toBe('awaited');
    const past = makePast(100);
    await asked[0]!.answer(past);
    expect(store.getState().past).toBe(past);
    // Older than the stream: the state stays where it is.
    expect(store.getState().station?.snapshot.seq).toBe(101);
  });

  it('is not known when the api has no answer', async () => {
    const { store, source, asked } = setup();
    source.start();
    sock().message(makeSnapshot(100));
    await asked[0]!.answer(undefined);
    expect(store.getState().past).toBeUndefined();
  });

  it('is waited for five seconds after each question, and a later answer still counts', async () => {
    const { store, source, asked } = setup();
    source.start();
    sock().message(makeSnapshot(100));
    await vi.advanceTimersByTimeAsync(3000);
    sock().message(makeSnapshot(100));
    await vi.advanceTimersByTimeAsync(4999);
    expect(store.getState().past).toBe('awaited');
    await vi.advanceTimersByTimeAsync(1);
    expect(store.getState().past).toBeUndefined();
    const past = makePast(100);
    await asked[1]!.answer(past);
    expect(store.getState().past).toBe(past);
  });

  it('an answer ahead of the stream is the newer state; the deltas up to it are dropped', async () => {
    const { store, source, asked } = setup();
    source.start();
    sock().message(makeSnapshot(100));
    const past = makePast(102, { sim_time: '07:00:02' });
    await asked[0]!.answer(past);
    expect(store.getState()).toMatchObject({ station: { snapshot: { seq: 102, sim_time: '07:00:02' } }, past });
    for (const seq of [101, 102, 103]) sock().message(makeDelta(seq, { sim_time: `07:00:0${seq - 100}` }));
    expect(store.getState().station?.snapshot.sim_time).toBe('07:00:03');
    expect(sock().closeCalls).toBe(0);
  });

  it('never comes from the day before a jump: the delta that jumps calls the question off, its snapshot asks again', async () => {
    const { store, source, asked } = setup();
    source.start();
    sock().message(makeSnapshot(100));
    const clock = { ...makeSnapshot().clock, mode: 'simulated' as const };
    sock().message(makeDelta(101, { sim_time: '14:00:00', clock }));
    expect(asked.map((a) => a.stop.aborted)).toEqual([true]);
    await asked[0]!.answer(makePast(100));
    expect(store.getState().past).toBe('awaited');
    sock().message(makeSnapshot(101, { sim_time: '14:00:00', clock }));
    expect(asked.map((a) => a.stop.aborted)).toEqual([true, false]);
    const past = makePast(101, { sim_time: '14:00:00' });
    await asked[1]!.answer(past);
    expect(store.getState().past).toBe(past);
  });

  it('is not waited for longer when the snapshot after a jump does not come', async () => {
    const { store, source, asked } = setup();
    source.start();
    sock().message(makeSnapshot(100));
    await asked[0]!.answer(makePast(100));
    sock().message(makeDelta(101, { sim_time: '14:00:00', clock: makeSnapshot().clock }));
    await vi.advanceTimersByTimeAsync(4999);
    expect(store.getState().past).toBe('awaited');
    await vi.advanceTimersByTimeAsync(1);
    expect(store.getState().past).toBeUndefined();
  });

  it('a snapshot in place of the state voids what was known, before anybody sees the new state', async () => {
    const { store, source, asked } = setup();
    source.start();
    sock().message(makeSnapshot(100));
    await asked[0]!.answer(makePast(100));
    const seen: unknown[] = [];
    store.subscribe(() => seen.push([store.getState().station?.snapshot.seq, store.getState().past]));
    sock().message(makeSnapshot(3));
    expect(seen).toEqual([[100, 'awaited'], [3, 'awaited']]);
  });

  it.each([
    ['is awaited again, before anybody sees the new day', makePast(100), 'awaited'],
    ['is not waited for when the api has none', undefined, undefined],
  ])('after a jump it %s', async (_name, answer, past) => {
    const { store, source, asked } = setup();
    source.start();
    sock().message(makeSnapshot(100));
    await asked[0]!.answer(answer);
    const seen: unknown[] = [];
    store.subscribe(() => seen.push([store.getState().station?.snapshot.sim_time, store.getState().past]));
    sock().message(makeDelta(101, { sim_time: '14:00:00', clock: { ...makeSnapshot().clock, mode: 'simulated' } }));
    expect(seen).toEqual([['14:00:00', past]]);
  });

  it('stop() calls the question off', async () => {
    const { store, source, asked } = setup();
    source.start();
    sock().message(makeSnapshot(100));
    source.stop();
    expect(asked[0]!.stop.aborted).toBe(true);
    await asked[0]!.answer(makePast(100));
    expect(store.getState().past).toBe('awaited');
  });
});
