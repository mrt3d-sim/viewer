import { DataUtils, MathUtils } from 'three';
import { expect, it } from 'vitest';
import { laneMap, WHEELS } from './laneMap';
import { lane } from './lanes';
import { LANES_X } from './surfaces';
import { MEASURES } from './testVehicles';
import { busLaneAt, kerbAt, medianAt, ROAD } from './thamrin';

it('the wheel tracks lie under the lanes that the vehicles drive on, in the bends too', () => {
  const { data, width } = laneMap().image as { data: Uint16Array; width: number };
  const read = (row: number, i: number): number[] => Array.from({ length: 4 }, (_, k) => DataUtils.fromHalfFloat(data[(row * width + i) * 4 + k]!));
  ([-1, 1] as const).forEach((side, row) => {
    for (const k of [0, 1, 2]) {
      for (const at of lane(side, (across) => across[k]!).getPoints(700)) {
        const step = ((at.x - LANES_X.from) / (LANES_X.to - LANES_X.from)) * width - 0.5;
        const i = Math.floor(step);
        if (i < 0 || i >= width - 1) continue;
        // As the graphics chip reads it: between two steps.
        const z = read(row, i)[k]! + (step - i) * (read(row, i + 1)[k]! - read(row, i)[k]!);
        expect(Math.abs(z - at.z) * read(row, i)[3]!, `${side} ${k} at ${at.x}`).toBeLessThan(0.1);
      }
    }
  });
});

it('they are as wide in a bend as on the straight, and end with the map', () => {
  const { data, width } = laneMap().image as { data: Uint16Array; width: number };
  ([-1, 1] as const).forEach((side, row) => {
    const read = (i: number): number => DataUtils.fromHalfFloat(data[(row * width + i) * 4 + 3]!);
    const points = lane(side, (across) => across[1]!).getPoints(1500).sort((a, b) => a.x - b.x);
    const wrong = Array.from({ length: width - 2 }, (_, i) => i + 1).filter((i) => {
      const x = MathUtils.lerp(LANES_X.from, LANES_X.to, (i + 0.5) / width);
      const [a, b] = [points[points.findIndex((p) => p.x > x - 0.5) - 1]!, points.find((p) => p.x > x + 0.5)!];
      return Math.abs(read(i) - 1 / Math.hypot(1, (b.z - a.z) / (b.x - a.x))) > 0.04;
    });
    expect(wrong, `side ${side}`).toEqual([]);
    for (const end of [0, width - 1]) expect(read(end), 'no wheel rolls so far off').toBeGreaterThan(100);
  });
});

it('no wheel rolls over a kerb of the street made in code, and the buses keep to their lane', () => {
  const { data, width } = laneMap().image as { data: Uint16Array; width: number };
  ([-1, 1] as const).forEach((side, row) => {
    for (let i = 0; i < width; i += 7) {
      const x = LANES_X.from + ((i + 0.5) / width) * (LANES_X.to - LANES_X.from);
      if (x < ROAD.x[0] || x > ROAD.x[1]) continue;
      const [bus, ...rest] = [0, 1, 2].map((k) => Math.abs(DataUtils.fromHalfFloat(data[(row * width + i) * 4 + k]!)));
      const [inner, border, kerb] = [medianAt(side, x), busLaneAt(side, x), kerbAt(side, x)].map(Math.abs) as [number, number, number];
      expect(bus! - 1.25, `bus at ${side} ${x}`).toBeGreaterThan(inner);
      expect(bus! + 1.25, `bus at ${side} ${x}`).toBeLessThan(border + 0.4);
      for (const z of rest) expect(z + 0.9, `car at ${side} ${x}`).toBeLessThan(kerb);
    }
  });
});

it('the tracks lie where the wheels of a bus and of the most common car are', () => {
  for (const [track, kind] of [[WHEELS.x, 'bus'], [WHEELS.y, 'van'], [WHEELS.z, 'van']] as const) for (const [, , z] of MEASURES[kind].wheels) expect(Math.abs(Math.abs(z) - track), kind).toBeLessThan(0.08);
});
