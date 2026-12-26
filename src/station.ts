import basisUrl from 'three/examples/jsm/libs/basis/basis_transcoder.wasm?url';
import { createStationFiles } from './assets/stationFiles';
import { readConfig } from './config';
import { storedFloor } from './scene/floors';

/** Longest wait of the app for the first requests (`assumption`): on a very slow line the loading screen comes first. */
const ASK_MS = 500;

/** A phone, upright (the narrow tier of hud/useMedia.ts) or on its side. Decided once: a turned phone loads nothing again. */
export const phone = typeof window.matchMedia === 'function' && window.matchMedia('(width < 600px), (pointer: coarse) and (height < 600px)').matches;

export const config = readConfig(import.meta.env as Record<string, string | undefined>, window.location.search);
/** The 3D view shows as text (public/head.js): then nothing of it is asked for. */
const asText = document.documentElement.dataset['view'] === 'text' && !config.capture;

/** The floor to open on: the link's, else the one chosen earlier in this tab. */
export const asked = config.capture || config.focus ? null : (config.floor ?? storedFloor());
export const loadWorld = () => import('./world/World');
/** The first picture shows the streets: they come with the station, and the loading screen waits for both. */
export const opensOutside = config.world && !config.capture && !config.focus && (asked ?? 'street') === 'street';
// Before the station: the page makes their shapes while its files come.
if (opensOutside && !asText) void loadWorld().catch(() => undefined);

/** Null when the 3D view shows as text. */
export const files = asText ? null : createStationFiles(config.assetsBaseUrl, phone && !config.capture);
if (files) {
  // The texture decoder too: the browser keeps it, and three asks for the same address later.
  void fetch(basisUrl).then((r) => r.arrayBuffer()).catch(() => undefined);

  // Starting React and WebGL holds the page for a second and more on a phone. The requests go out before that, so the files come meanwhile.
  await Promise.race([files.asked, new Promise((resolve) => setTimeout(resolve, ASK_MS))]);
}
