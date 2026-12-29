import { DataTexture, DataUtils, HalfFloatType, LinearFilter, type Vector3 } from 'three';
import { LANES_X } from './surfaces';
import { lane } from './traffic';

const STEPS = 1024;

/** z of a line at an x; its points come in the order of x. */
function zAt(line: readonly Vector3[], x: number): number {
  const i = Math.min(Math.max(1, line.findIndex((p) => p.x >= x)), line.length - 1);
  const [a, b] = [line[i - 1]!, line[i]!];
  return a.z + ((b.z - a.z) * (x - a.x)) / (b.x - a.x);
}

/**
 * Where wheels roll, for the shader of the ground: at each x the z of the three lanes of one half of the road, that of the buses first, and how much nearer they are than z says because they slant.
 * One row for the west, one for the east. From the lines the vehicles drive on, so the tracks lie under their wheels in the bends and round the pond too.
 */
export function laneMap(): DataTexture {
  const data = new Uint16Array(STEPS * 2 * 4);
  ([-1, 1] as const).forEach((side, row) => {
    const lines = [0, 1, 2].map((k) => lane(side, (across) => across[k]!).getPoints(1500).sort((a, b) => a.x - b.x));
    for (let i = 0; i < STEPS; i++) {
      const x = LANES_X.from + ((i + 0.5) / STEPS) * (LANES_X.to - LANES_X.from);
      const slant = zAt(lines[1]!, x + 0.5) - zAt(lines[1]!, x - 0.5);
      data.set([...lines.map((line) => zAt(line, x)), 1 / Math.hypot(1, slant)].map(DataUtils.toHalfFloat), (row * STEPS + i) * 4);
    }
  });
  const map = new DataTexture(data, STEPS, 2);
  map.type = HalfFloatType;
  map.magFilter = map.minFilter = LinearFilter;
  map.needsUpdate = true;
  return map;
}
