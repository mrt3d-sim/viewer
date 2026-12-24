import { FIRST_IDS, loadManifest, type StationManifest } from './manifest';

const STORE = 'station';
/** packStation puts a hash of the content in the name, so such a file never changes and may be kept for good. */
const HASHED = /\.[0-9a-f]{10}\.\w+$/;
/** A download that brings nothing for this long counts as failed (`assumption`), so the loading screen can offer a retry. */
export const STALL_MS = 30_000;

/** The station's files on the way from the server or from Cache Storage to the decoders. */
export interface StationFiles {
  /** Settles once the files of the first view are asked for, or cannot be. */
  asked: Promise<void>;
  manifest(): Promise<StationManifest | null>;
  /** The same promise until `release`; a failed download starts again when asked again. */
  get(url: string): Promise<ArrayBuffer>;
  release(url: string): void;
  /** Bytes that are here of the given files, whether released or not. */
  received(urls: readonly string[]): number;
  /** Called on every chunk. */
  onReceive(listener: () => void): () => void;
  /** Drops what earlier releases of the station left in Cache Storage. */
  prune(): Promise<void>;
  /** The 3D view has gone: what is on the way is given up, and nothing more is asked for. */
  stop(): void;
}

/** null on plain http and in windows that refuse storage: the browser's own cache then has to do. */
async function openStore(): Promise<Cache | null> {
  try {
    return await caches.open(STORE);
  } catch {
    return null;
  }
}

async function readAll(response: Response, onChunk: (total: number) => void): Promise<ArrayBuffer> {
  const reader = response.body?.getReader();
  if (!reader) return response.arrayBuffer();
  const chunks: Uint8Array[] = [];
  let length = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    chunks.push(value);
    length += value.byteLength;
    onChunk(length);
  }
  const all = new Uint8Array(length);
  let at = 0;
  for (const chunk of chunks) {
    all.set(chunk, at);
    at += chunk.byteLength;
  }
  return all.buffer;
}

async function download(url: string, stopped: AbortSignal, onChunk: (total: number) => void, onAsked: () => void): Promise<ArrayBuffer> {
  const store = HASHED.test(url) ? await openStore() : null;
  const kept = await store?.match(url).catch(() => undefined);
  if (kept) {
    onAsked();
    return readAll(kept, onChunk);
  }

  stopped.throwIfAborted();
  const stall = new AbortController();
  const giveUp = (): void => stall.abort(new Error(`${url} stalled`));
  stopped.addEventListener('abort', giveUp);
  let timer = setTimeout(giveUp, STALL_MS);
  try {
    const answer = fetch(url, { signal: stall.signal });
    onAsked();
    const response = await answer;
    if (!response.ok) throw new Error(`${url} returned ${response.status}`);
    const data = await readAll(response, (total) => {
      clearTimeout(timer);
      timer = setTimeout(giveUp, STALL_MS);
      onChunk(total);
    });
    // Full storage only means that the next visit downloads the file again.
    store?.put(url, new Response(data)).catch(() => undefined);
    return data;
  } finally {
    clearTimeout(timer);
    stopped.removeEventListener('abort', giveUp);
  }
}

/** Asks for the manifest and the files of the first frame at once, before React and WebGL have started. `phone`: the late ones start small (manifest.ts). */
export function createStationFiles(baseUrl: string, phone: boolean): StationFiles {
  const files = new Map<string, Promise<ArrayBuffer>>();
  const sizes = new Map<string, number>();
  const listeners = new Set<() => void>();
  let manifest: Promise<StationManifest | null> | null = null;
  const stopped = new AbortController();

  const get = (url: string, onAsked: () => void = () => undefined): Promise<ArrayBuffer> => {
    let file = files.get(url);
    if (!file) {
      file = download(url, stopped.signal, (total) => {
        sizes.set(url, total);
        for (const listener of listeners) listener();
      }, onAsked);
      files.set(url, file);
      file.catch(() => files.delete(url));
    }
    return file;
  };
  const getManifest = (): Promise<StationManifest | null> => {
    if (!manifest) {
      manifest = loadManifest(baseUrl, phone);
      manifest.catch(() => (manifest = null));
    }
    return manifest;
  };
  const asked = getManifest().then(
    async (m) => void (m && (await Promise.all(FIRST_IDS.map((id) => new Promise<void>((resolve) => void get(m.urls[id], resolve)))))),
    () => undefined, // whoever asks for it next sees the failure
  );

  return {
    asked,
    stop: () => stopped.abort(),
    manifest: getManifest,
    get: (url) => get(url),
    release: (url) => void files.delete(url),
    received: (urls) => urls.reduce((sum, url) => sum + (sizes.get(url) ?? 0), 0),
    onReceive(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    async prune() {
      const [m, store] = await Promise.all([getManifest(), openStore()]);
      if (!m || !store) return;
      const wanted = new Set(Object.keys(m.bytes).map((url) => new URL(url, location.href).href));
      for (const { url } of await store.keys()) if (!wanted.has(url)) await store.delete(url);
    },
  };
}
