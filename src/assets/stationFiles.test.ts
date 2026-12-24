import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createStationFiles, STALL_MS } from './stationFiles';
import type { StationManifest } from './manifest';

const h = vi.hoisted(() => ({ manifest: null as unknown }));
vi.mock('./manifest', () => ({
  FIRST_IDS: ['shell'],
  loadManifest: () => (h.manifest instanceof Error ? Promise.reject(h.manifest) : Promise.resolve(h.manifest)),
}));

const SHELL = '/assets/h/shell.0123456789.glb';
const PLAIN = '/assets/shell.glb';

class FakeStore {
  kept = new Map<string, Response>();
  match = (url: string) => Promise.resolve(this.kept.get(new URL(url, location.href).href)?.clone());
  put = (url: string, r: Response) => Promise.resolve(void this.kept.set(new URL(url, location.href).href, r));
  keys = () => Promise.resolve([...this.kept.keys()].map((url) => ({ url })));
  delete = (url: string) => Promise.resolve(this.kept.delete(url));
}

let store: FakeStore;
let fetchMock: ReturnType<typeof vi.fn<(url: string, init: RequestInit) => Promise<Response>>>;
beforeEach(() => {
  store = new FakeStore();
  fetchMock = vi.fn<(url: string, init: RequestInit) => Promise<Response>>(() => Promise.resolve(new Response('station')));
  h.manifest = { urls: { shell: SHELL }, bytes: { [SHELL]: 7 } } as unknown as StationManifest;
  vi.stubGlobal('caches', { open: () => Promise.resolve(store) });
  vi.stubGlobal('fetch', fetchMock);
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

const text = (b: ArrayBuffer) => new TextDecoder().decode(b);

describe('createStationFiles', () => {
  it('asks for the first files by itself, downloads each once and counts its bytes', async () => {
    const files = createStationFiles('/assets', false);
    await vi.waitFor(() => expect(fetchMock).toHaveBeenCalledOnce());
    expect(text(await files.get(SHELL))).toBe('station');
    expect(fetchMock).toHaveBeenCalledOnce();
    expect(files.received([SHELL])).toBe(7);
    files.release(SHELL);
    expect(files.received([SHELL]), 'progress does not fall back').toBe(7);
  });

  it('says when the first files are asked for, without waiting for them, and also when they cannot be', async () => {
    fetchMock.mockReturnValue(new Promise(() => undefined));
    await createStationFiles('/assets', false).asked;
    expect(fetchMock).toHaveBeenCalledOnce();
    h.manifest = null;
    await createStationFiles('/assets', false).asked;
    h.manifest = new Error('offline');
    await createStationFiles('/assets', false).asked;
    expect(fetchMock).toHaveBeenCalledOnce();
  });

  it('takes a hashed file from Cache Storage on the next visit, and never keeps one without a hash', async () => {
    const first = createStationFiles('/assets', false);
    await first.get(SHELL);
    await first.get(PLAIN);
    await vi.waitFor(() => expect(store.kept.size).toBe(1));
    fetchMock.mockClear();
    const second = createStationFiles('/assets', false);
    expect(text(await second.get(SHELL))).toBe('station');
    expect(fetchMock).not.toHaveBeenCalled();
    await second.get(PLAIN);
    expect(fetchMock).toHaveBeenCalledOnce();
  });

  it('works without Cache Storage', async () => {
    vi.stubGlobal('caches', undefined);
    expect(text(await createStationFiles('/assets', false).get(SHELL))).toBe('station');
  });

  it('starts a failed download again when asked again', async () => {
    fetchMock.mockResolvedValueOnce(new Response('', { status: 503 }));
    const files = createStationFiles('/assets', false);
    await expect(files.get(SHELL)).rejects.toThrow('503');
    expect(text(await files.get(SHELL))).toBe('station');
  });

  it('asks for the manifest again after a failure', async () => {
    const good = h.manifest;
    h.manifest = new TypeError('network');
    const files = createStationFiles('/assets', false);
    await expect(files.manifest()).rejects.toThrow('network');
    h.manifest = good;
    expect(await files.manifest()).toBe(good);
  });

  it('fails a download that brings nothing for STALL_MS', async () => {
    vi.useFakeTimers();
    vi.stubGlobal('caches', undefined);
    fetchMock.mockImplementation((_url: string, init: RequestInit) => new Promise((_, reject) => init.signal!.addEventListener('abort', () => reject(init.signal!.reason as Error))));
    const failed = expect(createStationFiles('/assets', false).get(SHELL)).rejects.toThrow('stalled');
    await vi.advanceTimersByTimeAsync(STALL_MS);
    await failed;
  });

  it('stop() gives up what is on the way and asks for nothing more', async () => {
    fetchMock.mockImplementation((_url, { signal }) => new Promise((_resolve, reject) => signal!.addEventListener('abort', () => reject(signal!.reason as Error))));
    const files = createStationFiles('/assets', false);
    await vi.waitFor(() => expect(fetchMock).toHaveBeenCalledOnce());
    const first = files.get(SHELL);
    files.stop();
    await expect(first).rejects.toThrow();
    await expect(files.get(PLAIN)).rejects.toThrow();
    expect(fetchMock).toHaveBeenCalledOnce();
  });

  it('prunes the files of an earlier release only', async () => {
    const old = new URL('/assets/h/shell.ffffffffff.glb', location.href).href;
    store.kept.set(old, new Response('old'));
    const files = createStationFiles('/assets', false);
    await files.get(SHELL);
    await vi.waitFor(() => expect(store.kept.size).toBe(2));
    await files.prune();
    expect([...store.kept.keys()]).toEqual([new URL(SHELL, location.href).href]);
  });
});
