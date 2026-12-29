import { Box3, BufferGeometry, Color, DoubleSide, MathUtils, Mesh, MeshBasicMaterial, PerspectiveCamera, Raycaster, Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import { GROUND_Y } from '../scene/Ground';
import { fovFor, isPortrait } from '../camera/fov';
import { presetPose, START_VIEW } from '../camera/presets';
import { FIGURE_RADIUS } from '../crowd/crowdMath';
import { CONCOURSE_Y, containsRect, ENTRANCE_PEOPLE, FACILITY_LAYOUT, facilityRect, grow, inRect, WELLS, type Rect } from '../scene/layout';
import { busStation } from './busStation';
import { BLOCK_B, DOORS_B, entranceHouses } from './entranceHouses';
import { guideStrip } from './guideStrip';
import { CROSSING, groundAt, MEDIAN_Y, PAVEMENT_Y, WALKS } from './thamrin';

const FLOOR = 0.8;
const { solid, glass, lamps } = entranceHouses();
const parts = solid.geometry();
const triangles = (g: BufferGeometry): number => g.index!.count / 3;
const LIFTS = (Object.keys(FACILITY_LAYOUT) as (keyof typeof FACILITY_LAYOUT)[]).filter((id) => FACILITY_LAYOUT[id].kind === 'lift' && FACILITY_LAYOUT[id].position[1] === CONCOURSE_Y);

/** The corners of every face that is not upright, as x, y, z. */
const faces = Array.from({ length: triangles(parts) }, (_, i) =>
  [0, 1, 2].map((k) => {
    const at = parts.index!.getX(i * 3 + k);
    return [parts.attributes.position!.getX(at), parts.attributes.position!.getY(at), parts.attributes.position!.getZ(at)] as const;
  }),
).filter(([a, b, c]) => Math.abs((b![0] - a![0]) * (c![2] - a![2]) - (c![0] - a![0]) * (b![2] - a![2])) > 1e-9);

/** At what heights a ray straight up through this place meets a house. */
function heights(x: number, z: number): number[] {
  return faces.flatMap(([a, b, c]) => {
    const [ux, uz, vx, vz] = [b![0] - a![0], b![2] - a![2], c![0] - a![0], c![2] - a![2]];
    const area = ux * vz - vx * uz;
    const v = ((x - a![0]) * vz - (z - a![2]) * vx) / area;
    const w = ((z - a![2]) * ux - (x - a![0]) * uz) / area;
    return v < 0 || w < 0 || v + w > 1 ? [] : [a![1] + (b![1] - a![1]) * v + (c![1] - a![1]) * w];
  });
}
const grid = ({ x: [x0, x1], z: [z0, z1] }: Rect, step = 0.5): [number, number][] => {
  const along = (from: number, to: number): number[] => {
    const n = Math.ceil((to - from) / step);
    return Array.from({ length: n + 1 }, (_, i) => from + 0.02 + ((to - from - 0.04) * i) / n);
  };
  return along(x0, x1).flatMap((x) => along(z0, z1).map((z): [number, number] => [x, z]));
};

type Place = readonly [x: number, y: number, z: number];
const mesh = new Mesh(parts, new MeshBasicMaterial());
/** What stands between two places. */
function between(from: Place, to: Place, ...more: Mesh[]): Place[] {
  const [start, way] = [new Vector3(...from), new Vector3(...to).sub(new Vector3(...from))];
  return new Raycaster(start, way.clone().normalize(), 0, way.length()).intersectObjects([mesh, ...more]).map(({ point }) => point.toArray());
}

/** From before the house to 1 m behind the top step, as people walk; at B through the door beside the stairwell and round that. */
const [wellA, escalatorB, stairB, wellC, wellD, wellE, wellF] = WELLS as readonly [Rect, Rect, Rect, Rect, Rect, Rect, Rect];
const middle = ([from, to]: readonly [number, number]): number => (from + to) / 2;
const north = ({ x, z }: Rect) => [[x[0] - 8, middle(z)], [x[0] + 1, middle(z)]] as const;
const south = ({ x, z }: Rect) => [[x[1] + 8, middle(z)], [x[1] - 1, middle(z)]] as const;
const round = ({ x, z }: Rect, door: readonly [number, number]) => [[middle(door), -22], [middle(door), z[0] - 1.5], [middle(x), z[0] - 1.5], [middle(x), z[0] + 1]] as const;
const WAYS: [string, readonly (readonly [x: number, z: number])[]][] = [
  ['A', north(wellA)],
  ['B to its escalator', round(escalatorB, DOORS_B[0])],
  ['B to its stair', round(stairB, DOORS_B[2])],
  ['C', north(wellC)],
  ['D', north(wellD)],
  ['E', south(wellE)],
  ['F', south(wellF)],
];

describe('the houses of the entrances', () => {
  const openings: [string, Rect][] = [...WELLS.map((well, i): [string, Rect] => [`the stairs of ${'ABBCDEF'[i]!} (${i})`, well]), ...LIFTS.map((id): [string, Rect] => [id, facilityRect(id)])];
  it.each(openings)('no rain falls into %s', (_, opening) => {
    expect(grid(opening).filter(([x, z]) => !heights(x, z).some((y) => y > 0.1))).toEqual([]);
  });

  it('nothing hangs into a stairwell or stands in it', () => {
    for (const [i, well] of WELLS.entries()) {
      const inside: Rect = { x: [well.x[0] + 0.05, well.x[1] - 0.05], z: [well.z[0] + 0.05, well.z[1] - 0.05] };
      expect(grid(inside, 1).filter(([x, z]) => heights(x, z).some((y) => y < 0.1)), `${i}`).toEqual([]);
    }
  });

  it.each(WAYS)('people can walk in at %s and down', (_, way) => {
    // A hand rail has bars at 0.55 and 0.95 m.
    for (const up of [0.55, 0.95, 1.6]) way.slice(1).forEach(([x, z], i) => expect(between([way[i]![0], FLOOR + up, way[i]![1]], [x, FLOOR + up, z]), `${up}`).toEqual([]));
    const [x, z] = way.at(-1)!;
    expect(heights(x, z).filter((y) => y < FLOOR + 2.2)).toEqual([]);
  });

  it('B is one house, 16 m wide like the real one, and behind none of its three doors one steps into a stairwell', () => {
    expect(BLOCK_B.x[1] - BLOCK_B.x[0]).toBeCloseTo(16.2);
    for (const well of [escalatorB, stairB]) {
      expect(containsRect(BLOCK_B as unknown as Rect, grow(well, 1)), `${well.x}`).toBe(true);
      for (const door of DOORS_B) expect(door[1] < well.x[0] - 0.2 || door[0] > well.x[1] + 0.2, `${door} ${well.x}`).toBe(true);
    }
    for (const door of DOORS_B) expect(door[1] - door[0], `${door}`).toBeGreaterThan(2.4);
  });

  it('the walls of B stand on the ground, also where the pavement has ended', () => {
    const { x: [x0, x1], z: [back, front] } = BLOCK_B;
    const under = (from: Place, to: Place): number => between(from, to).length;
    for (let z = back + 0.5; z < front - 0.6; z += 1) for (const [x, out] of [[x0, -1], [x1, 1]] as const) {
      const y = groundAt(x + out * 0.1, z) + 0.05;
      expect(under([x + out, y, z], [x - out, y, z]), `${x} ${z}`).toBeGreaterThan(0);
    }
    for (let x = x0 + 0.5; x < x1; x += 1) expect(under([x, groundAt(x, back - 0.4) + 0.05, back - 1.3], [x, groundAt(x, back - 0.4) + 0.05, back + 0.5]), `${x}`).toBeGreaterThan(0);
  });

  describe('the bicycle rack of A and the bicycle in it', () => {
    const { position, color } = parts.attributes;
    const corner = (i: number): Vector3 => new Vector3().fromBufferAttribute(position!, i);
    // Nothing else of the houses stands on this pavement south of Entrance A.
    const there = Array.from({ length: parts.index!.count }, (_, i) => parts.index!.getX(i)).filter((i) => position!.getX(i) < -171 && position!.getX(i) > -215 && position!.getZ(i) < -15);
    const points = there.map(corner);
    const { min, max } = new Box3().setFromPoints(points);

    it('stand in the middle of the pavement between the crossing and the people before the steps, 0.6 m clear of the strip for blind people', () => {
      // The paint of the crossing reaches 2.5 m from its middle.
      expect([min.x > CROSSING.x + 2.5, max.x < -177, min.z > WALKS[0] + 2, min.y > PAVEMENT_Y - 0.01]).toEqual([true, true, true, true]);
      expect(ENTRANCE_PEOPLE.filter(({ position: [x, , z] }) => inRect({ x: [min.x, max.x], z: [min.z, max.z] }, x, z, -2 * FIGURE_RADIUS))).toEqual([]);
      const beside = guideStrip().filter(({ x, z }) => z[1] < 0 && x[1] > min.x && x[0] < max.x);
      expect(beside, 'the strip goes straight past them').toHaveLength(1);
      expect(beside[0]!.z[1] - beside[0]!.z[0]).toBeLessThan(0.31);
      expect(beside[0]!.z[0] - max.z).toBeGreaterThan(0.6);
    });

    it('the tube of the rack shows no corner: it turns by 22 degrees at most from piece to piece', () => {
      const blue = Array.from({ length: position!.count }, (_, i) => i).filter((i) => new Color().fromBufferAttribute(color!, i).getHexString() === '27365f' && inRect({ x: [min.x, max.x], z: [min.z, max.z] }, position!.getX(i), position!.getZ(i)));
      // Rings of six sides, whose first corner is there twice.
      const middles = Array.from({ length: blue.length / 7 }, (_, n) => blue.slice(n * 7, n * 7 + 6).reduce((sum, i) => sum.add(corner(i)), new Vector3()).divideScalar(6));
      const ways = middles.slice(1).map((m, n) => m.clone().sub(middles[n]!));
      expect(middles[0]!.distanceTo(middles.at(-1)!), 'from the hub of one wheel to that of the other').toBeCloseTo(4.46);
      expect(Math.max(...ways.slice(1).map((way, n) => MathUtils.radToDeg(way.angleTo(ways[n]!))))).toBeLessThan(22);
    });

    it('the bicycle goes through no tube of the rack', () => {
      const of = (...colors: string[]): number[] => there.filter((i) => colors.includes(`#${new Color().fromBufferAttribute(color!, i).getHexString()}`.toUpperCase()));
      const rack = of('#27365F', '#DADBD7');
      const tubes = new Mesh(new BufferGeometry().setFromPoints(rack.map(corner)), new MeshBasicMaterial({ side: DoubleSide }));
      const bicycle = points.filter((_, i) => !rack.includes(there[i]!));
      expect([rack.length, bicycle.length].map((n) => n > 1000)).toEqual([true, true]);
      const through = bicycle.filter((from, i) => {
        const way = bicycle[i % 3 === 2 ? i - 2 : i + 1]!.clone().sub(from);
        return new Raycaster(from, way.clone().normalize(), 0, way.length()).intersectObject(tubes).length > 0;
      });
      expect(through.map((p) => p.toArray().map((v) => v.toFixed(2)).join(' '))).toEqual([]);
    });

    // What the page lays over the picture from below, in CSS pixels: the strip with the trains, or the sheet of a phone, which lifts the picture by half its height.
    it.each([[1920, 1080, 898, 0], [1440, 900, 741, 0], [1366, 650, 504, 0], [1280, 720, 574, 0], [1024, 768, 622, 0], [768, 1024, 849, 0], [412, 915, 625, 129], [390, 844, 554, 129], [360, 640, 350, 128]])('stand whole at the left in front in the start view of %i x %i px, over what covers it from %i px on, and hide neither the way in nor the people', (width, height, covered, lift) => {
      const { eye, target } = presetPose(START_VIEW, isPortrait(width, height));
      const camera = new PerspectiveCamera(fovFor(width, height), width / height, 0.1, 100);
      camera.position.set(...eye);
      camera.lookAt(...target);
      camera.setViewOffset(width, height, 0, lift, width, height);
      camera.updateMatrixWorld();
      const seen = new Box3().setFromPoints(points.map(({ x, y, z }) => new Vector3(x, GROUND_Y + y, z).project(camera)).map(({ x, y }) => new Vector3(((1 + x) * width) / 2, ((1 - y) * height) / 2, 0)));
      expect(seen.max.y).toBeLessThan(covered);
      expect(seen.max.x).toBeLessThan(width / 2);
      // Beside the toolbar, also when the open panel moves the picture to the left.
      expect(seen.min.x).toBeGreaterThan(width < 600 ? 0 : width < 1200 ? 58 : 58 + 175);
      const from: Place = [eye[0], eye[1] - GROUND_Y, eye[2]];
      const things = [
        ...ENTRANCE_PEOPLE.flatMap(({ position: [x, y, z] }) => [0.1, 0.9, 1.7].map((up): Place => [x, y - GROUND_Y + up, z])),
        ...[-24.2, -22.4, -20.6].flatMap((z) => [0.1, 2].map((up): Place => [wellA.x[0] - 1, FLOOR + up, z])),
      ];
      expect(things.filter((to) => between(from, to).some(([x]) => x < max.x))).toEqual([]);
      // On an upright phone the floor switch lies in the upper right corner.
      const wayIn = [-24.4, -23.4, -22.4, -21.4, -20.4].flatMap((z) => [0.1, 0.9, 1.7, 2.5].map((up) => new Vector3(wellA.x[0] - 1, GROUND_Y + FLOOR + up, z).project(camera)));
      expect(isPortrait(width, height) ? wayIn.filter(({ x, y }) => ((1 + x) * width) / 2 > width - 124 && ((1 - y) * height) / 2 < 242) : []).toEqual([]);
    });
  });

  it('a wheelchair can roll up the ramp of B, straight to the door of the lift', () => {
    const { x, z: [, door] } = facilityRect('LFT-3');
    const front = BLOCK_B.z[1];
    for (const side of [-0.45, 0.45]) for (const up of [0.2, 0.55, 0.95]) {
      const at = middle(x) + side;
      expect(between([at, PAVEMENT_Y + up, front + 0.3], [at, FLOOR + up, front - 5.6]), `${up}`).toEqual([]);
      expect(between([at, FLOOR + up, front - 5.6], [at, FLOOR + up, door + 0.05]), `${up}`).toEqual([]);
    }
  });

  it.each([
    ['A', -166.5, -22.4],
    ['C', -153, 0.55],
    ['D', -86.9, 21.7],
    ['E', -1.7, 22.2],
    ['F', 66.5, 20.3],
    ['B at its escalator', 27.8, -48.5],
    ['B at its stair', 34.1, -48.5],
    ['B at its lift', 30.4, -31],
    ['the lift between D and E', -36.6, 21.6],
  ])('people stand on the floor of %s, with room over their heads', (_, x, z) => {
    const [under, over] = [heights(x, z).filter((y) => y < FLOOR + 0.1), heights(x, z).filter((y) => y > FLOOR + 0.1)];
    expect(Math.max(...under)).toBeCloseTo(FLOOR, 1);
    expect(Math.min(...over)).toBeGreaterThan(FLOOR + 2.3);
  });

  it('the canopy of the lift between D and E is as wide as its tower and hangs high over the way in', () => {
    const { x: [, door], z } = facilityRect('LFT-2');
    const panes = new Mesh(glass.geometry(), mesh.material);
    for (const [x, at] of grid({ x: [door + 0.5, door + 2.7], z: [middle(z) - 1.9, middle(z) + 1.9] })) {
      const [first] = between([x, FLOOR + 1.3, at], [x, FLOOR + 9, at], panes);
      expect(first?.[1], `${x} ${at}`).toBeGreaterThan(PAVEMENT_Y + 3.7);
      expect(first?.[1], `${x} ${at}`).toBeLessThan(PAVEMENT_Y + 4.6);
    }
    // Its strip lamp hangs free, under the arm in the middle too.
    const under = [-0.6, -0.02, 0.02, 0.6].map((off) => between([door + 1.44, FLOOR + 1.3, middle(z) + off], [door + 1.44, FLOOR + 9, middle(z) + off])[0]?.[1]);
    expect(Math.max(...under.map((y) => Math.abs(y! - under[0]!))), under.join(' ')).toBeLessThan(0.01);
  });

  it('the floor of the bus station goes on to the top step of C', () => {
    const station = new Mesh(busStation(MEDIAN_Y).solid.geometry(), mesh.material);
    const floor = (x: number, z: number): number | undefined => between([x, FLOOR + 1, z], [x, FLOOR - 1, z], station)[0]?.[1];
    const way = Array.from({ length: 48 }, (_, i) => wellC.x[0] - 0.05 - i / 4);
    expect(way.filter((x) => [-0.4, 1.3].some((z) => Math.abs((floor(x, z) ?? -1) - FLOOR) > 0.02))).toEqual([]);
  });

  it('keeps clear of the lanes and lights only floors', () => {
    const { position } = parts.attributes;
    for (let i = 0; i < position!.count; i++) {
      const [x, z] = [position!.getX(i), position!.getZ(i)];
      const onRoad = Math.abs(groundAt(x, z) - 0.2) < 1e-6;
      expect(onRoad && position!.getY(i) < 4.2, `${x.toFixed(2)} ${z.toFixed(2)}`).toBe(false);
    }
    for (const [x, y, z] of lamps) expect(Math.min(...heights(x, z).map((h) => Math.abs(h - y))), `${x} ${z}`).toBeLessThan(0.03);
  });

  it('is light enough', () => {
    expect(triangles(parts) + triangles(glass.geometry())).toBeLessThanOrEqual(10_300);
  });
});
