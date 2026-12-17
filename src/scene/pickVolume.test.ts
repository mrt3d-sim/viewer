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

function hitYs(id: StationFacilityId, from: Vec3, through: Vec3): number[] {
  const eye = new Vector3(...from);
  const ray = new Raycaster(eye, new Vector3(...through).sub(eye).normalize());
  return ray.intersectObject(volume(id)).map((h) => h.point.y);
}

function hits(id: StationFacilityId, from: Vec3, through: Vec3): boolean {
  return hitYs(id, from, through).length > 0;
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

  // Fractions along the run (0 = lower end) and heights as a share of the rise, on the drawn steps.
  it.each(['ESC-P1', 'ESC-C4', 'STR-P1', 'STR-C3'] as StationFacilityId[])('%s is hit on what is drawn', (id) => {
    const { length } = FACILITY_LAYOUT[id];
    const rise = FACILITY_BOXES[id].size[1];
    for (const [f, h] of [[0.03, 0.05], [0.5, 0.45], [0.97, 0.95]]) {
      expect(hitsFromSide(id, (f! - 0.5) * length, h! * rise), `${f},${h}`).toBe(true);
    }
  });

  it.each(['ESC-P1', 'ESC-C4', 'STR-P1', 'STR-C3'] as StationFacilityId[])('%s is not hit in the air of its box', (id) => {
    const { length } = FACILITY_LAYOUT[id];
    const rise = FACILITY_BOXES[id].size[1];
    for (const [f, h] of [[0.1, 0.6], [0.3, 0.9]]) {
      expect(hitsFromSide(id, (f! - 0.5) * length, h! * rise), `${f},${h}`).toBe(false);
    }
  });

  // assets handoff: flights of 12 risers (3.3 m, 2 m up), landings 1.2 m deep.
  it.each(['STR-P1', 'STR-C2', 'STR-C3'] as StationFacilityId[])('%s covers every flight and landing up to the handrail', (id) => {
    const { length, rotationDeg, position: [x, y, z] } = FACILITY_LAYOUT[id];
    const a = (rotationDeg * Math.PI) / 180;
    for (let flight = 1; flight * 2 < FACILITY_BOXES[id].size[1]; flight++) {
      for (const run of [flight * 4.5 - 1.2, flight * 4.5]) {
        const along = run - length / 2;
        const at: Vec3 = [x + Math.cos(a) * along, 0, z - Math.sin(a) * along];
        const top = Math.max(...hitYs(id, [at[0], y + 30, at[2]], at)) - y - flight * 2;
        expect(top, `landing ${flight}`).toBeGreaterThan(0.5);
        expect(top, `landing ${flight}`).toBeLessThan(1.7);
      }
    }
  });

  // Handrail of STR-C1 in dist/shell.glb, on the side of ESC-C1: 1.22 m at the foot, 2.15 m over the first flight.
  it('a click on the near handrail of STR-C1 from the Entrance A view is on the stair', () => {
    for (const rail of [[-210.6, 9.5, 22.14], [-211.9, 10.15, 22.14], [-214.2, 10.94, 22.14]] as Vec3[]) {
      const [near] = new Raycaster(
        new Vector3(...PRESETS['ent-a'].eye),
        new Vector3(...rail).sub(new Vector3(...PRESETS['ent-a'].eye)).normalize(),
      ).intersectObject(volume('STR-C1'));
      const reach = new Vector3(...rail).distanceTo(new Vector3(...PRESETS['ent-a'].eye));
      expect(near?.distance ?? Infinity, `${rail}`).toBeLessThan(reach + 0.05);
    }
  });

  it('turns ESC-C2 (−90°) so it rises along +Z inside its well', () => {
    const box = new Box3().setFromObject(volume('ESC-C2'));
    expect(box.min.z).toBeCloseTo(19.5);
    expect(box.max.z).toBeCloseTo(40.5);
    expect(box.min.x).toBeCloseTo(62.42);
    expect(box.max.x).toBeCloseTo(64.02);
    const down = (z: number) => hitYs('ESC-C2', [63.22, 30, z], [63.22, 0, z]);
    expect(Math.max(...down(40))).toBeGreaterThan(16);
    const low = down(20);
    expect(low.length).toBeGreaterThan(0);
    expect(Math.max(...low)).toBeLessThan(11);
  });

  it.each([
    ['ESC-P1', 'STR-P1', [-31.16, 5.1, -1.4]],
    ['ESC-P2', 'STR-P2', [-3.38, 5.1, -1.4]],
  ] as [StationFacilityId, StationFacilityId, Vec3][])('from the overview, a ray to the steps of %s misses the air of %s', (id, other, steps) => {
    expect(hits(id, PRESETS.overview.eye, steps)).toBe(true);
    expect(hits(other, PRESETS.overview.eye, steps)).toBe(false);
  });
});
