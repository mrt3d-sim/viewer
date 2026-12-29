import { InstancedMesh, PerspectiveCamera, Vector3, type Object3D } from 'three';
import { describe, expect, it } from 'vitest';
import { POND } from './fountain';
import { birdsAt, flockAt, flyers, Hoppers, HOPPING, planeAt, singleAt } from './flyers';
import { LANDMARK_PARTS } from './landmarks';
import street from './street.json';
import { corners } from './worldGeometry';

const NOWHERE = new Vector3(0, 500, 0);
const inside = (x: number, z: number, ring: readonly { x: number; y: number }[]): boolean =>
  ring.reduce((odd, a, i) => {
    const b = ring[(i + 1) % ring.length]!;
    return a.y > -z !== b.y > -z && x < ((b.x - a.x) * (-z - a.y)) / (b.y - a.y) + a.x ? !odd : odd;
  }, false);
const walls = [...street.blocks.map(([top, ...ring]) => ({ top: top!, ring: corners(ring) })), ...LANDMARK_PARTS.map(({ top, outline }) => ({ top, ring: outline }))];
const free = ({ x, y, z }: Vector3): boolean => !walls.some(({ top, ring }) => y < top + 1 && [-1, 1].some((d) => inside(x + d, z, ring) || inside(x, z + d, ring)));

describe('birds', () => {
  const out = new Vector3();
  const before = new Vector3();

  it('a flock flies through no building, over all crowns, as fast as birds do and without a jump', () => {
    const wrong: string[] = [];
    for (const flock of [0, 1]) {
      for (const own of [[-1, -1, -1], [1, 1, 1], [0.3, -1, 1], [-0.6, 1, -1]] as const) {
        for (let t = 0; t < 400; t += 0.5) {
          flockAt(flock, own, t, before);
          const metres = flockAt(flock, own, t + 0.1, out).distanceTo(before);
          if (!free(before)) wrong.push(`${flock} in a wall at ${before.toArray().map(Math.round)}`);
          if (before.y < 15) wrong.push(`${flock} low at ${t}`);
          if (metres < 0.2 || metres > 2) wrong.push(`${flock} ${metres * 10} m/s at ${t}`);
        }
      }
    }
    expect(wrong).toEqual([]);
  });

  it('a single one crosses the street from crown to crown, high over everybody, and through no building', () => {
    for (const i of [0, 1, 2]) {
      let [east, west, flying] = [0, 0, 0];
      for (let t = 0; t < 200; t += 0.25) {
        if (!singleAt(i, t, out)) continue;
        flying++;
        expect(free(out), `${i} at ${t}`).toBe(true);
        expect(out.y, `${i} at ${t}`).toBeGreaterThan(5);
        if (out.z > 15) east++;
        if (out.z < -15) west++;
      }
      expect([east > 0, west > 0, flying < 700], 'it sits in a crown between two ways').toEqual([true, true, true]);
    }
  });

  it('those on the ground stay on the paving round the pond, hop a little, and fly up when somebody comes near', () => {
    const hoppers = new Hoppers(7);
    const away = ({ x, z }: Vector3): number => Math.hypot(x - POND.x, z - POND.z);
    const eye = new Vector3().copy(NOWHERE);
    for (let t = 0; t < 120; t += 0.05) {
      for (let i = 0; i < 7; i++) {
        const { flying } = hoppers.at(i, t, eye, out);
        if (flying) continue;
        expect(away(out)).toBeGreaterThan(HOPPING.r[0] - 0.01);
        expect(away(out)).toBeLessThan(HOPPING.r[1] + 0.01);
        expect(out.y).toBeLessThan(0.4);
      }
    }
    // All sit; then somebody stands beside the first one.
    let t = 130;
    while (hoppers.birds.some((_, i) => hoppers.at(i, t, eye, out).flying)) t += 0.1;
    hoppers.at(0, t, eye, out);
    eye.copy(out).setY(1.6);
    const near = hoppers.birds.map((_, i) => hoppers.at(i, t, NOWHERE, out).flying || Math.hypot(out.x - eye.x, out.z - eye.z) < 4);
    let high = 0;
    for (let s = 0; s < 12; s += 0.05) {
      hoppers.at(0, t + s, eye, out);
      high = Math.max(high, out.y);
      if (s === 0.4 || Math.abs(s - 0.4) < 0.01) expect(hoppers.birds.filter((_, i) => near[i] && !hoppers.at(i, t + s, eye, before).flying)).toEqual([]);
    }
    expect(high).toBeGreaterThan(1.5);
    expect(Math.hypot(out.x - eye.x, out.z - eye.z), 'and lands somewhere else').toBeGreaterThan(4.5);
    expect(hoppers.at(0, t + 400, NOWHERE, out).flying, 'after a pause it sits').toBe(false);
  });

  it('come after sunrise and are gone at night', () => {
    expect([0, 339, 720, 1071, 1200].map(birdsAt)).toEqual([0, 0, 1, 0, 0]);
  });
});

it('a plane comes every two to four minutes, far up, between south-east and north-west', () => {
  const out = new Vector3();
  const starts: number[] = [];
  let before: 1 | -1 | null = null;
  const ways = new Set<number>();
  for (let t = 0; t < 7200; t += 0.5) {
    const way = planeAt(t, out);
    if (way !== null && before === null) starts.push(t);
    if (way !== null) {
      ways.add(way);
      expect(out.y).toBeGreaterThan(1000);
      const next = new Vector3();
      if (planeAt(t + 1, next) !== null) {
        next.sub(out);
        expect(Math.atan2(-next.z * way, next.x * way), 'to the north-west, or back').toBeCloseTo(Math.PI / 4);
      }
    }
    before = way;
  }
  const gaps = starts.slice(1).map((t, i) => t - starts[i]!);
  expect(Math.min(...gaps)).toBeGreaterThanOrEqual(119);
  expect(Math.max(...gaps)).toBeLessThanOrEqual(241);
  expect(ways.size).toBe(2);
});

describe('what is drawn', () => {
  const camera = new PerspectiveCamera();
  camera.position.set(-190, 20, -20);
  camera.updateMatrixWorld();
  const shown = (made: ReturnType<typeof flyers>, seconds: number | null, minute: number, night: number): string[] => {
    made.move(seconds, minute, night, camera);
    return made.group.visible ? made.group.children.filter((o: Object3D) => o.visible).map((o) => o.name) : [];
  };

  it('birds and a plane by day, only the lamps of the plane at night, nothing for people who ask for less motion', () => {
    const made = flyers(false);
    // The first plane is in the sky then.
    expect(shown(made, 107, 720, 0)).toEqual(['birds', 'plane']);
    expect(shown(made, 107, 1200, 1)).toEqual(['birds', 'plane-lamps']);
    expect(shown(made, 112, 1200, 1), 'the birds go softly').toEqual(['plane-lamps']);
    expect(shown(made, null, 720, 0)).toEqual([]);
    made.dispose();
  });

  it('a phone has about half of the birds, and all of them fit in one draw', () => {
    const [desktop, phone] = [false, true].map((light) => (flyers(light).group.getObjectByName('birds') as InstancedMesh).count) as [number, number];
    expect(desktop).toBeGreaterThanOrEqual(8 + 8);
    expect(phone).toBeGreaterThanOrEqual(8);
    expect(phone / desktop).toBeLessThan(0.65);
  });
});
