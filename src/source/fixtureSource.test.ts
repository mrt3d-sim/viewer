import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createStationStore } from '../state/store';
import { makeDelta, makeSnapshot } from '../state/testMessages';
import { createFixtureSource } from './fixtureSource';

const lines = (n: number) => [
  JSON.stringify(makeSnapshot(1, { emitted_at: '2026-11-20T03:00:00Z' })),
  ...Array.from({ length: n - 1 }, (_, i) =>
    JSON.stringify(makeDelta(i + 2, { emitted_at: `2026-11-20T03:00:0${i + 1}Z` })),
  ),
];

async function flush() {
  await vi.advanceTimersByTimeAsync(0);
}

function setup(rate: number, text: string) {
  const store = createStationStore();
  const source = createFixtureSource({ load: () => Promise.resolve(text), store, rate });
  return { store, source };
}
const seq = (s: ReturnType<typeof createStationStore>) => s.getState().station?.snapshot.seq;

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

describe('fixture source', () => {
  it('first line applied immediately, status mock', async () => {
    const { store, source } = setup(1, lines(3).join('\n') + '\n\n');
    source.start();
    expect(store.getState().connection).toBe('mock');
    await flush();
    expect(seq(store)).toBe(1);
  });

  it('next line applied after emitted_at gap / rate (rate 1)', async () => {
    const { store, source } = setup(1, lines(3).join('\n'));
    source.start();
    await flush();
    await vi.advanceTimersByTimeAsync(999);
    expect(seq(store)).toBe(1);
    await vi.advanceTimersByTimeAsync(1);
    expect(seq(store)).toBe(2);
  });

  it('rate 10 -> 100 ms', async () => {
    const { store, source } = setup(10, lines(3).join('\n'));
    source.start();
    await flush();
    await vi.advanceTimersByTimeAsync(100);
    expect(seq(store)).toBe(2);
    await vi.advanceTimersByTimeAsync(100);
    expect(seq(store)).toBe(3);
  });

  it('at EOF restarts from line 1 after 1000/rate ms', async () => {
    const { store, source } = setup(1, lines(2).join('\n'));
    source.start();
    await flush();
    await vi.advanceTimersByTimeAsync(1000);
    expect(seq(store)).toBe(2);
    await vi.advanceTimersByTimeAsync(999);
    expect(seq(store)).toBe(2);
    await vi.advanceTimersByTimeAsync(1);
    expect(seq(store)).toBe(1);
    await vi.advanceTimersByTimeAsync(1000);
    expect(seq(store)).toBe(2);
  });

  it('NaN gap applies at 0 ms', async () => {
    const text = [
      JSON.stringify(makeSnapshot(1)),
      JSON.stringify(makeDelta(2, { emitted_at: 'garbage' })),
    ].join('\n');
    const { store, source } = setup(1, text);
    source.start();
    await flush();
    await vi.advanceTimersByTimeAsync(0);
    expect(seq(store)).toBe(2);
  });

  it('keeps the rate when a timer fires late', async () => {
    const { store, source } = setup(10, lines(8).join('\n'));
    let stalled = 0;
    const clock = vi.spyOn(performance, 'now').mockImplementation(() => Date.now() + stalled);
    source.start();
    await flush();
    stalled = 450;
    await vi.advanceTimersByTimeAsync(100);
    expect(seq(store)).toBe(6);
    await vi.advanceTimersByTimeAsync(50);
    expect(seq(store)).toBe(7);
    source.stop();
    clock.mockRestore();
  });

  it('resumes at the rate after a long stall instead of replaying it', async () => {
    const { store, source } = setup(10, lines(8).join('\n'));
    let stalled = 0;
    const clock = vi.spyOn(performance, 'now').mockImplementation(() => Date.now() + stalled);
    source.start();
    await flush();
    stalled = 60_000;
    await vi.advanceTimersByTimeAsync(100);
    expect(seq(store)).toBe(2);
    await vi.advanceTimersByTimeAsync(100);
    expect(seq(store)).toBe(3);
    source.stop();
    clock.mockRestore();
  });

  it('stop() cancels timers', async () => {
    const { store, source } = setup(1, lines(3).join('\n'));
    source.start();
    await flush();
    source.stop();
    await vi.advanceTimersByTimeAsync(10000);
    expect(seq(store)).toBe(1);
  });

  it('stop() before load resolves applies nothing', async () => {
    const { store, source } = setup(1, lines(3).join('\n'));
    source.start();
    source.stop();
    await flush();
    expect(store.getState().station).toBeNull();
  });

  it('load rejection leaves status mock and stops', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const store = createStationStore();
    const source = createFixtureSource({ load: () => Promise.reject(new Error('x')), store, rate: 1 });
    source.start();
    await flush();
    expect(store.getState()).toEqual({ station: null, connection: 'mock', replay: null, recording: null });
    expect(warn).toHaveBeenCalledTimes(1);
    warn.mockRestore();
  });

  it('text with no valid lines warns once and applies nothing', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const { store, source } = setup(1, '<!doctype html><html></html>\nnot json');
    source.start();
    await flush();
    await vi.advanceTimersByTimeAsync(10000);
    expect(store.getState()).toEqual({ station: null, connection: 'mock', replay: null, recording: null });
    expect(warn).toHaveBeenCalledTimes(1);
    warn.mockRestore();
  });
});
