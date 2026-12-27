import { afterEach, expect, it, vi } from 'vitest';
import { grainMap, grainPixels } from './grain';

afterEach(() => vi.unstubAllGlobals());

it('goes round one half in each layer, also from one side to the other: a surface keeps its colour from afar', () => {
  const data = grainPixels();
  const at = (x: number, y: number, channel: number): number => data[((y % 256) * 256 + (x % 256)) * 4 + channel]!;
  for (const channel of [0, 1, 2]) {
    let sum = 0;
    let least = 255;
    let most = 0;
    for (let i = channel; i < data.length; i += 4) {
      sum += data[i]!;
      least = Math.min(least, data[i]!);
      most = Math.max(most, data[i]!);
    }
    expect(sum / 65536, `middle of ${channel}`).toBeCloseTo(127.5, 0);
    expect(most - least, `reach of ${channel}`).toBeGreaterThan(150);
  }
  // It repeats without a seam: over the edge the clouds go on as softly as everywhere.
  const steps = (x: number): number => Math.max(...Array.from({ length: 256 }, (_, y) => Math.abs(at(x + 1, y, 1) - at(x, y, 1))));
  expect(steps(255)).toBeLessThanOrEqual(1.5 * Math.max(...Array.from({ length: 255 }, (_, x) => steps(x))));
});

it('is what the worker sends before it ends itself', async () => {
  const sent = vi.fn();
  const ended = vi.fn();
  vi.stubGlobal('postMessage', sent);
  vi.stubGlobal('close', ended);
  await import('./grain.worker');
  expect(sent.mock.calls).toEqual([[grainPixels()]]);
  expect(ended).toHaveBeenCalledOnce();
});

it('is no pattern until its worker answers', () => {
  const workers: { onmessage?: (e: { data: Uint8Array }) => void }[] = [];
  vi.stubGlobal('Worker', function (this: (typeof workers)[number]) {
    workers.push(this);
  });
  const map = grainMap();
  expect(grainMap(), 'one for all').toBe(map);
  expect(workers).toHaveLength(1);
  expect(map.image.data!.every((v) => v === 128)).toBe(true);
  const before = map.version;
  const pixels = grainPixels();
  workers[0]!.onmessage!({ data: pixels });
  expect(map.image.data).toBe(pixels);
  expect(map.version, 'sent to the graphics chip again').toBeGreaterThan(before);
});
