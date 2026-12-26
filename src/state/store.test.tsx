import { act, render } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { StoreProvider, useStation, useStationThrottled } from './StoreProvider';
import { createStationStore } from './store';
import { makeDelta, makePast, makeSnapshot } from './testMessages';

describe('station store', () => {
  it('starts empty and connecting', () => {
    expect(createStationStore().getState()).toEqual({ station: null, connection: 'connecting', replay: null, recording: null });
  });

  it('subscribe fires on receive and setConnection', () => {
    const store = createStationStore();
    const fn = vi.fn();
    const off = store.subscribe(fn);
    expect(store.receive(makeSnapshot()).kind).toBe('applied');
    expect(fn).toHaveBeenCalledTimes(1);
    store.setConnection('connected');
    expect(fn).toHaveBeenCalledTimes(2);
    expect(store.getState().station?.snapshot.seq).toBe(100);
    off();
    store.setConnection('disconnected');
    expect(fn).toHaveBeenCalledTimes(2);
  });

  it('restart leaves nothing of the old world, and tells every reader', () => {
    const store = createStationStore();
    store.receive(makePast(100, { sim_time: '12:00:00' }));
    store.setRecording('loading');
    const version = store.getVersion();
    store.restart({ show: 'peak', t0: 1000 });
    expect(store.getState()).toEqual({ station: null, connection: 'mock', replay: { show: 'peak', t0: 1000 }, recording: null });
    expect(store.getVersion()).toBeGreaterThan(version);
    store.restart(null);
    expect(store.getState()).toEqual({ station: null, connection: 'connecting', replay: null, recording: null });
  });

  it('does not notify on dropped or gap, keeps last good state', () => {
    const store = createStationStore();
    store.receive(makeSnapshot());
    const fn = vi.fn();
    store.subscribe(fn);
    expect(store.receive(makeDelta(100)).kind).toBe('dropped');
    expect(store.receive(makeDelta(105)).kind).toBe('gap');
    store.setConnection('connected');
    store.setConnection('connected');
    expect(fn).toHaveBeenCalledTimes(1);
    expect(store.getState().station?.snapshot.seq).toBe(100);
  });

  it('getVersion and lastAppliedAt advance only on applied messages', () => {
    const store = createStationStore();
    expect(store.getVersion()).toBe(0);
    expect(store.lastAppliedAt()).toBe(0);
    store.receive(makeSnapshot());
    expect(store.getVersion()).toBe(1);
    const t1 = store.lastAppliedAt();
    expect(t1).toBeGreaterThan(0);
    store.receive(makeDelta(101));
    expect(store.getVersion()).toBe(2);
    expect(store.lastAppliedAt()).toBeGreaterThanOrEqual(t1);
    const t2 = store.lastAppliedAt();
    store.receive(makeDelta(101));
    store.receive(makeDelta(150));
    expect(store.getVersion()).toBe(2);
    expect(store.lastAppliedAt()).toBe(t2);
  });

  it('useStation re-renders only on selected change', () => {
    const store = createStationStore();
    const renders = vi.fn();
    function Probe() {
      const conn = useStation((s) => s.connection);
      renders(conn);
      return null;
    }
    render(
      <StoreProvider store={store}>
        <Probe />
      </StoreProvider>,
    );
    expect(renders).toHaveBeenCalledTimes(1);
    act(() => void store.receive(makeSnapshot()));
    expect(renders).toHaveBeenCalledTimes(1);
    act(() => store.setConnection('connected'));
    expect(renders).toHaveBeenCalledTimes(2);
    expect(renders).toHaveBeenLastCalledWith('connected');
  });

  it('useStationThrottled renders once per window for a burst of changes', () => {
    vi.useFakeTimers();
    const store = createStationStore();
    const renders = vi.fn();
    function Probe() {
      renders(useStationThrottled((s) => s.station?.snapshot.seq ?? null, 250));
      return null;
    }
    render(
      <StoreProvider store={store}>
        <Probe />
      </StoreProvider>,
    );
    act(() => {
      store.receive(makeSnapshot());
      for (const seq of [101, 102, 103]) store.receive(makeDelta(seq));
    });
    expect(renders).toHaveBeenCalledTimes(1);
    act(() => void vi.advanceTimersByTime(250));
    expect(renders).toHaveBeenCalledTimes(2);
    expect(renders).toHaveBeenLastCalledWith(103);
    vi.useRealTimers();
  });
});
