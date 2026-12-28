import { Line3, MathUtils, Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import type { Platform } from '../contracts/types';
import type { StationFacilityId as FacilityId } from '../assets/facilityIds';
import { CROWD_IDS } from '../assets/manifest';
import { fovFor } from '../camera/fov';
import { approach, presetPose, PRESETS, START_VIEW, type PresetId } from '../camera/presets';
import {
  AMBIENT_FOOTPRINT,
  BUS_GATES,
  CONCOURSE_OBSTACLES,
  CONCOURSE_Y,
  ENTRANCE_PEOPLE,
  FACILITY_BOXES,
  FACILITY_LAYOUT,
  PLATFORM_OBSTACLES,
  PLATFORM_Y,
  SECURITY_CHECKS,
  SIDE_EXIT_RECT,
  STAIR_GROUPS,
  STREET_Y,
  WHEELCHAIRS,
  WHEELCHAIR_RECTS,
  containsRect,
  facilityRect,
  flightFoot,
  footprint,
  inRect,
  overlaps,
  type Rect,
} from '../scene/layout';
import {
  CHANGE_MS,
  CONCOURSE_CROWD,
  CONCOURSE_WALKABLE,
  CROWD_FULL,
  CROWD_LOD_M,
  CROWD_MAX,
  FIGURE_RADIUS,
  concourseSlots,
  crowdLod,
  crowdLook,
  crowdMarkerCount,
  crowdSlots,
  duringChange,
  nextChange,
  type Change,
} from './crowdMath';

const p = (waiting: number, occupancy: number): Platform =>
  ({ track: 1, waiting, occupancy, crowd_level: 'normal' }) as Platform;

describe('crowdMarkerCount', () => {
  it('uses the larger of waiting and occupancy x CROWD_FULL, capped', () => {
    expect(CROWD_MAX).toBe(600);
    expect(CROWD_FULL).toBe(150);
    expect(crowdMarkerCount(p(50, 0.5))).toBe(75);
    expect(crowdMarkerCount(p(500, 1))).toBe(500);
    expect(crowdMarkerCount(p(12, 1))).toBe(150);
    expect(crowdMarkerCount(p(0, 0))).toBe(0);
    expect(crowdMarkerCount(p(900, 1))).toBe(600);
  });
});

describe('a platform between two counts', () => {
  /** Who stands there, who comes or goes, and how strongly one sees these, `ms` after the last of the counts: each is [when it came, how many]. */
  const at = (counts: readonly (readonly [ms: number, count: number])[], ms: number, softly = true): ReturnType<typeof duringChange> => {
    let change: Change = { from: 10, to: 10, since: -Infinity };
    // As the frames see it: every 20 ms, with the count of that moment.
    for (let now = 0; now <= ms; now += 20) change = nextChange(change, counts.filter(([from]) => from <= now).at(-1)![1], now, softly);
    return duringChange(change, ms);
  };

  it('those who come are there after CHANGE_MS, little by little, and nobody else changes', () => {
    expect(at([[0, 12]], 0)).toEqual({ stay: 10, drawn: 12, there: 0 });
    expect(at([[0, 12]], CHANGE_MS / 4)).toEqual({ stay: 10, drawn: 12, there: 0.25 });
    expect(at([[0, 12]], CHANGE_MS)).toMatchObject({ stay: 12, drawn: 12 });
  });

  it('those who go are the last of the places, and go the same way', () => {
    expect(at([[0, 7]], 0)).toEqual({ stay: 7, drawn: 10, there: 1 });
    expect(at([[0, 7]], CHANGE_MS / 4)).toEqual({ stay: 7, drawn: 10, there: 0.75 });
    expect(at([[0, 7]], CHANGE_MS)).toMatchObject({ stay: 7, drawn: 7 });
  });

  it('a count that comes in between waits, and then the latest one counts', () => {
    const counts = [[0, 12], [100, 15], [200, 11]] as const;
    expect(at(counts, 200)).toEqual({ stay: 10, drawn: 12, there: 0.5 });
    expect(at(counts, CHANGE_MS)).toEqual({ stay: 11, drawn: 12, there: 1 });
    expect(at(counts, 2 * CHANGE_MS)).toMatchObject({ stay: 11, drawn: 11 });
  });

  it('at once, also in the middle of a change', () => {
    expect(at([[0, 300]], 0, false)).toMatchObject({ stay: 300, drawn: 300 });
    const half = nextChange({ from: 10, to: 10, since: -Infinity }, 12, 0, true);
    expect(duringChange(nextChange(half, 12, 100, false), 100)).toMatchObject({ stay: 12, drawn: 12 });
    const others = nextChange(half, 4, 100, false);
    expect(duringChange(others, 100)).toMatchObject({ stay: 4, drawn: 4 });
    expect(duringChange(nextChange(others, 6, 120, true), 120), 'nothing to wait for').toEqual({ stay: 4, drawn: 6, there: 0 });
  });

  it('is the same object while nothing changes, so that the figures are not sorted anew', () => {
    const rest = { from: 10, to: 10, since: 0 };
    expect(nextChange(rest, 10, 5000, true)).toBe(rest);
    const half = nextChange(rest, 12, 5000, true);
    expect(nextChange(half, 12, 5000 + CHANGE_MS / 2, true)).toBe(half);
  });
});

describe('crowdSlots', () => {
  it('is deterministic and inside the platform bounds on each side', () => {
    for (const track of [1, 2] as const) {
      const a = crowdSlots(track);
      expect(a.length).toBe(CROWD_MAX * 2);
      expect(Array.from(crowdSlots(track))).toEqual(Array.from(a));
      for (let i = 0; i < CROWD_MAX; i++) {
        const x = a[i * 2]!;
        const z = a[i * 2 + 1]!;
        expect(x).toBeGreaterThanOrEqual(-60);
        expect(x).toBeLessThanOrEqual(60);
        expect(Math.abs(z)).toBeGreaterThanOrEqual(0.95);
        expect(Math.abs(z), 'behind the yellow line at 4.35, as far as from an obstacle').toBeLessThanOrEqual(4);
        expect(Math.sign(z)).toBe(track === 1 ? -1 : 1);
      }
    }
  });

  it.each([1, 2] as const)('track %i: everybody has a place of his own, and room for his arms while no more are there than fill the platform', (track) => {
    const a = crowdSlots(track);
    const least = (count: number): number => {
      let nearest = Infinity;
      for (let i = 0; i < count; i++) for (let j = 0; j < i; j++) nearest = Math.min(nearest, Math.hypot(a[i * 2]! - a[j * 2]!, a[i * 2 + 1]! - a[j * 2 + 1]!));
      return nearest;
    };
    expect(least(CROWD_MAX), 'owner, batch A7.10').toBeGreaterThanOrEqual(0.45);
    expect(least(CROWD_FULL)).toBeGreaterThan(2 * FIGURE_RADIUS - 1e-5);
  });

  it('spreads the first 50 slots along the platform', () => {
    const a = crowdSlots(1);
    const xs = Array.from({ length: 50 }, (_, i) => a[i * 2]!);
    expect(Math.max(...xs) - Math.min(...xs)).toBeGreaterThanOrEqual(80);
  });

  it.each([1, 2] as const)('track %i: as many people beside the stairs and lifts, where the free floor is narrow, as on the open ends', (track) => {
    const xs = Array.from({ length: CROWD_FULL }, (_, i) => crowdSlots(track)[i * 2]!);
    expect(xs.filter((x) => Math.abs(x) < 30).length / CROWD_FULL).toBeGreaterThan(0.45);
  });
});

const wheelchairsOn = (floorY: number): Rect[] => WHEELCHAIR_RECTS.filter((_, i) => WHEELCHAIRS[i]!.position[1] === floorY);

/** Index of the first rect that a figure at (x, z) stands in (expanded by FIGURE_RADIUS), or -1. */
function hit(rects: readonly Rect[], x: number, z: number): number {
  return rects.findIndex((r) => inRect(r, x, z, -FIGURE_RADIUS));
}

describe('crowd slots stand clear (review focus 3)', () => {
  it('platform: every slot outside every obstacle and wheelchair, inside its half', () => {
    expect(wheelchairsOn(PLATFORM_Y)).toHaveLength(2);
    for (const track of [1, 2] as const) {
      const a = crowdSlots(track);
      for (let i = 0; i < CROWD_MAX; i++) {
        const x = a[i * 2]!;
        const z = a[i * 2 + 1]!;
        expect(hit(PLATFORM_OBSTACLES, x, z), `slot ${i} at ${x}, ${z}`).toBe(-1);
        expect(hit(wheelchairsOn(PLATFORM_Y), x, z), `slot ${i} at ${x}, ${z}`).toBe(-1);
        expect(hit(STAIR_GROUPS.map((r, group): Rect => ({ x: group < 2 ? [r.x[0] - 4.5, r.x[0]] : [r.x[1], r.x[1] + 4.5], z: r.z })), x, z), `slot ${i} at ${x}, ${z} before a stair`).toBe(-1);
      }
    }
  });

  it('platform: nobody near a camera reaches into its picture, not even with a shoulder', () => {
    const slots = ([1, 2] as const).map((track) => crowdSlots(track)).flatMap((a) => Array.from({ length: CROWD_MAX }, (_, i) => a.slice(i * 2, i * 2 + 2)));
    for (const id of Object.keys(PRESETS) as PresetId[]) for (const [width, height] of [[1440, 900], [390, 844]] as const) {
      const { eye, target } = presetPose(id, height > width);
      if (eye[1] >= CONCOURSE_Y) continue;
      const half = Math.atan(Math.tan(MathUtils.degToRad(fovFor(width, height) / 2)) * (width / height)), ahead = Math.atan2(target[2] - eye[2], target[0] - eye[0]);
      for (const [x, z] of slots) {
        const away = Math.hypot(x! - eye[0], z! - eye[2]);
        if (away > 3) continue;
        const turn = Math.atan2(z! - eye[2], x! - eye[0]) - ahead, beside = Math.abs(Math.atan2(Math.sin(turn), Math.cos(turn)));
        expect(beside - Math.asin(Math.min(1, 0.3 / away)), `${id} ${width}: ${x!.toFixed(1)}, ${z!.toFixed(1)}, ${away.toFixed(1)} m away`).toBeGreaterThan(half);
      }
    }
  });

  it('concourse: exactly CONCOURSE_CROWD slots, walkable, 0.5 m off the walls, clear of obstacles and each other', () => {
    const a = concourseSlots();
    expect(CONCOURSE_CROWD).toBe(120);
    expect(a.length).toBe(CONCOURSE_CROWD * 2);
    expect(Array.from(concourseSlots())).toEqual(Array.from(a));
    for (let i = 0; i < CONCOURSE_CROWD; i++) {
      const x = a[i * 2]!;
      const z = a[i * 2 + 1]!;
      expect(CONCOURSE_WALKABLE.some((r) => inRect(r, x, z, 0.5)), `slot ${i} at ${x}, ${z}`).toBe(true);
      expect(hit(CONCOURSE_OBSTACLES, x, z), `slot ${i} at ${x}, ${z}`).toBe(-1);
      expect(hit(wheelchairsOn(CONCOURSE_Y), x, z), `slot ${i} at ${x}, ${z}`).toBe(-1);
      for (let j = 0; j < i; j++) expect(Math.hypot(a[j * 2]! - x, a[j * 2 + 1]! - z)).toBeGreaterThanOrEqual(0.7);
    }
  });

  it('wheelchairs: six clear 0.73 × 1.15 m footprints on a walkable floor', () => {
    expect(WHEELCHAIRS).toHaveLength(6);
    const platformHalves: Rect[] = [
      { x: [-62.5, 62.5], z: [-5, 0] },
      { x: [-62.5, 62.5], z: [0, 5] },
    ];
    const rects = WHEELCHAIRS.map((p) => footprint(p.position[0], p.position[2], AMBIENT_FOOTPRINT['crowd-wheelchair'], p.yaw));
    rects.forEach((r, i) => {
      const onConcourse = WHEELCHAIRS[i]!.position[1] === CONCOURSE_Y;
      const obstacles = onConcourse ? CONCOURSE_OBSTACLES : PLATFORM_OBSTACLES;
      const floor = onConcourse ? CONCOURSE_WALKABLE : platformHalves;
      expect(obstacles.filter((o) => overlaps(o, r)), `wheelchair ${i}`).toEqual([]);
      expect(rects.filter((o, j) => j !== i && overlaps(o, r)), `wheelchair ${i}`).toEqual([]);
      expect(floor.some((f) => containsRect(f, r)), `wheelchair ${i}`).toBe(true);
    });
  });
});

describe('crowdLod', () => {
  it('steps down at the LOD distances', () => {
    expect(crowdLod(0)).toBe(0);
    expect(crowdLod(CROWD_LOD_M[0] - 0.01)).toBe(0);
    expect(crowdLod(CROWD_LOD_M[0])).toBe(1);
    expect(crowdLod(CROWD_LOD_M[1])).toBe(2);
    expect(crowdLod(500)).toBe(2);
  });
});

describe('crowdLook', () => {
  it('is deterministic, uses every variant and keeps yaw and scale within the jitter', () => {
    const a = crowdLook(1, 4, crowdSlots(1));
    expect(crowdLook(1, 4, crowdSlots(1))).toEqual(a);
    expect(new Set(a.variant)).toEqual(new Set([0, 1, 2, 3]));
    for (let i = 0; i < CROWD_MAX; i++) {
      expect(Math.abs(a.yaw[i]! - Math.PI)).toBeLessThanOrEqual(0.4 + 1e-6);
      expect(Math.abs(a.scale[i]! - 1)).toBeLessThanOrEqual(0.06 + 1e-6);
    }
    expect(Math.abs(crowdLook(2, 4, crowdSlots(2)).yaw[0]!)).toBeLessThanOrEqual(0.4 + 1e-6);
  });

  it.each([[1, 11, 15], [2, 12, 16]] as const)('puts nobody within 2 m of his double when 80 people wait at track %i, and each figure is there %i to %i times', (track, least, most) => {
    const slots = crowdSlots(track);
    const { variant } = crowdLook(track, CROWD_IDS.length, slots);
    CROWD_IDS.forEach((id, figure) => {
      const same = Array.from({ length: 80 }, (_, i) => i).filter((i) => variant[i] === figure);
      expect(same.length, id).toBeGreaterThanOrEqual(least);
      expect(same.length, id).toBeLessThanOrEqual(most);
      for (const i of same) for (const j of same) if (j < i) expect(Math.hypot(slots[i * 2]! - slots[j * 2]!, slots[i * 2 + 1]! - slots[j * 2 + 1]!), `${id} at ${i} and ${j}`).toBeGreaterThan(2);
    });
  });
});

describe('side exit', () => {
  it('nobody stands in its lanes, nor within 1.5 m of either end, where people walk out', () => {
    const { x, z } = SIDE_EXIT_RECT;
    const a = concourseSlots();
    for (let i = 0; i < a.length / 2; i++) expect(inRect({ x, z: [z[0] - 1.5, z[1] + 1.5] }, a[i * 2]!, a[i * 2 + 1]!, -FIGURE_RADIUS), `slot ${i} at ${a[i * 2]}, ${a[i * 2 + 1]}`).toBe(false);
  });
});

describe('escalator and stair exits', () => {
  it.each(['ESC-C1', 'ESC-C2', 'ESC-C3', 'ESC-C4', 'STR-C1', 'STR-C2', 'STR-C3', 'STR-C4', 'ESC-P1', 'ESC-P2', 'STR-P1', 'STR-P3'] as const)(
    '%s: no concourse figure within 2.5 m beyond either long end',
    (id) => {
      const { centre, size } = FACILITY_BOXES[id];
      const alongX = size[0] >= size[2];
      const a = concourseSlots();
      for (let i = 0; i < a.length / 2; i++) {
        const dx = Math.abs(a[i * 2]! - centre[0]) - size[0] / 2;
        const dz = Math.abs(a[i * 2 + 1]! - centre[2]) - size[2] / 2;
        const [along, across] = alongX ? [dx, dz] : [dz, dx];
        expect(along < 2.5 && across < 0, `${id} slot ${i}`).toBe(false);
      }
    },
  );
});

describe('the floor people need to step on and off, and to walk through', () => {
  /** 1.5 m of floor before the head and the foot of every escalator and stair, and the lanes of all gates (owner, platform batch A8). */
  const free: { name: string; y: number; rect: Rect }[] = [
    ...(Object.keys(FACILITY_LAYOUT) as FacilityId[]).flatMap((id) => {
      const foot = flightFoot(id);
      if (!foot) return FACILITY_LAYOUT[id].kind === 'gate' ? [{ name: id, y: CONCOURSE_Y, rect: facilityRect(id) }] : [];
      const { centre, size } = FACILITY_BOXES[id];
      return [1, -1].map((end) => {
        const [x, y, z] = foot.map((f, i) => centre[i]! + end * f) as [number, number, number];
        const [dx, dz] = [Math.sign(Math.round(end * foot[0])), Math.sign(Math.round(end * foot[2]))];
        return { name: `${id} ${end > 0 ? 'foot' : 'head'}`, y, rect: footprint(x + dx * 0.75, z + dz * 0.75, [dx ? 1.5 : size[0], dz ? 1.5 : size[2]]) };
      });
    }),
    // The stair of Entrance C has no ID.
    { name: 'stair C foot', y: CONCOURSE_Y, rect: { x: [-131.2, -129.7], z: [-0.65, 1.75] } },
    { name: 'stair C head', y: STREET_Y, rect: { x: [-154.3, -152.8], z: [-0.65, 1.75] } },
    { name: 'bus gates', y: CONCOURSE_Y, rect: BUS_GATES },
    { name: 'side exit', y: CONCOURSE_Y, rect: SIDE_EXIT_RECT },
  ];
  const slots = (name: string, y: number, a: Float32Array) => Array.from({ length: a.length / 2 }, (_, i) => ({ name: `${name} ${i}`, at: [a[i * 2]!, y, a[i * 2 + 1]!] as const }));
  const everybody = [
    ...slots('platform 1', PLATFORM_Y, crowdSlots(1)),
    ...slots('platform 2', PLATFORM_Y, crowdSlots(2)),
    ...slots('concourse', CONCOURSE_Y, concourseSlots()),
    ...WHEELCHAIRS.map(({ position }, i) => ({ name: `wheelchair ${i}`, at: position })),
    ...SECURITY_CHECKS.flatMap(({ people }) => people.map(({ figure, position }) => ({ name: `${figure} at the check`, at: position }))),
    ...ENTRANCE_PEOPLE.map(({ position }, i) => ({ name: `Entrance A ${i}`, at: position })),
  ];

  it('nobody stands there, on any floor or on the street', () => {
    expect(free).toHaveLength(2 * 13 + 2 + 2 + 2);
    expect(everybody).toHaveLength(2 * CROWD_MAX + CONCOURSE_CROWD + 6 + 8 + 17);
    const inTheWay = everybody.flatMap(({ name, at: [x, y, z] }) =>
      free.filter((f) => Math.abs(f.y - y) < 1 && inRect(f.rect, x, z, -FIGURE_RADIUS)).map((f) => `${name} at ${x}, ${z}: ${f.name}`));
    expect(inTheWay).toEqual([]);
  });
});

describe('people at Entrance A', () => {
  const at = ENTRANCE_PEOPLE.map((p) => p.position);

  it('stand on the pavement, the two treads or the threshold, at its height', () => {
    expect(at.length).toBeGreaterThanOrEqual(12);
    expect(at.length).toBeLessThanOrEqual(18);
    for (const [x, y, z] of at) {
      // The threshold ends at x −168.8 (z −24.86 to −19.86); a tread is 0.35 m deep and 0.15 m high.
      const over = z > -24.86 && z < -19.86;
      const tread = Math.ceil((-168.8 - x) / 0.35);
      expect(y, `${x}, ${z}`).toBeCloseTo(over && x > -169.5 ? 18 - 0.15 * Math.max(0, tread) : 17.55, 6);
      // Between the cycle lane and the hedge of the mall.
      expect(inRect({ x: [-180.8, -127.8], z: [-27, -18.4] }, x, z, FIGURE_RADIUS), `${x}, ${z}: on the pavement`).toBe(true);
    }
  });

  it('are clear of each other, the walls, the handrails, the hedges and the stairs', () => {
    const rects: Rect[] = [
      // Glass walls and corner posts, then the handrails of the steps just inside them.
      { x: [-169.5, -142.3], z: [-20.2, -19.76] },
      { x: [-169.5, -142.3], z: [-24.96, -24.5] },
      { x: [-167.3, -141.8], z: [-26.6, -25.6] },
      { x: [-164.3, -142.7], z: [-24.46, -20.26] },
    ];
    at.forEach(([x, , z], i) => {
      for (const r of rects) expect(inRect(r, x, z, -0.25), `${x}, ${z}`).toBe(false);
      for (const [ox, , oz] of at.slice(i + 1)) expect(Math.hypot(ox - x, oz - z)).toBeGreaterThanOrEqual(2 * FIGURE_RADIUS);
    });
  });

  it('keep off the first flight, on desktop and on an upright phone', () => {
    for (const portrait of [false, true]) {
      const pose = presetPose(START_VIEW, portrait);
      const from = new Vector3(...approach(pose).eye);
      const path = new Line3(from, new Vector3(...pose.eye));
      for (const [x, y, z] of at) {
        const head = new Vector3(x, y + 1.7, z);
        expect(path.closestPointToPoint(head, true, new Vector3()).distanceTo(head)).toBeGreaterThan(3);
      }
    }
  });
});
