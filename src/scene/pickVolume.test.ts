import { Box3, Mesh, MeshBasicMaterial, Raycaster, Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import { FACILITY_IDS, type StationFacilityId } from '../assets/facilityIds';
import { PRESETS } from '../camera/presets';
import { FACILITY_BOXES, FACILITY_LAYOUT, type Vec3 } from './layout';
import { pickVolume } from './pickVolume';

function volume(id: StationFacilityId): Mesh {
  const mesh = new Mesh(pickVolume(id), new MeshBasicMaterial({ visible: false }));
  mesh.position.set(...FACILITY_BOXES[id].centre);
  mesh.updateMatrixWorld();
  return mesh;
}

function hits(id: StationFacilityId, from: Vec3, through: Vec3): boolean {
  const eye = new Vector3(...from);
  const ray = new Raycaster(eye, new Vector3(...through).sub(eye).normalize());
  return ray.intersectObject(volume(id)).length > 0;
}

/** A level ray along Z through the side of a facility, at (x, y) from its anchor. */
function hitsFromSide(id: StationFacilityId, x: number, y: number): boolean {
  const [ax, ay, az] = FACILITY_LAYOUT[id].position;
  return hits(id, [ax + x, ay + y, az + 20], [ax + x, ay + y, az]);
}

describe('pickVolume', () => {
  it.each(FACILITY_IDS)('%s keeps the centre of its hit box, where the popup points', (id) => {
    const centre = new Box3().setFromObject(volume(id)).getCenter(new Vector3());
    expect(centre.distanceTo(new Vector3(...FACILITY_BOXES[id].centre))).toBeLessThan(1e-5);
  });

  // Profiles measured on the escalator prop and SHELL-stairs (dist) and on the concourse primitive.
  it.each([
    ['ESC-P1', [[-5.5, 0.5], [-3.5, 0.5], [0, 2.7], [4, 5.5], [5.5, 5.6]]],
    ['ESC-C1', [[-5.5, 0.5], [-3, 1.5], [0, 2.8], [3, 4.2], [5.5, 5.2]]],
    ['STR-P1', [[-3.8, 0.1], [0, 0.2], [0, 3], [3.8, 5.6], [3.8, 0.2]]],
    ['STR-C1', [[-3.8, 0.1], [0, 2.8], [3.8, 5.2]]],
  ] as [StationFacilityId, [number, number][]][])('%s is hit on what is drawn', (id, points) => {
    for (const [x, y] of points) expect(hitsFromSide(id, x, y), `${x},${y}`).toBe(true);
  });

  it.each([
    ['ESC-P1', [[-5, 3], [-2, 5], [3, 1], [5.5, 2]]],
    ['ESC-C1', [[-5, 3], [-2, 5], [3, 1], [5.5, 2]]],
    ['STR-P1', [[-3, 3], [0, 5]]],
    ['STR-C1', [[-3, 3], [0, 5]]],
  ] as [StationFacilityId, [number, number][]][])('%s is not hit in the air of its box', (id, points) => {
    for (const [x, y] of points) expect(hitsFromSide(id, x, y), `${x},${y}`).toBe(false);
  });

  it.each([
    ['STR-P1', 'ESC-C2', [-53.2, 4.6, 0]],
    ['ESC-P1', 'ESC-P2', [-30.4, 2.6, -1.6]],
  ] as [StationFacilityId, StationFacilityId, Vec3][])('from the overview, a ray to the steps of %s misses the air of %s', (id, other, steps) => {
    expect(hits(id, PRESETS.overview.eye, steps)).toBe(true);
    expect(hits(other, PRESETS.overview.eye, steps)).toBe(false);
  });
});
