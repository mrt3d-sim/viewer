import { describe, expect, it, vi } from 'vitest';

const setWasmUrl = vi.hoisted(() => vi.fn());
vi.mock('@lottiefiles/dotlottie-react', () => ({ setWasmUrl }));

describe('player wasm', () => {
  it('is served locally, not from an external host', async () => {
    await import('./wasm');
    expect(setWasmUrl).toHaveBeenCalledTimes(1);
    const url = setWasmUrl.mock.calls[0]?.[0] as string;
    expect(url).toMatch(/dotlottie\/dotlottie-player\.wasm$/);
    expect(url).not.toMatch(/^(https?:)?\/\//);
  });
});
