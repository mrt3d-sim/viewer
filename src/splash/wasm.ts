import { setWasmUrl } from '@lottiefiles/dotlottie-react';

export const WASM_URL = `${import.meta.env.BASE_URL}dotlottie/dotlottie-player.wasm`;

setWasmUrl(WASM_URL);
