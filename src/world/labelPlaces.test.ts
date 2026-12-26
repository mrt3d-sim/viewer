import { Box3, BoxGeometry, Frustum, Matrix4, PerspectiveCamera, Ray, Vector3, type BufferGeometry, type InstancedMesh } from 'three';
import { describe, expect, it } from 'vitest';
import { fovFor, isPortrait } from '../camera/fov';
import { ORBIT_MS, rotatePose } from '../camera/nudge';
import { presetPose, PRESETS, type PresetId } from '../camera/presets';
import { GROUND_Y } from '../scene/Ground';
import { busStation } from './busStation';
import { entranceHouses, HOUSE_HULLS } from './entranceHouses';
import { COLUMN, island, POND } from './fountain';
import { SHELTER_ROOF, SHELTER_SIGN } from './furniture';
import { NEAR_M } from './Labels';
import { hidden, labelHeight, labelLines, LABEL_PX, LABELS, placeLabels, type Place } from './labelPlaces';
import { LANDMARK_PARTS, LANDMARKS, landmarkGeometry } from './landmarks';
import { Solid } from './solid';
import street from './street.json';
import { createStreetObjects } from './streetObjects';
import { CROSSING, MEDIAN_Y, PAVEMENT_Y, ROAD, STOPS } from './thamrin';
import { blockGeometry } from './worldGeometry';

type Point = [number, number, number];

const DESKTOP: [number, number] = [1440, 900];
const PHONE: [number, number] = [390, 844];
const SIZES = LABELS.map(({ name }) => {
  const lines = labelLines(name);
  return [Math.max(...lines.map((line) => line.length)) * 7.5 + 16, labelHeight(lines)] as const;
});

const GROUND = new Matrix4().makeTranslation(0, GROUND_Y, 0);
const BLOCK = 'a plain block';
const HOUSE = 'the house of an entrance or a lift tower';
const STOP = 'the roof or the sign of a side stop';
/** What is drawn, each thing with the id of its name, in pieces of 40 triangles: a ray asks only those whose box it meets. */
const DRAWN = (() => {
  const houses = entranceHouses();
  const station = busStation(MEDIAN_Y);
  const pond = new Solid();
  island(pond);
  const all: [owner: string, BufferGeometry][] = [
    ...LANDMARK_PARTS.map((part): [string, BufferGeometry] => [part.id, landmarkGeometry(() => 1, [part])]),
    [BLOCK, blockGeometry(street, () => 1)],
    ...[houses.solid, houses.glass].map((s): [string, BufferGeometry] => [HOUSE, s.geometry()]),
    ...[station.solid, station.glass].map((s): [string, BufferGeometry] => ['bus-station', s.geometry()]),
    ['monument', pond.geometry()],
    ...STOPS.flatMap(({ x, z }) =>
      [SHELTER_ROOF, SHELTER_SIGN].map((part): [string, BufferGeometry] => {
        const sides = [part.x, part.y, part.z] as const;
        const [a, h, b] = sides.map(([from, to]) => (from + to) / 2) as Point;
        return [STOP, new BoxGeometry(...sides.map(([from, to]) => to - from)).translate(x - Math.sign(z) * a, PAVEMENT_Y + h, z - Math.sign(z) * b)];
      }),
    ),
  ];
  return all.flatMap(([owner, { attributes, index }]) => {
    const corners = Array.from(index!.array, (i) => new Vector3().fromBufferAttribute(attributes['position']!, i));
    return Array.from({ length: Math.ceil(corners.length / 120) }, (_, i) => {
      const piece = corners.slice(i * 120, (i + 1) * 120);
      return { owner, corners: piece, box: new Box3().setFromPoints(piece) };
    });
  });
})();

/** What of this can show in the picture of a camera. */
function within(camera: PerspectiveCamera, drawn: typeof DRAWN): typeof DRAWN {
  const picture = new Frustum().setFromProjectionMatrix(new Matrix4().multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse).multiply(GROUND));
  return drawn.filter(({ box }) => picture.intersectsBox(box));
}

