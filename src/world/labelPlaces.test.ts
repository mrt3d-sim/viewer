import { DoubleSide, Mesh, MeshBasicMaterial, PerspectiveCamera, Raycaster, Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import { fovFor } from '../camera/fov';
import { presetPose } from '../camera/presets';
import { GROUND_Y } from '../scene/Ground';
import { COLUMN, POND } from './fountain';
import { hidden, LABEL_PX, LABELS, placeLabels } from './labelPlaces';
import { landmarkGeometry } from './landmarks';
import street from './street.json';
import { blockGeometry } from './worldGeometry';

type Point = [number, number, number];

const WIDTHS = LABELS.map(({ name }) => name.length * 7.5 + 16);
const material = new MeshBasicMaterial({ side: DoubleSide });
const walls = [new Mesh(landmarkGeometry(() => 1), material), new Mesh(blockGeometry(street, () => 1), material)];

/** The same question as `hidden`, asked of what is drawn. */
function wallBetween(eye: Point, at: Point): boolean {
  const way = new Vector3(...at).sub(new Vector3(...eye));
  return new Raycaster(new Vector3(...eye), way.clone().normalize(), 0, way.length()).intersectObjects(walls).length > 0;
}

function names(eye: Point, target: Point, [width, height]: [number, number], panel = 0) {
  const camera = new PerspectiveCamera(fovFor(width, height), width / height, 0.1, 2000);
  camera.position.set(...eye);
  camera.lookAt(...target);
  camera.updateMatrixWorld();
  return placeLabels(camera, width, height, WIDTHS, panel).flatMap(({ at, show }, i) => {
    if (show === 0) return [];
    const { x, y } = new Vector3(at[0], at[1] + GROUND_Y, at[2]).project(camera);
    return [{ name: LABELS[i]!.name, at: at as Point, x: (x * width) / 2, y: (y * height) / 2, half: WIDTHS[i]! / 2 }];
  });
}

const DESKTOP: [number, number] = [1440, 900];
const PHONE: [number, number] = [390, 844];
/** On the photo deck by the pond, looking south, and on the crossing, looking along the mall. */
const DECK: [Point, Point] = [[-306, 26.7, 0], [-420, 24, 0]];
const CROSSING: [Point, Point] = [[-189, 19.2, -4], [-150, 24, -24]];

describe('the names of the buildings', () => {
  it.each([
    ['street-a', presetPose('street-a', false), DESKTOP, 1],
    ['street-b', presetPose('street-b', false), DESKTOP, 1],
    ['floor-street', presetPose('floor-street', false), DESKTOP, 4],
    ['roundabout', presetPose('roundabout', false), DESKTOP, 4],
    ['roundabout on a phone', presetPose('roundabout', true), PHONE, 1],
    ['street-a on a phone', presetPose('street-a', true), PHONE, 1],
    ['the photo deck on a phone', { eye: DECK[0], target: DECK[1] }, PHONE, 1],
    ['the photo deck', { eye: DECK[0], target: DECK[1] }, DESKTOP, 3],
    ['the crossing', { eye: CROSSING[0], target: CROSSING[1] }, DESKTOP, 1],
  ] as const)('%s: stand in the picture, clear of one another, on walls that are in sight', (_, { eye, target }, size, atLeast) => {
    const shown = names([...eye], [...target], [...size]);
    expect(shown.length, shown.map((s) => s.name).join(', ')).toBeGreaterThanOrEqual(atLeast);
    shown.forEach((s, i) => {
      expect(Math.abs(s.x) + s.half, s.name).toBeLessThan(size[0] / 2);
      expect(Math.abs(s.y), s.name).toBeLessThan(size[1] / 2);
      // The floor switch, 122 px wide, ends 242 px under the top of a phone.
      if (size === PHONE && size[1] / 2 - s.y - LABEL_PX.height - LABEL_PX.lift < 242) expect(s.x + s.half, s.name).toBeLessThan(size[0] / 2 - 122);
      expect(wallBetween([eye[0], eye[1] - GROUND_Y, eye[2]], s.at), s.name).toBe(false);
      for (const t of shown.slice(0, i)) expect(Math.abs(s.x - t.x) >= s.half + t.half || Math.abs(s.y - t.y) >= LABEL_PX.height, `${s.name}, ${t.name}`).toBe(true);
    });
  });

  it('are hidden by the walls that are drawn, and by nothing else', () => {
    const eyes: Point[] = [[-189, 2, -4], [-306, 9.5, 0], [-464, 26, 17], [30, 2, -20], [-262, 43, 22], [-378, 60, -140]];
    const wrong: string[] = [];
    let behind = 0;
    for (const eye of eyes) {
      for (const { name, spots } of LABELS) {
        for (const { x, z, nx, nz, top } of spots.filter((_, i) => i % 3 === 0)) {
          if ((eye[0] - x) * nx + (eye[2] - z) * nz <= 0) continue;
          const at: Point = [x, top - 1, z];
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
    const [monument] = names([...eye], [...target], DESKTOP).filter((s) => s.name === 'Monumen Selamat Datang');
    expect(monument!.at[1]).toBe(COLUMN.top);
    expect(Math.hypot(monument!.at[0] - POND.x, monument!.at[2] - POND.z)).toBeLessThan(COLUMN.r + 1);
  });

  it('make way for the open panel', () => {
    const { eye, target } = presetPose('roundabout', false);
    const right = (panel: number): number => Math.max(...names([...eye], [...target], DESKTOP, panel).map((s) => s.x + s.half));
    expect(right(0)).toBeGreaterThan(720 - 348);
    expect(right(348)).toBeLessThanOrEqual(720 - 348);
  });

  it('never show in the passage or on the stairs of an entrance', () => {
    const { eye, target } = presetPose('street-a', false);
    expect(names([-150, GROUND_Y - 1, -22], [-190, 24, -22], DESKTOP)).toEqual([]);
    expect(names([eye[0], GROUND_Y + 1.5, eye[2]], [...target], DESKTOP)).not.toEqual([]);
  });

  it('say nothing where no source tells the name', () => {
    expect(LABELS.map((l) => l.name).join()).not.toMatch(/tower|permata/i);
  });
});
