import basisUrl from 'three/examples/jsm/libs/basis/basis_transcoder.wasm?url';
import { createStationFiles } from './assets/stationFiles';
import { readConfig } from './config';

/** Longest wait of the app for the first requests (`assumption`): on a very slow line the loading screen comes first. */
const ASK_MS = 500;

export const config = readConfig(import.meta.env as Record<string, string | undefined>, window.location.search);
export const files = createStationFiles(config.assetsBaseUrl);
// The texture decoder too: the browser keeps it, and three asks for the same address later.
void fetch(basisUrl).then((r) => r.arrayBuffer()).catch(() => undefined);

// Starting React and WebGL holds the page for a second and more on a phone. The requests go out before that, so the files come meanwhile.
await Promise.race([files.asked, new Promise((resolve) => setTimeout(resolve, ASK_MS))]);
