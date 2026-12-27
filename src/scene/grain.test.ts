import type { DataTexture } from 'three';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { grainPixels } from './grain';

/** The matcher would work out the difference of 262,144 numbers and not come to an end. */
const isNoise = (pixels: unknown): boolean => Buffer.compare(pixels as Uint8Array, grainPixels()) === 0;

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
  expect(sent).toHaveBeenCalledOnce();
  expect(isNoise(sent.mock.calls[0]![0])).toBe(true);
  expect(ended).toHaveBeenCalledOnce();
});

describe('on the page', () => {
  interface FakeWorker {
    onmessage?: (e: { data: Uint8Array }) => void;
    onerror?: () => void;
  }

  async function start(): Promise<{ map: DataTexture; worker: FakeWorker }> {
    const workers: FakeWorker[] = [];
    vi.stubGlobal('Worker', function (this: FakeWorker) {
      workers.push(this);
    });
    vi.resetModules();
    const { grainMap } = await import('./grain');
    const map = grainMap();
    expect(grainMap() === map, 'one for all').toBe(true);
    expect(workers).toHaveLength(1);
    return { map, worker: workers[0]! };
  }

  it.each<[string, (worker: FakeWorker) => void]>([
    ['its worker answers', (worker) => worker.onmessage!({ data: grainPixels() })],
    ['its worker cannot start: then the page makes it', (worker) => worker.onerror!()],
  ])('is no pattern until %s', async (_, happens) => {
    const { map, worker } = await start();
    expect(map.image.data!.every((v) => v === 128)).toBe(true);
    const before = map.version;
    happens(worker);
    expect(isNoise(map.image.data)).toBe(true);
    expect(map.version, 'sent to the graphics chip again').toBeGreaterThan(before);
  });
});
