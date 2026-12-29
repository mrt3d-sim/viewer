import { describe, expect, it } from 'vitest';
import { PRESETS, presetPose, type PresetId } from '../camera/presets';
import { Obstacles } from '../obstacles/obstacles';
import { stationObstacles } from '../obstacles/stationObstacles';
import { streetObstacles } from '../obstacles/streetObstacles';
import { GATE_LANES, openFor } from '../scene/gateLanes';
import { CONCOURSE_Y, ENTRANCE_PEOPLE, SECURITY_CHECKS, WHEELCHAIRS } from '../scene/layout';
import street from '../world/street.json';
import { createStreetObjects } from '../world/streetObjects';
import { concourseSlots } from './crowdMath';
import { CUT_M, JOURNEYS } from './journeys';
import { ROW, ROW_S, rowAt, walkOf } from './walk';

const now = async (): Promise<void> => {};
const WALKS = Object.entries(JOURNEYS).map(([name, journey]) => ({ name, ...journey, ...walkOf(journey.way) }));
/** All moments of a way, twice as many as it has rows: where somebody is and which way he looks. */
const moments = (walk: (typeof WALKS)[number]): Float32Array[] => Array.from({ length: (walk.rows.length / ROW) * 2 - 1 }, (_, n) => rowAt(walk, (n * ROW_S) / 2, new Float32Array(ROW)));
const place = ([x, y, z]: ArrayLike<number> & Iterable<number>): string => [x, y, z].map((v) => v!.toFixed(2)).join(' ');

describe('those who walk along', async () => {
  const all = new Obstacles([...stationObstacles(), ...(await streetObstacles(street, (await createStreetObjects(street, false, now)).group, now))]);

  it.each(WALKS)('go through nothing, over the ground, and through a gate that stands open for them: $name', (walk) => {
    const lanes = new Map<string, number>();
    const faults = moments(walk).flatMap((at) => {
      const [x, y, z, dx, dz, , , , steep] = at as unknown as number[];
      lanes.clear();
      if (Math.abs(y! - CONCOURSE_Y) < 0.1) openFor(x!, z!, dx!, lanes);
      all.open.clear();
      for (const [name, open] of lanes) if (open === 1) all.open.add(name);
      const floor = all.ground(x!, z!, y! + 0.1);
      const hit = all.inTheWay(x!, Math.max(floor, y! - 0.25), z!);
      // On stairs the feet are now over, now under the line of the body. Off a kerb one steps from one moment to the next.
      const kerb = [-0.15, 0.15].some((by) => Math.abs(all.ground(x! + by * dx!, z! + by * dz!, y! + 0.1) - floor) > 0.1);
      return [...(Math.abs(floor - y!) > (steep ? 0.25 : kerb ? 0.15 : 0.03) ? [`floor at ${floor.toFixed(2)}`] : []), ...(hit ? [`in ${hit.name}`] : [])].map((what) => `${what}: ${place(at)}`);
    });
    all.open.clear();
    expect(faults).toEqual([]);
  });
});

/** Closer than this somebody who walks would brush past one who stands: half a metre from middle to middle, as the figures are 0.45 m wide with their arms. */
const STANDS_M = 0.5;

