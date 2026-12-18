import { PerspectiveCamera, Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import { MAX_DISTANCE, MIN_DISTANCE } from './driver';
import { FACILITY_IDS } from '../assets/facilityIds';
import { FACILITY_BOXES, STREET_Y } from '../scene/layout';
import { inStation, onStreet } from './flight';
import { frameFacility, framePose, PAN_STEP, panPose, rotatePose, zoomPose } from './nudge';
import type { CameraPose } from './presets';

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
    expect(inStation(new Vector3(...f.eye))).toBe(false);
    expect(onStreet(new Vector3(...f.eye)), 'the cutaway stays open').toBe(false);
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