/** What stands on a way, nearest first. */
function met(eye: Vector3, way: Vector3, drawn = DRAWN): { owner: string; metres: number }[] {
  const ray = new Ray(eye, way);
  const at = new Vector3();
  const found: { owner: string; metres: number }[] = [];
  for (const { owner, corners, box } of drawn) {
    if (!ray.intersectsBox(box)) continue;
    for (let i = 0; i < corners.length; i += 3) if (ray.intersectTriangle(corners[i]!, corners[i + 1]!, corners[i + 2]!, false, at)) found.push({ owner, metres: at.distanceTo(eye) });
  }
  return found.sort((a, b) => a.metres - b.metres);
}

/** The same question as `hidden`, asked of what is drawn. */
function wallBetween(eye: Point, at: Point): boolean {
  const way = new Vector3(...at).sub(new Vector3(...eye));
  const length = way.length();
  return met(new Vector3(...eye), way.normalize()).some(({ owner, metres }) => metres < length && (owner === BLOCK || owner in LANDMARKS));
}

function cameraAt(eye: Point, target: Point, [width, height]: [number, number]): PerspectiveCamera {
  const camera = new PerspectiveCamera(fovFor(width, height), width / height, 0.1, 2000);
  camera.position.set(...eye);
  camera.lookAt(...target);
  camera.updateMatrixWorld();
  return camera;
}

/** All the names there are, as with both switches on. `x` and `y`: CSS pixels from the middle of the picture. */
function names(eye: Point, target: Point, [width, height]: [number, number], panel = 0) {
  const camera = cameraAt(eye, target, [width, height]);
  return placeLabels(LABELS, camera, width, height, SIZES, panel).flatMap(({ at, show }, i) => {
    if (show === 0) return [];
    const { x, y } = new Vector3(at[0], at[1] + GROUND_Y, at[2]).project(camera);
    return [{ id: LABELS[i]!.id, name: LABELS[i]!.name, at: at as Point, x: (x * width) / 2, y: (y * height) / 2, half: SIZES[i]![0] / 2, high: SIZES[i]![1] }];
  });
}

/** On the photo deck by the pond, looking south, and on the crossing, looking along the mall. */
const DECK: [Point, Point] = [[-306, 26.7, 0], [-420, 24, 0]];
const ROADSIDE: [Point, Point] = [[-189, 19.2, -12], [-150, 24, -24]];

const EYE_M = 1.7;
const every = (from: number, to: number, step: number): number[] => Array.from({ length: Math.floor((to - from) / step) + 1 }, (_, i) => from + i * step);
const PRESET_IDS = Object.keys(PRESETS) as PresetId[];
/** Where people stand, and where the camera of a view is. */
const STANDS: [string, Point][] = [
  ...every(-290, 90, 10).flatMap((x): [string, Point][] => [
    [`west pavement, x ${x}`, [x, GROUND_Y + PAVEMENT_Y + EYE_M, -22.5]],
    [`east pavement, x ${x}`, [x, GROUND_Y + PAVEMENT_Y + EYE_M, 22]],
  ]),
  ...([[-192.5, 21.5], [-230.5, -21.3]] as const).map(([x, z]): [string, Point] => [`by the sign of a side stop, x ${x}`, [x, GROUND_Y + PAVEMENT_Y + EYE_M, z]]),
  ...every(-16, 16, 8).map((z): [string, Point] => [`crossing, z ${z}`, [CROSSING.x, GROUND_Y + ROAD.y + EYE_M, z]]),
  ...every(-280, -200, 20).map((x): [string, Point] => [`platform of the bus station, x ${x}`, [x, GROUND_Y + ROAD.y + 1.1 + EYE_M, -0.4]]),
  ...every(-300, -160, 10).map((x): [string, Point] => [`upper floor of the bus station, x ${x}`, [x, GROUND_Y + ROAD.y + 7.7 + EYE_M, -0.4]]),
  ...HOUSE_HULLS.map((hull): [string, Point] => {
    const [x, z] = [0, 2].map((axis) => hull.reduce((sum, p) => sum + p[axis]!, 0) / hull.length);
    return [`in the house at x ${Math.round(x!)}`, [x!, GROUND_Y + PAVEMENT_Y + EYE_M, z!]];
  }),
  ['photo deck', DECK[0]],
  ...PRESET_IDS.map((id): [string, Point] => [id, presetPose(id, false).eye]),
];
/** From there in eight directions, level and a little up, and the views themselves: on a computer and on a phone, each with the names that show. */
const VIEWS = ([[DESKTOP, false], [PHONE, true]] as const)
  .flatMap(([size, portrait]) => [
    ...PRESET_IDS.map((id) => ({ view: id as string, size, ...presetPose(id, portrait) })),
    ...STANDS.flatMap(([stand, eye]) =>
      every(0, 675, 45).map((turn) => {
        const [north, east, up] = [Math.cos((turn * Math.PI) / 180), Math.sin((turn * Math.PI) / 180), turn < 360 ? 0 : 0.3];
        return { view: `${stand}, ${turn % 360} degrees from north${up ? ' and up' : ''}`, size, eye, target: [eye[0] + north, eye[1] + up, eye[2] + east] as Point };
      }),
    ),
  ])
  .map((v) => ({ ...v, shown: names(v.eye, v.target, v.size) }));