describe('the ways', () => {
  const slots = concourseSlots();
  const standing = [
    ...ENTRANCE_PEOPLE.map(({ position }) => position),
    ...SECURITY_CHECKS.flatMap(({ people }) => people.map(({ position }) => position)),
    ...Array.from({ length: slots.length / 2 }, (_, i) => [slots[2 * i]!, CONCOURSE_Y, slots[2 * i + 1]!] as const),
  ];
  const eyes = (Object.keys(PRESETS) as PresetId[]).flatMap((id) => [false, true].map((portrait) => ({ id, eye: presetPose(id, portrait).eye })));

  it.each(WALKS)('go round those who stand there, and round the eyes of all views: $name', (walk) => {
    const faults = moments(walk).flatMap((at) => {
      const [x, y, z] = at as unknown as [number, number, number];
      const near = standing.filter((one) => Math.abs(one[1] - y) < 1.9 && Math.hypot(one[0] - x, one[2] - z) < STANDS_M).map((one) => `somebody at ${place(one)}`);
      const chairs = WHEELCHAIRS.filter(({ position: p }) => Math.abs(p[1] - y) < 1.9 && Math.hypot(p[0] - x, p[2] - z) < 0.8).map(({ position }) => `a wheelchair at ${place(position)}`);
      // From over the heads one sees nobody's face fill the picture.
      const seen = eyes.filter(({ eye }) => eye[1] > y && eye[1] < y + 2.5 && Math.hypot(eye[0] - x, eye[2] - z) < (eye[1] > y + 2 ? 0.85 : 1)).map(({ id }) => `the eye of ${id}`);
      return [...near, ...chairs, ...seen].map((what) => `${what}: ${place(at)}`);
    });
    expect(faults).toEqual([]);
  });

  it('nobody spins round on his heel, or gets thin in a turn', () => {
    const faults = WALKS.flatMap((walk) =>
      moments(walk).flatMap(([x, y, z, dx, dz], n, all) => {
        const next = all[n + 1] ?? all[n]!;
        // In a tenth of a second.
        const turn = Math.acos(Math.min(1, dx! * next[3]! + dz! * next[4]!));
        return turn > 0.6 || Math.abs(Math.hypot(dx!, dz!) - 1) > 1e-3 ? [`${walk.name}: ${((turn * 180) / Math.PI).toFixed(0)} degrees at ${place([x!, y!, z!])}`] : [];
      }),
    );
    expect(faults).toEqual([]);
  });

  it('begin and end behind houses, at the far end of the pavement or on the stairs', () => {
    const seen = WALKS.flatMap(({ name, rows }) => [0, rows.length / ROW - 1].map((n) => ({ name, n, at: rows.subarray(n * ROW, n * ROW + 3) }))).filter(({ at: [x, y, z] }) => {
      const onStairs = Math.abs(y! - CUT_M) < 0.4;
      const behindHouses = x! < -275 && Math.abs(z!) > 90;
      return !onStairs && !behindHouses && x! < 99;
    });
    expect(seen).toEqual([]);
  });

  it('take whole times of the steps of an escalator, and keep everybody apart for ten minutes, however many of them walk', () => {
    for (const { every, first } of WALKS) for (const s of [every, first]) expect(s / 0.8).toBeCloseTo(Math.round(s / 0.8), 9);
    const near: string[] = [];
    let [least, most] = [Infinity, 0];
    for (let step = 0; step < 600 / ROW_S; step++) {
      // Everybody who is under way: where, and where 0.2 s later.
      const there = WALKS.flatMap(({ name, rows, every, first }) => {
        const [at, period] = [step - Math.round(first / ROW_S), Math.round(every / ROW_S)];
        const last = rows.length / ROW - 1;
        const list = [];
        for (let n = ((at % period) + period) % period; n < last; n += period) list.push({ name, x: rows[n * ROW]!, y: rows[n * ROW + 1]!, z: rows[n * ROW + 2]!, nx: rows[(n + 1) * ROW]!, nz: rows[(n + 1) * ROW + 2]! });
        return list;
      }).sort((a, b) => a.x - b.x);
      most = Math.max(most, there.length);
      there.forEach((a, i) => {
        for (let k = i + 1; k < there.length && there[k]!.x - a.x < 1.5; k++) {
          const b = there[k]!;
          if (Math.abs(a.y - b.y) > 1.9) continue;
          const [x, z] = [b.x - a.x, b.z - a.z];
          const [ux, uz] = [b.nx - a.nx - x, b.nz - a.nz - z];
          const s = Math.min(1, Math.max(0, -(x * ux + z * uz) / (ux * ux + uz * uz || 1)));
          const far = Math.hypot(x + ux * s, z + uz * s);
          least = Math.min(least, far);
          if (far < 0.6) near.push(`${a.name} and ${b.name}, ${far.toFixed(2)} m, at ${place([a.x, a.y, a.z])} (${(step * ROW_S).toFixed(1)} s)`);
        }
      });
    }
    expect(near.slice(0, 5)).toEqual([]);
    expect(most, 'and that is a crowd').toBeGreaterThan(200);
    expect(least).toBeLessThan(0.7);
  });

  it('lead through lanes that are there, in both directions at once', () => {
    const used = WALKS.flatMap((walk) => {
      const lanes = new Map<string, number>();
      let way = 0;
      for (const [x, y, z, dx] of moments(walk)) {
        if (Math.abs(y! - CONCOURSE_Y) > 0.1) continue;
        const before = lanes.size;
        openFor(x!, z!, dx!, lanes);
        if (lanes.size > before) way = Math.sign(dx!);
      }
      return [...lanes.keys()].map((name) => ({ name, way }));
    });
    expect(GATE_LANES).toHaveLength(16);
    // One lane for each way through the hall, and none that two of them share.
    expect(new Set(used.map(({ name }) => name)).size).toBe(used.length);
    expect(used).toHaveLength(WALKS.filter(({ needs }) => needs.some((id) => id.startsWith('GATE'))).length);
    for (const gate of ['GATE-1', 'GATE-2']) expect(new Set(used.filter(({ name }) => name.startsWith(gate)).map(({ way }) => way)).size).toBe(2);
  });
});
