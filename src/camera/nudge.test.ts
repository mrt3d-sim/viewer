import { PerspectiveCamera, Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import { lerpPose, MAX_DISTANCE, MIN_DISTANCE } from './driver';
import { FACILITY_IDS } from '../assets/facilityIds';
import { ENTRANCE_VIEWS, INSIDE_VIEWS, MAIN_VIEWS } from '../hud/views';
import { CONCOURSE_Y, FACILITY_BOXES, HALL_COLUMNS, HALL_ROOMS, inRect, PLATFORM_COLUMNS, PLATFORM_FACILITIES, PLATFORM_ENDS, PLATFORM_SIDES, STREET_Y, TRACK_Z } from '../scene/layout';
import { roomOf, standingAt, streetAt } from './flight';
import { frameFacility, framePose, PAN_STEP, panPose, ROTATE_STEP, rotatePose, turnPose, ZOOM_STEP, zoomPose } from './nudge';
import { presetPose, type CameraPose, type PresetId } from './presets';

const P: CameraPose = { eye: [10, 5, 0], target: [0, 0, 0] };
const dist = (p: CameraPose) => Math.hypot(p.eye[0] - p.target[0], p.eye[1] - p.target[1], p.eye[2] - p.target[2]);

describe('camera nudges', () => {
  it('zoom scales the distance and clamps to the controls limits', () => {
    expect(dist(zoomPose(P, 0.5))).toBeCloseTo(dist(P) / 2);
    expect(zoomPose(P, 0.5).target).toEqual(P.target);
    expect(dist(zoomPose(P, 1e-6))).toBeCloseTo(MIN_DISTANCE);
    expect(dist(zoomPose(P, 1e6))).toBeCloseTo(MAX_DISTANCE);
  });

  it('rotate keeps target, height and distance', () => {
    const r = rotatePose(P, Math.PI / 2);
    expect(r.target).toEqual(P.target);
    expect(r.eye[1]).toBe(5);
    expect(dist(r)).toBeCloseTo(dist(P));
    expect(r.eye[0]).toBeCloseTo(0);
    expect(Math.abs(r.eye[2])).toBeCloseTo(10);
  });

  it('pan moves eye and target by the same horizontal vector', () => {
    const fwd = panPose(P, 0, 1);
    const step = dist(P) * PAN_STEP;
    expect(fwd.target[0]).toBeCloseTo(-step);
    expect(fwd.eye[0] - fwd.target[0]).toBeCloseTo(10);
    expect(fwd.eye[1]).toBe(5);
    const right = panPose(P, 1, 0);
    // Looking along −x, the screen's right is −z.
    expect(right.target[2]).toBeCloseTo(-step);
  });

  it('frame looks at the object from the current bearing', () => {
    const f = framePose([100, 1, 4], P);
    expect(f.target).toEqual([100, 1, 4]);
    expect(f.eye[0]).toBeGreaterThan(100);
    expect(f.eye[2]).toBeCloseTo(4);
    expect(f.eye[1]).toBeGreaterThan(1);
  });

  it.each(FACILITY_IDS)('frames %s from above the street, where the shell is cut away, its whole box in view', (id) => {
    const { centre, size } = FACILITY_BOXES[id];
    const f = frameFacility(id);
    expect(f.target).toEqual(centre);
    expect(f.eye[1]).toBeGreaterThan(STREET_Y);
    expect(roomOf(new Vector3(...f.eye))).toBeNull();
    expect(streetAt(f), 'the cutaway stays open').toBeNull();
    if (id.startsWith('PSD')) return; // 120 m of screen doors do not fit
    const camera = new PerspectiveCamera(50, 1440 / 900, 0.1, 2000);
    camera.position.set(...f.eye);
    camera.lookAt(...f.target);
    camera.updateMatrixWorld();
    for (const sx of [-1, 1]) for (const sy of [-1, 1]) for (const sz of [-1, 1]) {
      const p = new Vector3(centre[0] + (sx * size[0]) / 2, centre[1] + (sy * size[1]) / 2, centre[2] + (sz * size[2]) / 2).project(camera);
      expect(Math.max(Math.abs(p.x), Math.abs(p.y))).toBeLessThan(0.9);
    }
  });
});

describe('a turn by the toolbar or the keys', () => {
  const angle = (a: CameraPose, b: CameraPose): number => new Vector3(...a.target).sub(new Vector3(...a.eye)).angleTo(new Vector3(...b.target).sub(new Vector3(...b.eye)));
  const INDOORS: PresetId[] = [...[...MAIN_VIEWS, ...ENTRANCE_VIEWS, ...INSIDE_VIEWS].map((v) => v.id).filter((id) => id !== 'overview'), 'incident', 'arrival-1', 'arrival-2', 'train-1', 'train-2'];
  const cases = INDOORS.flatMap((id) => [false, true].map((portrait) => [id, portrait] as const));

  const ON_PLATFORM = [...PLATFORM_FACILITIES, ...PLATFORM_COLUMNS, ...PLATFORM_ENDS, ...PLATFORM_SIDES];

  it.each(cases)('from "%s" (portrait %s) stops before a wall, a column, a screen door, a stair and the side of the train, on both sides', (id, portrait) => {
    for (const dir of [1, -1]) {
      let pose = presetPose(id, portrait);
      expect(roomOf(new Vector3(...pose.eye)), 'stands in a room').not.toBeNull();
      for (let press = 1; press <= 24; press++) {
        const next = turnPose(pose, dir * ROTATE_STEP);
        for (let t = 0; t <= 1; t += 0.05) {
          const { eye } = lerpPose(pose, next, t);
          const at = `${dir > 0 ? 'right' : 'left'}, press ${press}: ${eye.map((v) => v.toFixed(1)).join(' ')}`;
          for (const [a, b] of [[0.1, 0], [-0.1, 0], [0, 0.1], [0, -0.1]] as const) expect(roomOf(new Vector3(eye[0] + a, eye[1], eye[2] + b)), at).not.toBeNull();
          if (id.startsWith('train')) expect(Math.abs(Math.abs(eye[2]) - TRACK_Z[2]), at).toBeLessThan(1.3);
          expect((eye[1] < CONCOURSE_Y ? ON_PLATFORM : [...HALL_ROOMS, ...HALL_COLUMNS]).some((r) => inRect(r, eye[0], eye[2], -0.1)), at).toBe(false);
        }
        pose = next;
      }
    }
  });

  it.each(cases)('from "%s" (portrait %s) has no column before what it looks at, neither at once nor after one press', (id, portrait) => {
    const view = presetPose(id, portrait);
    for (const { eye, target } of [view, turnPose(view, ROTATE_STEP), turnPose(view, -ROTATE_STEP)]) {
      const between = Array.from({ length: 50 }, (_, i) => new Vector3(...eye).lerp(new Vector3(...target), i / 50));
      expect(between.filter(({ x, y, z }) => (y < CONCOURSE_Y ? PLATFORM_COLUMNS : HALL_COLUMNS).some((r) => inRect(r, x, z)))).toEqual([]);
    }
  });

  /** Something stands right beside these eyes (on an upright phone: true): the wall over the track, the side of the train, a screen door. */
  const SHORT_TURN = new Set(['platform true', ...['arrival-1', 'arrival-2', 'train-1', 'train-2'].flatMap((id) => [`${id} false`, `${id} true`])]);

  it.each(cases)('from "%s" (portrait %s) one press turns a whole step to both sides, and one press of zoom out leaves the eye in its room and in nothing', (id, portrait) => {
    const view = presetPose(id, portrait);
    const whole = [1, -1].every((dir) => angle(turnPose(view, dir * ROTATE_STEP), view) > 0.9 * ROTATE_STEP);
    expect(whole, 'whole step').toBe(!SHORT_TURN.has(`${id} ${portrait}`));
    const { eye } = zoomPose(view, 1 / ZOOM_STEP);
    expect(roomOf(new Vector3(...eye)), eye.join(' ')).toBe(roomOf(new Vector3(...view.eye)));
    expect(standingAt(eye[1]).some((r) => inRect(r, eye[0], eye[2])), eye.join(' ')).toBe(false);
  });

  it.each([['arrival-1'], ['arrival-2']] as const)('beside the card of the tour, in a low window, "%s" turns to both sides and steps back within the tunnel', (id) => {
    const view = presetPose(id, false, 844, 390);
    expect(view).not.toEqual(presetPose(id, true));
    for (const pose of [view, turnPose(view, ROTATE_STEP), turnPose(view, -ROTATE_STEP), zoomPose(view, 1 / ZOOM_STEP)]) {
      expect(roomOf(new Vector3(...pose.eye)), pose.eye.join(' ')).toBe(roomOf(new Vector3(...view.eye)));
      expect(ON_PLATFORM.some((r) => inRect(r, pose.eye[0], pose.eye[2], -0.1)), pose.eye.join(' ')).toBe(false);
    }
  });

  it.each([[false], [true]])('from the outage view one gets nearer, and two presses of zoom out keep the eye clear of the walls, portrait %s', (portrait) => {
    const view = presetPose('incident', portrait);
    const metres = ({ eye, target }: CameraPose): number => new Vector3(...eye).distanceTo(new Vector3(...target));
    expect(metres(zoomPose(view, ZOOM_STEP))).toBeLessThan(0.85 * metres(view));
    let pose = view;
    for (let press = 1; press <= 2; press++) {
      pose = zoomPose(pose, 1 / ZOOM_STEP);
      const { eye } = pose;
      expect(roomOf(new Vector3(...eye)), `press ${press}: ${eye.join(' ')}`).toBe(roomOf(new Vector3(...view.eye)));
      expect(standingAt(eye[1]).some((r) => inRect(r, eye[0], eye[2], -0.1)), `press ${press}: ${eye.join(' ')}`).toBe(false);
    }
  });

  it('stops at the side of the train too for an eye that is nearer to it than the gap', () => {
    let pose: CameraPose = { eye: [18.97, 1.6, -7.81], target: [13.6, 1.47, -6.4] };
    for (let press = 0; press < 24; press++) {
      pose = turnPose(pose, ROTATE_STEP);
      expect(Math.abs(pose.eye[2] - TRACK_Z[1]), `press ${press + 1}`).toBeLessThan(1.41);
    }
  });

  it('is a whole step where nothing stands in the way', () => {
    for (const p of [P, presetPose('paid', false), presetPose('street-a', false)]) expect(angle(turnPose(p, -ROTATE_STEP), rotatePose(p, -ROTATE_STEP))).toBeCloseTo(0);
    expect(turnPose(P, ROTATE_STEP)).toEqual(rotatePose(P, ROTATE_STEP));
  });
});