describe('the names of the buildings', () => {
  it('do not jump to and fro while the page turns by itself', () => {
    const start = presetPose('street-a', false);
    let last: Place[] = [];
    // Ten looks a second, the first four seconds.
    const looks = every(0, 40, 1).map((i) => {
      const { eye, target } = rotatePose(start, ((i * 100) / ORBIT_MS) * 2 * Math.PI);
      last = placeLabels(LABELS, cameraAt(eye, target, DESKTOP), ...DESKTOP, SIZES, 0, last);
      return last.map(({ at, show }) => (show ? `${at[0]} ${at[2]}` : ''));
    });
    const back = LABELS.filter((_, i) => {
      const places = looks.map((look) => look[i]!).filter((place) => place).filter((place, k, all) => place !== all[k - 1]);
      return new Set(places).size < places.length;
    });
    expect(looks.at(-1)!.some(Boolean)).toBe(true);
    expect(back.map(({ name }) => name)).toEqual([]);
  });

  it.each([
    ['street-a', presetPose('street-a', false), DESKTOP, 1],
    ['street-b', presetPose('street-b', false), DESKTOP, 1],
    ['floor-street', presetPose('floor-street', false), DESKTOP, 4],
    ['roundabout', presetPose('roundabout', false), DESKTOP, 3],
    ['roundabout on a phone', presetPose('roundabout', true), PHONE, 1],
    ['the photo deck on a phone', { eye: DECK[0], target: DECK[1] }, PHONE, 1],
    ['the photo deck', { eye: DECK[0], target: DECK[1] }, DESKTOP, 3],
    ['the crossing', { eye: ROADSIDE[0], target: ROADSIDE[1] }, DESKTOP, 1],
  ] as const)('%s: stand in the picture, clear of one another', (_, { eye, target }, size, atLeast) => {
    const shown = names([...eye], [...target], [...size]);
    expect(shown.length, shown.map((s) => s.name).join(', ')).toBeGreaterThanOrEqual(atLeast);
    shown.forEach((s, i) => {
      expect(Math.abs(s.x) + s.half, s.name).toBeLessThan(size[0] / 2);
      expect(Math.abs(s.y), s.name).toBeLessThan(size[1] / 2);
      // The floor switch, 122 px wide, ends 242 px under the top of a phone.
      if (size === PHONE && size[1] / 2 - s.y - s.high - LABEL_PX.lift < 242) expect(s.x + s.half, s.name).toBeLessThan(size[0] / 2 - 122);
      for (const t of shown.slice(0, i)) expect(Math.abs(s.x - t.x) >= s.half + t.half || s.y >= t.y + t.high || t.y >= s.y + s.high, `${s.name}, ${t.name}`).toBe(true);
    });
  });

  it('stand on their own building, over nothing that is nearer and over no entrance or side stop but far behind it, from wherever people look', () => {
    const wrong: string[] = [];
    for (const { view, size, eye, target, shown } of VIEWS.filter((v) => v.shown.length)) {
      const camera = cameraAt(eye, target, size);
      const from = new Vector3(eye[0], eye[1] - GROUND_Y, eye[2]);
      const ahead = camera.getWorldDirection(new Vector3());
      const inView = within(camera, DRAWN);
      for (const { id, name, at, x, y, half, high } of shown) {
        const part = camera.clone();
        part.setViewOffset(...size, size[0] / 2 + x - half, size[1] / 2 - y - LABEL_PX.lift - high, 2 * half, LABEL_PX.lift + high + 3);
        const drawn = within(part, inView);
        const through = (right: number, up: number): Vector3 =>
          new Vector3((2 * (x + right)) / size[0], (2 * (y + up)) / size[1], 0.5).unproject(camera).sub(camera.position).normalize();
        const under = met(from, through(0, -3), drawn)[0]?.owner;
        const faults = new Set(under === id ? [] : [`stands on ${under ?? 'the sky'}`]);
        for (const right of every(-1, 1, 1 / 3)) {
          for (const up of [0.5, high / 2, high - 0.5]) {
            const way = through(right * (half - 0.5), LABEL_PX.lift + up);
            const metres = new Vector3(...at).sub(from).dot(ahead) / way.dot(ahead);
            for (const { owner, metres: near } of met(from, way, drawn)) if (owner !== id && near < (owner === HOUSE || owner === STOP ? 3 * metres : metres - 0.01)) faults.add(`lies over ${owner}`);
          }
        }
        if (faults.size) wrong.push(`${view}, ${size[0]} px wide: ${name} ${[...faults].join(', ')}`);
      }
    }
    expect(wrong).toEqual([]);
    expect(VIEWS.flatMap((v) => v.shown).length).toBeGreaterThan(3000);
  });

  it('are cut by no leaf of a tree or a palm, as the page draws them on a computer and on a phone', async () => {
    const plants = new Map<number, { corners: Vector3[]; box: Box3; at: Vector3; back: Matrix4; size: number }[]>();
    for (const [width] of [DESKTOP, PHONE]) {
      const { group } = await createStreetObjects(street, width === PHONE[0]);
      const all = ['trees', 'trees-far', 'palms'].flatMap((name) => {
        const mesh = group.getObjectByName(name) as InstancedMesh<BufferGeometry>;
        const { attributes, index } = mesh.geometry;
        const corners = Array.from(index!.array, (k) => new Vector3().fromBufferAttribute(attributes['position']!, k));
        return Array.from({ length: mesh.count }, (_, k) => {
          const place = new Matrix4();
          mesh.getMatrixAt(k, place);
          return { corners, box: new Box3().setFromPoints(corners), at: new Vector3().setFromMatrixPosition(place), back: place.clone().invert(), size: place.getMaxScaleOnAxis() };
        });
      });
      plants.set(width, all);
    }
    const cut: string[] = [];
    let asked = 0;
    for (const { view, size, eye, target, shown } of VIEWS) {
      const from = new Vector3(eye[0], eye[1] - GROUND_Y, eye[2]);
      const near = plants.get(size[0])!.filter(({ at }) => at.distanceTo(from) < 15);
      if (!near.length) continue;
      const camera = cameraAt(eye, target, size);
      for (const { name, x, y, half, high } of shown) {
        const ways = every(-1, 1, 0.25).flatMap((k) => [1, high / 2, high - 1].map((up) => new Vector3((2 * (x + k * half)) / size[0], (2 * (y + LABEL_PX.lift + up)) / size[1], 0.5).unproject(camera).sub(camera.position).normalize()));
        asked++;
        for (const { corners, box, back, size: scale } of near) {
          const own = from.clone().applyMatrix4(back);
          if (ways.some((way) => met(own, way.clone().transformDirection(back), [{ owner: 'leaves', corners, box }]).some(({ metres }) => metres * scale < NEAR_M))) cut.push(`${view}, ${size[0]} px wide: ${name}`);
        }
      }
    }
    expect(asked).toBeGreaterThan(1000);
    expect(cut).toEqual([]);
  });

  it('name the bus station over its roof, never on a ceiling under it', () => {
    const places = VIEWS.flatMap((v) => v.shown).filter((s) => s.id === 'bus-station').map((s) => s.at);
    expect(places.length).toBeGreaterThan(50);
    expect(places.filter(([x, y, z]) => met(new Vector3(x, y + 0.01, z), new Vector3(0, 1, 0)).length)).toEqual([]);
  });

  it('are hidden by the walls that are drawn, and by nothing else', () => {
    const eyes: Point[] = [[-189, 2, -4], [-306, 9.5, 0], [-464, 26, 17], [30, 2, -20], [-262, 43, 22], [-378, 60, -140]];
    const wrong: string[] = [];
    let behind = 0;
    for (const eye of eyes) {
      for (const { name, spots } of LABELS) {
        for (const { x, z, nx, nz, top } of spots.filter((_, i) => i % 3 === 0)) {
          if ((eye[0] - x) * nx + (eye[2] - z) * nz <= 0) continue;
          const at: Point = [x + nx * 0.6, top - 1, z + nz * 0.6];
          const drawn = wallBetween(eye, at);
          if (drawn) behind++;
          if (hidden(eye, at) !== drawn) wrong.push(`${name} from ${eye.join(' ')} at ${at.map(Math.round).join(' ')}`);
        }
      }
    }
    expect(wrong).toEqual([]);
    expect(behind).toBeGreaterThan(20);
  });

  it('name the monument on top of the column in the pond, which is no figure', () => {
    const { eye, target } = presetPose('roundabout', false);
    const [monument] = names([...eye], [...target], DESKTOP).filter((s) => s.id === 'monument');
    expect(monument!.at[1]).toBeCloseTo(COLUMN.top, 0);
    expect(Math.hypot(monument!.at[0] - POND.x, monument!.at[2] - POND.z)).toBeLessThanOrEqual(COLUMN.tip);
  });

  it.each([[412, 915], [390, 844], [360, 740], [360, 640]])('tell on a phone of %i x %i px that the figure is not modelled', (width, height) => {
    const { eye, target } = presetPose('roundabout', true);
    const camera = cameraAt([...eye], [...target], [width, height]);
    // Over the sheet, as high as it lifts the picture at most.
    camera.setViewOffset(width, height, 0, height * 0.2, width, height);
    const places = placeLabels(LABELS, camera, width, height, SIZES);
    expect(places[LABELS.findIndex(({ id }) => id === 'monument')]!.show).toBe(1);
  });

  it.each([[1920, 950], [1536, 730], [1440, 900], [1366, 768], [1280, 800], [1280, 720], [1024, 768], [720, 900]])('tell in a window of %i x %i px too, though the entrances stand far behind it', (width, height) => {
    const { eye, target } = presetPose('roundabout', isPortrait(width, height));
    expect(names([...eye], [...target], [width, height]).map(({ id }) => id)).toContain('monument');
  });

  it('make way for the open panel', () => {
    const { eye, target } = presetPose('roundabout', false);
    const right = (panel: number): number => Math.max(...names([...eye], [...target], DESKTOP, panel).map((s) => s.x + s.half));
    expect(right(0)).toBeGreaterThan(720 - 348);
    expect(right(348)).toBeLessThanOrEqual(720 - 348);
  });

  it('never show on the ceiling: not in an entrance, its house and its passage, and not under the bus station', () => {
    const { eye, target } = presetPose('street-a', false);
    expect(names([-150, GROUND_Y - 1, -22], [-190, 24, -22], DESKTOP)).toEqual([]);
    const indoors = VIEWS.filter(({ view }) => /^(in the house|platform of the bus station)/.test(view));
    expect(indoors.length).toBeGreaterThan(100);
    expect(indoors.filter((v) => v.shown.length).map(({ view }) => view)).toEqual([]);
    expect(names([eye[0], GROUND_Y + 1.5, eye[2]], [...target], DESKTOP)).not.toEqual([]);
  });

  it('say nothing where no source tells the name', () => {
    expect(LABELS.map((l) => l.name).join()).not.toMatch(/tower|permata/i);
  });
});
