import { Box3, Line3, MathUtils, PerspectiveCamera, Ray, Raycaster, Spherical, Vector2, Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import { GROUND_Y } from '../scene/Ground';
import { markerPosition, markerScale } from '../alerts/outages';
import { AMBIENT_FOOTPRINT, AMBIENT_PROPS, CONCOURSE_Y, FACILITY_BOXES, FACILITY_LAYOUT, facilityRect, footprint, HALL_COLUMNS, HALL_ROOMS, inRect, PASSAGES, PLATFORM_COLUMNS, PLATFORM_FACILITIES, PSD_Z, RAIL_Y, SECURITY_CHECKS, SIDE_EXIT, STAIR_GROUPS, TRACK_Z, WHEELCHAIRS, type Rect, type Track, type Vec3 } from '../scene/layout';
import { BLOCK_B } from '../world/entranceHouses';
import { concourseSlots, crowdSlots, eyeBlocks } from '../crowd/crowdMath';
import { fovFor } from './fov';
import { MIN_DISTANCE } from './driver';
import { approach, presetPose, PRESETS, START_VIEW, type CameraPose, type PresetId } from './presets';

/** Both acceptance viewports are 16:10. */
const VIEWPORTS = [
  [1280, 800],
  [1440, 900],
] as const;
/** No lift or stair may take this share of the frame. */
const MAX_COVER = 0.1;

type Id = keyof typeof FACILITY_BOXES;

const ids = Object.keys(FACILITY_BOXES) as Id[];
/** STR-P1 belongs to group 1, which the platform preset frames. */
const obstructions = ids.filter((id) => id !== 'STR-P1' && (id === 'LFT-1' || FACILITY_LAYOUT[id].kind === 'stair'));
const { eye, target } = PRESETS.platform;

function boxOf(id: Id): Box3 {
  const { centre, size } = FACILITY_BOXES[id];
  return new Box3().setFromCenterAndSize(new Vector3(...centre), new Vector3(...size));
}

function cameraAt({ eye, target }: CameraPose, width: number, height: number): PerspectiveCamera {
  const camera = new PerspectiveCamera(fovFor(width, height), width / height, 0.1, 2000);
  camera.position.set(...eye);
  camera.lookAt(...target);
  camera.updateMatrixWorld();
  return camera;
}

const platformCamera = (width: number, height: number): PerspectiveCamera => cameraAt({ eye, target }, width, height);

/** Share of the frame whose rays meet the facility's box, an upper bound on what it hides. */
function cover(id: Id, width: number, height: number): number {
  const camera = platformCamera(width, height);
  const box = boxOf(id);
  const raycaster = new Raycaster();
  let hit = 0;
  let total = 0;
  for (let x = 8; x < width; x += 16) {
    for (let y = 8; y < height; y += 16) {
      raycaster.setFromCamera(new Vector2((x / width) * 2 - 1, 1 - (y / height) * 2), camera);
      total++;
      if (raycaster.ray.intersectsBox(box)) hit++;
    }
  }
  return hit / total;
}

describe('platform preset', () => {
  it.each(VIEWPORTS)('eye to target view is clear of LFT-1 and the stairs at %ix%i', (width, height) => {
    for (const id of obstructions) expect(cover(id, width, height), id).toBeLessThan(MAX_COVER);
  });

  it.each(VIEWPORTS)('has ESC-P2, the demo incident, in view at %ix%i', (width, height) => {
    const p = new Vector3(...FACILITY_BOXES['ESC-P2'].centre).project(platformCamera(width, height));
    expect(Math.abs(p.x)).toBeLessThan(0.8);
    expect(Math.abs(p.y)).toBeLessThan(0.8);
    expect(p.z).toBeLessThan(1);
  });

  it('stands at eye height, outside every facility box and inside the screen doors', () => {
    const [x, y, z] = eye;
    expect(y).toBeGreaterThanOrEqual(1.6);
    expect(y).toBeLessThanOrEqual(1.8);
    for (const id of ids) expect(boxOf(id).containsPoint(new Vector3(x, y, z)), id).toBe(false);
    expect(Math.abs(z)).toBeLessThan(Math.abs(PSD_Z[2]));
  });
});

describe('columns', () => {
  const indoors = (Object.keys(PRESETS) as PresetId[]).filter((id) => PRESETS[id].eye[1] < 11);

  // By angles, not with project(): a column beside the eye has one of its edges behind it.
  it.each(indoors)('from "%s" none takes a fifth of the width of a wide window', (id) => {
    const { eye, target } = PRESETS[id];
    const ahead = new Vector2(target[0] - eye[0], target[2] - eye[2]).angle();
    const edge = Math.atan(Math.tan((fovFor(1440, 900) * Math.PI) / 360) * (1440 / 900));
    for (const { x, z } of eye[1] < CONCOURSE_Y ? PLATFORM_COLUMNS : HALL_COLUMNS) {
      const to = new Vector2((x[0] + x[1]) / 2 - eye[0], (z[0] + z[1]) / 2 - eye[2]);
      const [off, half] = [Math.atan2(Math.sin(to.angle() - ahead), Math.cos(to.angle() - ahead)), Math.asin((x[1] - x[0]) / 2 / to.length())];
      const [left, right] = [off - half, off + half].map((a) => Math.tan(MathUtils.clamp(a, -edge, edge)) / Math.tan(edge)) as [number, number];
      expect((right - left) / 2, `the one at ${x[0].toFixed(1)} ${z[0].toFixed(1)}`).toBeLessThan(0.2);
    }
  });

  it('on an upright phone none stands before the ticket office and the gates of the concourse', () => {
    const view = presetPose('concourse', true);
    const camera = cameraAt(view, 390, 844);
    const office = HALL_ROOMS.find((r) => inRect(r, FACILITY_LAYOUT['GATE-1'].position[0], 0))!;
    for (const z of [office.z[0] + 1.5, office.z[0] - 0.5, office.z[0] - 3.5]) {
      const at = new Vector3(office.x[1], CONCOURSE_Y + 1, z);
      const between = Array.from({ length: 100 }, (_, i) => new Vector3(...view.eye).lerp(at, i / 100));
      expect(between.some((p) => HALL_COLUMNS.some((r) => inRect(r, p.x, p.z))), `z ${z}`).toBe(false);
      expect(Math.abs(at.project(camera).x), `z ${z}`).toBeLessThan(0.95);
    }
  });
});

describe('concourse preset', () => {
  it('has room to zoom in, which the tour invites to do there', () => {
    const { eye, target } = PRESETS.concourse;
    expect(new Vector3(...eye).distanceTo(new Vector3(...target)) - MIN_DISTANCE).toBeGreaterThan(3.9);
  });
});

/** On an upright phone of 390 x 844, whose picture has its middle between the bar and the sheet: the toolbar ends at `left`, the floor switch
 *  begins at `right` and ends at `switchBottom`, the sheet begins at `bottom`. */
const PHONE_FREE = { left: -0.7, right: 0.36, switchBottom: 0.14, bottom: -0.59 };

describe('incident preset', () => {
  /** The walls along the stairs and escalators; the ends under their heads stand behind what one looks at. */
  const walls = STAIR_GROUPS.flatMap(({ x, z: [west, east] }): Rect[] => [{ x, z: [west, west + 0.125] }, { x, z: [east - 0.125, east] }]);
  const clear = (from: Vec3, to: Vector3): boolean => {
    const between = Array.from({ length: 100 }, (_, i) => new Vector3(...from).lerp(to, i / 100));
    return !between.some(({ x, z }) => [...PLATFORM_COLUMNS, ...walls].some((r) => inRect(r, x, z)));
  };

  it.each([['a wide window', 1440, 900], ['an upright phone', 390, 844]])('has the whole outage marker of ESC-P2 and the foot of the escalator in the picture, in %s', (_, width, height) => {
    const phone = height > width;
    const view = presetPose('incident', phone);
    const camera = cameraAt(view, width, height);
    const marker = new Vector3(...markerPosition('ESC-P2'));
    const across = marker.clone().sub(new Vector3(...view.eye)).setY(0).normalize().cross(new Vector3(0, 1, 0));
    for (const side of [-0.7, 0, 0.7].map((m) => m * markerScale('ESC-P2'))) {
      const edge = marker.clone().addScaledVector(across, side);
      expect(clear(view.eye, edge), `${side} m from its middle`).toBe(true);
      const { x } = edge.project(camera);
      expect(x).toBeGreaterThan(phone ? PHONE_FREE.left : -0.8);
      expect(x).toBeLessThan(phone ? PHONE_FREE.right : 0.8);
    }
    const { x, z } = facilityRect('ESC-P2');
    const foot = new Vector3(x[0], 0.5, z[0] + 0.3).project(camera);
    expect(Math.abs(foot.x)).toBeLessThan(1);
    expect(foot.y).toBeGreaterThan(phone ? PHONE_FREE.bottom : -0.6);
  });

  it('shows the platform beside it too, in a wide window', () => {
    const { incident } = PRESETS;
    const camera = cameraAt(incident, 1440, 900);
    const doors = Array.from({ length: 50 }, (_, i) => new Vector3(-17 + i * 0.2, 1.2, PSD_Z[1]));
    expect(doors.some((at) => clear(incident.eye, at) && Math.abs(at.project(camera).x) < 0.95)).toBe(true);
  });
});

describe('lift preset', () => {
  it.each([['a wide window', 1440, 900], ['an upright phone', 390, 844]])('has both who wait and the door of the lift in the picture and nothing before them, in %s', (_, width, height) => {
    const view = presetPose('lift', height > width);
    const camera = cameraAt(view, width, height);
    const { x } = facilityRect('LFT-1');
    const waiting = WHEELCHAIRS.slice(0, 2).map(({ position: [px, , pz] }) => new Vector3(px, 1, pz));
    for (const at of [...waiting, new Vector3(x[0], 1, 0)]) {
      const between = Array.from({ length: 100 }, (_, i) => new Vector3(...view.eye).lerp(at, i / 100));
      expect(between.some((p) => [...PLATFORM_COLUMNS, ...PLATFORM_FACILITIES].some((r) => inRect(r, p.x, p.z))), `z ${at.z}`).toBe(false);
      const across = at.clone().project(camera).x;
      expect(Math.abs(across), `z ${at.z}`).toBeLessThan(0.8);
      // The floor switch of a phone covers the right third: with its middle left of the centre, the whole door is free.
      if (at.z === 0 && height > width) expect(across, 'the door').toBeLessThan(0);
    }
    if (height > width) for (const { position: [px, , pz] } of WHEELCHAIRS.slice(0, 2)) {
      expect(new Vector3(px, 0, pz).project(camera).y, 'the wheels').toBeGreaterThan(PHONE_FREE.bottom);
      expect(new Vector3(px, 1.33, pz).project(camera).y, 'the head').toBeLessThan(PHONE_FREE.switchBottom);
    }
  });
});

/** From 1200 px on the station panel (350 px) stands open on the right when the page starts, and the picture moves half its width to the left. */
const WINDOWS = [['a wide window', 1440, 900, 0], ['a wide window with the station panel', 1440, 900, 350], ['an upright phone', 390, 844, 0]] as const;

function cameraBeside(panel: number, view: CameraPose, width: number, height: number): PerspectiveCamera {
  const camera = cameraAt(view, width, height);
  camera.setViewOffset(width, height, panel / 2, 0, width, height);
  return camera;
}

describe('security preset', () => {
  const [{ machine: { position: [machine, , belt] }, detector: { position: [x, , z] }, people }] = SECURITY_CHECKS as [(typeof SECURITY_CHECKS)[number]];
  /** The sides of the detector at the floor and at its top, and the middle of the suitcase or the backpack that waits at the end of the belt. */
  const sides = [-0.45, 0.45].flatMap((side) => [0, 2.24].map((high) => new Vector3(x, CONCOURSE_Y + high, z + side)));
  const bag = new Vector3(machine + 1.43, CONCOURSE_Y + 0.82, belt);
  const heads = people.map(({ position: [px, , pz] }) => new Vector3(px, CONCOURSE_Y + 1.6, pz));

  it.each([['a wide window', 1440, 900], ['an upright phone', 390, 844]])('has the whole detector, the bag that waits and everyone there in the picture, and nothing before them, in %s', (_, width, height) => {
    const phone = height > width;
    const view = presetPose('security', phone);
    const camera = cameraAt(view, width, height);
    for (const at of [...sides, bag, ...heads]) {
      const between = Array.from({ length: 100 }, (_, i) => new Vector3(...view.eye).lerp(at, i / 100));
      expect(between.some((p) => [...HALL_COLUMNS, ...HALL_ROOMS].some((r) => inRect(r, p.x, p.z)))).toBe(false);
    }
    // Nobody stands before the bag, or before the one who comes through the detector.
    const plan = ({ x: px, z: pz }: Vector3): Vector3 => new Vector3(px, 0, pz);
    for (const seen of [bag, heads[1]!]) {
      const sight = new Line3(plan(new Vector3(...view.eye)), plan(seen));
      for (const head of heads) if (head !== seen) expect(sight.closestPointToPoint(plan(head), true, new Vector3()).distanceTo(plan(head))).toBeGreaterThan(0.3);
    }
    for (const at of sides.map((side) => side.clone().project(camera))) {
      expect(at.x).toBeGreaterThan(phone ? PHONE_FREE.left : -0.8);
      expect(at.x).toBeLessThan(phone ? PHONE_FREE.right : 0.8);
      expect(at.y).toBeGreaterThan(phone ? PHONE_FREE.bottom : -0.6);
      expect(at.y).toBeLessThan(0.8);
    }
    for (const at of [bag, ...heads].map((point) => point.clone().project(camera))) {
      expect(Math.abs(at.x)).toBeLessThan(0.95);
      if (phone && at.x > PHONE_FREE.right) expect(at.y, 'under the floor switch').toBeLessThan(PHONE_FREE.switchBottom);
    }
  });

  it.each([['a wide window', 1440, 900], ['an upright phone', 390, 844]])('is not in the picture of the gates behind it, in %s', (_, width, height) => {
    const camera = cameraAt(presetPose('paid', height > width), width, height);
    for (const at of [...sides, bag, ...heads].map((point) => point.clone().project(camera))) expect(at.z > 1 || Math.abs(at.x) > 1).toBe(true);
  });
});

describe('benches preset', () => {
  it.each(WINDOWS)('has at least two benches whole in the picture and nothing before them, the nearest over a quarter of its width, in %s', (_, width, height, panel) => {
    const phone = height > width;
    const view = presetPose('benches', phone);
    const camera = cameraBeside(panel, view, width, height);
    const right = panel ? 1 - (2 * panel) / width : 0.95;
    const [length, depth] = AMBIENT_FOOTPRINT['platform-bench'];
    const widths = AMBIENT_PROPS['platform-bench'].flatMap(({ position: [x, , z] }) => {
      const corners = [-0.5, 0.5].flatMap((a) => [-0.5, 0.5].flatMap((b) => [0, 0.49].map((y) => new Vector3(x + a * length, y, z + b * depth))));
      const hidden = corners.some((at) => Array.from({ length: 100 }, (_, i) => new Vector3(...view.eye).lerp(at, i / 100)).some((p) => [...PLATFORM_COLUMNS, ...PLATFORM_FACILITIES].some((r) => inRect(r, p.x, p.z))));
      const seen = corners.map((at) => at.project(camera));
      const free = seen.every((at) => at.z < 1 && at.y > (phone ? PHONE_FREE.bottom : -0.6) && at.x > (phone ? PHONE_FREE.left : -0.8) && at.x < (phone && at.y > PHONE_FREE.switchBottom ? PHONE_FREE.right : right));
      return hidden || !free ? [] : [(Math.max(...seen.map((at) => at.x)) - Math.min(...seen.map((at) => at.x))) / 2];
    });
    expect(widths.length).toBeGreaterThanOrEqual(2);
    expect(Math.max(...widths)).toBeGreaterThan(0.25);
  });
});

describe('side exit preset', () => {
  const gates = [...SIDE_EXIT.cabinets, SIDE_EXIT.wide].flatMap(({ position: [x, , z], yaw }, i) => {
    const place = footprint(x, z, i < 3 ? [1.6, 0.3] : [2, 1.5], yaw);
    return place.x.flatMap((cx) => place.z.flatMap((cz) => [0, 1].map((high) => new Vector3(cx, CONCOURSE_Y + high, cz))));
  });
  /** SIGN-exit-5 in ../assets/params/signage.yaml. */
  const sign = [-5.15, -2.35].flatMap((x) => [10.45, 11.05].map((y) => new Vector3(x, y, -6.9)));

  it.each(WINDOWS)('has all its gates and the sign over them in the picture and no column before them, in %s', (_, width, height, panel) => {
    const phone = height > width;
    const view = presetPose('side-exit', phone);
    const camera = cameraBeside(panel, view, width, height);
    const right = panel ? 1 - (2 * panel) / width : 0.95;
    for (const at of [...gates, ...sign]) {
      const between = Array.from({ length: 100 }, (_, i) => new Vector3(...view.eye).lerp(at, i / 100));
      expect(between.some((p) => HALL_COLUMNS.some((r) => inRect(r, p.x, p.z)))).toBe(false);
      const { x, y } = at.clone().project(camera);
      expect(x).toBeGreaterThan(phone ? (y > PHONE_FREE.switchBottom ? PHONE_FREE.left : -0.95) : -0.8);
      expect(x).toBeLessThan(phone && y > PHONE_FREE.switchBottom ? PHONE_FREE.right : right);
      // Over the strip and under the bar.
      expect(y).toBeGreaterThan(phone ? PHONE_FREE.bottom : -0.64);
      expect(y).toBeLessThan(0.86);
    }
  });

  // In a lower window the picture gets smaller, but the toolbar and the floor switch do not. They end 242 px from the top; the sheet lifts the picture by 129 px.
  it.each([[390, 664], [375, 667], [360, 780], [360, 640]])('has the whole sign between the toolbar and the floor switch, or under them, on a phone of %i x %i px', (width, height) => {
    const camera = cameraAt(presetPose('side-exit', true), width, height);
    camera.setViewOffset(width, height, 0, 129, width, height);
    for (const { x, y } of sign.map((at) => at.clone().project(camera))) {
      const across = ((1 + x) * width) / 2;
      expect(((1 - y) * height) / 2 > 242 || (across > 62 && across < width - 124), `${across.toFixed()} px`).toBe(true);
    }
  });
});

describe('arrival views beside the card of the tour', () => {
  // The card (app.css .tour) in pixels, beside the toolbar and the floor switch: low windows leave the switch out, and in those a little
  // higher it stands beside the toolbar. Under the bar that a recording and a quiet hour have.
  const cardAt = (height: number, bar: number) => {
    const left = height < 510 ? 62 : height < 578 ? 187 : 137;
    return { left, right: height < 510 ? 470 : left + 400, top: 64 + bar, bottom: 267 + bar };
  };

  it.each([[1440, 900, 55], [1280, 720, 55], [1366, 650, 95], [1280, 650, 95], [1280, 600, 95], [1024, 768, 55], [1024, 600, 95], [1024, 560, 90], [720, 540, 45], [1000, 625, 95], [900, 650, 90], [700, 600, 65], [640, 480, 65], [844, 390, 95], [740, 360, 95], [667, 375, 75]].flatMap(([w, h, least]) => [0, 50].flatMap((bar) => [1, 2].map((track) => [w!, h!, bar, track, least!] as const))))('%ix%i, a bar of %i px, track %i: of 100 points on the front of the train more than %i show', (width, height, bar, track, least) => {
    const camera = cameraAt(presetPose(`arrival-${track as Track}`, false, width, height), width, height);
    // From 1200 px on the docked panel stands on the right, and the picture moves half its width to the left.
    const panel = width >= 1200 ? 350 : 0;
    camera.setViewOffset(width, height, panel / 2, 0, width, height);
    const card = cardAt(height, bar);
    let seen = 0;
    for (let i = 0; i < 100; i++) {
      const at = new Vector3(60, RAIL_Y + 0.4 + (3.3 * Math.floor(i / 10)) / 9, TRACK_Z[track as Track] - 1.4 + (2.8 * (i % 10)) / 9).project(camera);
      const [x, y] = [((at.x + 1) / 2) * width, ((1 - at.y) / 2) * height];
      if (x > 0 && x < width - (panel || 52) && y > 52 && y < height && !(x > card.left && x < card.right && y > card.top && y < card.bottom)) seen++;
    }
    expect(seen).toBeGreaterThan(least);
  });

  it.each([[540, 600], [590, 690], [540, 480], [568, 320]])('%ix%i: the card is a sheet at the bottom, and the train stands over it as on an upright phone', (width, height) => {
    for (const id of ['arrival-1', 'arrival-2'] as const) expect(presetPose(id, false, width, height)).toEqual(presetPose(id, true));
    expect(presetPose('platform', false, width, height)).toEqual(PRESETS.platform);
  });

  it('stands beside the card only where the card lies over the train: lower than 700 px and at least 600 px wide', () => {
    const beside = presetPose('arrival-1', false, 1280, 699);
    expect(beside).not.toEqual(PRESETS['arrival-1']);
    expect(presetPose('arrival-1', false, 600, 699)).toEqual(beside);
    expect(presetPose('arrival-1', false, 1280, 700)).toEqual(PRESETS['arrival-1']);
    expect(presetPose('arrival-1', false, 599, 699)).toEqual(presetPose('arrival-1', true));
  });
});

describe('crowd keep-clear of preset eyes', () => {
  const platform = [crowdSlots(1), crowdSlots(2)];
  const concourse = [concourseSlots()];

  it('flags a figure 1.43 m ahead of an eye and one beside it', () => {
    const [eye, target]: [Vec3, Vec3] = [[56, 9.8, 20], [80, 12.2, 20.35]];
    expect(eyeBlocks(eye, target, eye[0] + 1.43, eye[2] - 0.02)).toBe(true);
    expect(eyeBlocks(eye, target, eye[0], eye[2] + 0.9)).toBe(true);
    expect(eyeBlocks(eye, target, eye[0] + 1.6, eye[2] + 1)).toBe(true);
    expect(eyeBlocks(eye, target, eye[0] + 2.4, eye[2] + 1.2), 'a large one 2.7 m off').toBe(true);
    expect(eyeBlocks(eye, target, eye[0] + 1, eye[2] + 1.6)).toBe(false);
    expect(eyeBlocks(eye, target, eye[0], eye[2] + 3)).toBe(false);
  });

  it.each((Object.keys(PRESETS) as PresetId[]).flatMap((id) => [false, true].map((portrait) => ({ id, portrait }))))('$id, portrait $portrait: no slot at the eye or in the strip ahead of it', ({ id, portrait }) => {
    const { eye, target } = presetPose(id, portrait);
    for (const a of eye[1] >= CONCOURSE_Y ? concourse : platform) for (let i = 0; i < a.length / 2; i++) expect(eyeBlocks(eye, target, a[i * 2]!, a[i * 2 + 1]!), `slot ${i}`).toBe(false);
  });
});

describe('approach', () => {
  it('waits 6 m back on the line of sight of the start view, above the pavement', () => {
    for (const portrait of [false, true]) {
      const view = presetPose(START_VIEW, portrait);
      const from = approach(view);
      const eye = new Vector3(...view.eye);
      expect(from.target).toEqual(view.target);
      expect(new Vector3(...from.eye).distanceTo(eye)).toBeCloseTo(6, 5);
      expect(new Vector3(...from.eye).distanceTo(new Vector3(...view.target))).toBeCloseTo(eye.distanceTo(new Vector3(...view.target)) + 6, 5);
      expect(from.eye[1]).toBeGreaterThan(18.5);
    }
  });
});

describe('entrance B from inside', () => {
  it.each([['a wide window', 1280, 800], ['an upright phone', 390, 844]])('shows where escalator, lift and stair begin, in %s', (_, width, height) => {
    const camera = cameraAt(presetPose('ent-b', height > width), width, height);
    for (const { x, z } of PASSAGES.B.slice(2)) {
      const at = new Vector3((x[0] + x[1]) / 2, CONCOURSE_Y + 0.9, z[1]).project(camera);
      expect(Math.abs(at.x), `${x}`).toBeLessThan(0.95);
      // Below that lies the sheet of a phone, or the strip with the trains.
      expect(at.y, `${x}`).toBeGreaterThan(height > width ? -0.33 : -0.6);
    }
  });
});

describe('entrance F from inside', () => {
  it.each([[false], [true]])('looks straight up the middle of the stair, portrait %s', (portrait) => {
    const { position: [, , z] } = FACILITY_LAYOUT['STR-C4'];
    const { eye, target } = presetPose('ent-f', portrait);
    expect([eye[2], target[2]]).toEqual([z, z]);
  });
});

describe('entrance C from inside', () => {
  it.each([['a window of 16:10', 1440, 900], ['a wide window', 1920, 950], ['a very wide one', 3440, 1300], ['an upright phone', 390, 844]])('does not show the back of the sign in the mouth of its link, in %s', (_, width, height) => {
    const camera = cameraAt(presetPose('ent-c', height > width), width, height);
    // SIGN-entrance-C of ../assets/params/signage.yaml: 1.6 m wide, it faces the corridor, and its back is blank.
    for (const x of [-125.36, -123.76]) {
      const at = new Vector3(x, 10.75, -2.5).project(camera);
      expect(at.z > 1 || Math.abs(at.x) > 1, `${x} at ${at.x}`).toBe(true);
    }
  });
});

describe('entrance B from the street', () => {
  /** Of the house, over its doors. */
  const { x, z, top } = BLOCK_B;
  const roof = new Box3(new Vector3(x[0], GROUND_Y + top - 2.3, z[0]), new Vector3(x[1], GROUND_Y + top, z[1] + 0.3));

  it('looks at the pavement before the ramp, not at the roof, however steeply it is tilted', () => {
    for (const portrait of [false, true]) {
      const { eye, target } = presetPose('street-b', portrait);
      const centre = new Vector3(...target);
      const offset = new Spherical().setFromVector3(new Vector3(...eye).sub(centre));
      for (offset.phi = 0.01; offset.phi < Math.PI / 2; offset.phi += 0.05) {
        const from = new Vector3().setFromSpherical(offset).add(centre);
        expect(new Ray(from, centre.clone().sub(from).normalize()).intersectsBox(roof), `portrait ${portrait}, ${offset.phi} rad`).toBe(false);
      }
    }
  });
});

describe('upright phone', () => {
  it('sees the station along its length: over more than half the height, inside the width', () => {
    const camera = cameraAt(presetPose('overview', true), 390, 844);
    // The floor of the platform level at both ends of the box, and the gates.
    const [south, north, gates] = [[-150, 0, 0], [143, 0, 0], FACILITY_BOXES['GATE-1'].centre].map((p) => new Vector3(...(p as [number, number, number])).project(camera));
    for (const p of [north!, gates!]) expect(Math.max(Math.abs(p.x), Math.abs(p.y))).toBeLessThan(0.9);
    expect(north!.y - south!.y, 'more than half of the 2 units the view is high').toBeGreaterThan(1);
  });

  it('has the closed rooms south of the hall under the sheet when it shows the concourse, and both gate lines above it', () => {
    const camera = cameraAt(presetPose('floor-concourse', true), 390, 844);
    const y = (x: number, z: number): number => new Vector3(x, CONCOURSE_Y, z).project(camera).y;
    // The rig lifts the picture for the sheet (CameraRig, offsetY), so its edge lies here at −0.63.
    for (const z of [-2, 9]) expect(y(-49.7, z)).toBeLessThan(-0.63);
    for (const gate of ['GATE-1', 'GATE-2'] as const) expect(Math.abs(y(FACILITY_LAYOUT[gate].position[0], 0)), gate).toBeLessThan(0.5);
  });
});
