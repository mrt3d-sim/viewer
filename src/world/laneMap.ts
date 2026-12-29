import { DataTexture, DataUtils, HalfFloatType, LinearFilter, Vector3 } from 'three';
import { lane } from './lanes';
import { LANES_X } from './surfaces';

const STEPS = 1024;

/** From the middle of a bus and of a car to that of its tyres, for the three lanes: as in the files of the vehicles, which come later than the ground. */
export const WHEELS = new Vector3(1, 0.745, 0.745);

/**
 * Where wheels roll, for the shader of the ground: at each x the z of the three lanes of one half of the road, that of the buses first, and how much nearer they are than z says because they slant.
 * One row for the west, one for the east. From the lines the vehicles drive on, so the tracks lie under their wheels in the bends and round the pond too. The tracks end with the map.
 */
export function laneMap(): DataTexture {
  const data = new Uint16Array(STEPS * 2 * 4);
  ([-1, 1] as const).forEach((side, row) => {
    const lines = [0, 1, 2].map((k) => ({ points: lane(side, (across) => across[k]!).getPoints(1500).sort((a, b) => a.x - b.x), next: 1 }));
    for (let i = 0; i < STEPS; i++) {
      const x = LANES_X.from + ((i + 0.5) / STEPS) * (LANES_X.to - LANES_X.from);
      const [bus, inner, outer] = lines.map((line) => {
        while (line.next < line.points.length - 1 && line.points[line.next]!.x < x) line.next++;
        const [a, b] = [line.points[line.next - 1]!, line.points[line.next]!];
        const slant = (b.z - a.z) / (b.x - a.x);
        return { z: a.z + slant * (x - a.x), slant };
      }) as [{ z: number; slant: number }, { z: number; slant: number }, { z: number; slant: number }];
      const nearer = i === 0 || i === STEPS - 1 ? 1000 : 1 / Math.hypot(1, inner.slant);
      data.set([bus.z, inner.z, outer.z, nearer].map(DataUtils.toHalfFloat), (row * STEPS + i) * 4);
    }
  });
  const map = new DataTexture(data, STEPS, 2);
  map.type = HalfFloatType;
  map.magFilter = map.minFilter = LinearFilter;
  map.needsUpdate = true;
  return map;
}
