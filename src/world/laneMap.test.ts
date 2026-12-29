import { DataUtils } from 'three';
import { expect, it } from 'vitest';
import { laneMap } from './laneMap';
import { LANES_X } from './surfaces';
import { busLaneAt, kerbAt, medianAt, ROAD } from './thamrin';
import { lane } from './traffic';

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
