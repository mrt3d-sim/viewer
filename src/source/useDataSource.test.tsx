import { render } from '@testing-library/react';
import { StrictMode } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { AppConfig } from '../config';
import { createStationStore } from '../state/store';
import { makePast, makeSnapshot } from '../state/testMessages';
import { useDataSource } from './useDataSource';

const base: AppConfig = {
  apiBaseUrl: 'http://a',
  wsUrl: 'ws://a/stream',
  assetsBaseUrl: '/assets',
  webUrl: 'http://w',
  dashboardUrl: 'http://d',
  authUrl: '',
  mockMode: false,
  mockRate: 1,
  testHooks: false,
  capture: false,
  pmFixture: false,
  focus: null,
  floor: null,
  world: false,
  cinema: false,
  replay: null,
  version: 'dev',
};

function Probe({ config, store }: { config: AppConfig; store: ReturnType<typeof createStationStore> }) {
  useDataSource(config, store);
  return null;
}

afterEach(() => vi.unstubAllGlobals());

describe('useDataSource', () => {
  it('live mode opens one socket and closes on unmount (StrictMode safe)', () => {
    const made: { closed: boolean; url: string }[] = [];
    class W {
      onopen = null;
      onmessage = null;
      onclose = null;
      onerror = null;
      readyState = 0;
      closed = false;
      constructor(public url: string) {
        made.push(this);
      }
      close() {
        this.closed = true;
      }
    }
    vi.stubGlobal('WebSocket', W);
    const store = createStationStore();
    const { unmount } = render(
      <StrictMode>
        <Probe config={base} store={store} />
      </StrictMode>,
    );
    expect(made.filter((m) => !m.closed)).toHaveLength(1);
    expect(made[0]?.url).toBe('ws://a/stream');
    unmount();
    expect(made.every((m) => m.closed)).toBe(true);
  });

  it('mock mode sets status mock and fetches the fixture', () => {
    const fetchMock = vi.fn(() => new Promise<Response>(() => undefined));
    vi.stubGlobal('fetch', fetchMock);
    const store = createStationStore();
    render(<Probe config={{ ...base, mockMode: true }} store={store} />);
    expect(store.getState().connection).toBe('mock');
    expect(fetchMock).toHaveBeenCalledWith(expect.stringContaining('mock/bhi-weekday-am-peak.ndjson'));
    render(<Probe config={{ ...base, mockMode: true, pmFixture: true }} store={createStationStore()} />);
    expect(fetchMock).toHaveBeenLastCalledWith(expect.stringContaining('mock/bhi-weekday-pm-1630.ndjson'));
  });

  it.each([
    ['with what came before it', makePast().history],
    ['without, when that does not load', undefined],
  ])('a recording plays %s', async (_name, history) => {
    const asked: string[] = [];
    vi.stubGlobal('fetch', vi.fn((url: string) => {
      asked.push(url.split('/').at(-1)!);
      const text = [makeSnapshot(7), makeSnapshot(8, { emitted_at: '2026-11-20T03:00:01Z' })].map((m) => JSON.stringify(m)).join('\n');
      return Promise.resolve(url.endsWith('.ndjson') ? new Response(text) : history ? Response.json(history) : new Response('', { status: 404 }));
    }));
    const store = createStationStore();
    const { unmount } = render(<Probe config={{ ...base, replay: { show: 'sunday', t0: Date.now() / 1000 } }} store={store} />);
    await vi.waitFor(() => expect(store.getState().station?.snapshot.seq).toBe(7));
    expect(store.getState().past).toEqual(history && { ...makeSnapshot(7), history });
    expect(asked.sort()).toEqual(['bhi-sunday-car-free.history.json', 'bhi-sunday-car-free.ndjson']);
    unmount();
  });

  it('mock mode warns when the fixture request is not ok', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    vi.stubGlobal('fetch', vi.fn(() => Promise.resolve({ ok: false, status: 404 })));
    const store = createStationStore();
    render(<Probe config={{ ...base, mockMode: true }} store={store} />);
    await vi.waitFor(() => expect(warn).toHaveBeenCalledTimes(1));
    expect(String(warn.mock.calls[0]?.[1])).toContain('404');
    expect(store.getState()).toEqual({ station: null, connection: 'mock', replay: null, recording: null });
    warn.mockRestore();
  });
});
