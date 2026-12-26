import { Group, Mesh, PerspectiveCamera, Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import type { StationFacilityId } from '../assets/facilityIds';
import { fovFor } from '../camera/fov';
import { presetPose } from '../camera/presets';
import { FACILITY_BOXES, flightFoot, type Vec3 } from './layout';
import { projectPickPoint } from './pickPoint';
import { pickVolume } from './pickVolume';

const SIZE = { width: 390, height: 844 };

function facility(id: StationFacilityId): Group {
  const root = new Group();
  const hit = new Mesh(pickVolume(id));
  hit.position.set(...FACILITY_BOXES[id].centre);
  hit.userData = { pick: true, foot: flightFoot(id) };
  root.add(hit);
  root.updateMatrixWorld(true);
  return root;
}

function looking(eye: Vec3, target: Vec3): PerspectiveCamera {
  const camera = new PerspectiveCamera(fovFor(SIZE.width, SIZE.height), SIZE.width / SIZE.height, 0.1, 500);
  camera.position.set(...eye);
  camera.lookAt(...target);
  camera.updateMatrixWorld();
  return camera;
}

const inPicture = ({ x, y }: { x: number; y: number }): boolean => x > 0 && x < SIZE.width && y > 60 && y < SIZE.height;

describe('where a popover hangs', () => {
  it('knows the lower end of every stair and escalator, and that a lift has none', () => {
    const rounded = (id: StationFacilityId) => flightFoot(id)!.map((v) => Math.round(v * 1e6) / 1e6 + 0);
    expect(rounded('ESC-P2')).toEqual([-8.75, -4, 0]);
    expect(rounded('STR-P3')).toEqual([8.55, -4, 0]);
    expect(rounded('STR-C2')).toEqual([0, -5, 10.8]);
    expect(flightFoot('LFT-1')).toBeUndefined();
  });

  it('is the middle of an escalator while that fits', () => {
    const [camera, centre] = [looking([-30, 6, 12], [-5, 4, 0]), new Vector3(...FACILITY_BOXES['ESC-P2'].centre)];
    centre.project(camera);
    const p = projectPickPoint(facility('ESC-P2'), camera, SIZE, inPicture)!;
    expect([p.x, p.y]).toEqual([expect.closeTo(((centre.x + 1) / 2) * SIZE.width), expect.closeTo(((1 - centre.y) / 2) * SIZE.height)]);
  });

  it('is a point nearer to its foot where one looks at that, on an upright phone too', () => {
    const { eye, target } = presetPose('incident', true);
    const camera = looking(eye, target);
    const escalator = facility('ESC-P2');
    expect(inPicture(projectPickPoint(escalator, camera, SIZE)!), 'the middle').toBe(false);
    expect(inPicture(projectPickPoint(escalator, camera, SIZE, inPicture)!)).toBe(true);
  });

  it('is none where nothing of it fits, and never a second place on a lift', () => {
    const camera = looking([-30, 1.7, 4], [-60, 1.7, 4]);
    expect(projectPickPoint(facility('ESC-P2'), camera, SIZE, inPicture)).toBeNull();
    const [x, , z] = FACILITY_BOXES['LFT-1'].centre;
    expect(projectPickPoint(facility('LFT-1'), looking([x - 4, 1.7, z], [x, 0, z]), SIZE, inPicture)).toBeNull();
  });
});
