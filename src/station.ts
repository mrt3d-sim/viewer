import basisUrl from 'three/examples/jsm/libs/basis/basis_transcoder.wasm?url';
import { createStationFiles } from './assets/stationFiles';
import { readConfig } from './config';

/** Longest wait of the app for the first requests (`assumption`): on a very slow line the loading screen comes first. */
const ASK_MS = 500;

/** A phone, upright (the narrow tier of hud/useMedia.ts) or on its side. Decided once: a turned phone loads nothing again. */
export const phone = typeof window.matchMedia === 'function' && window.matchMedia('(width < 600px), (pointer: coarse) and (height < 600px)').matches;

export const config = readConfig(import.meta.env as Record<string, string | undefined>, window.location.search);
/** Null when the 3D view shows as text (public/head.js): then nothing of it is asked for. */
export const files = document.documentElement.dataset['view'] === 'text' && !config.capture ? null : createStationFiles(config.assetsBaseUrl, phone && !config.capture);
if (files) {
  // The texture decoder too: the browser keeps it, and three asks for the same address later.
  void fetch(basisUrl).then((r) => r.arrayBuffer()).catch(() => undefined);

  // Starting React and WebGL holds the page for a second and more on a phone. The requests go out before that, so the files come meanwhile.
  await Promise.race([files.asked, new Promise((resolve) => setTimeout(resolve, ASK_MS))]);
}
