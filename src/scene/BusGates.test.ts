import { BoxGeometry, Group, Mesh, MeshBasicMaterial, Raycaster, Vector3 } from 'three';
import { expect, it } from 'vitest';
import { busGates } from './BusGates';
import { CONCOURSE_Y, inRect, PASSAGES, WELLS } from './layout';

const part = (name: string): Mesh => Object.assign(new Mesh(new BoxGeometry(), new MeshBasicMaterial()), { name });
const [steel, glass, dark] = [part('ticket-gate-body'), part('ticket-gate-flap-a-panel'), part('ticket-gate-top')];
const meshes = busGates(new Group().add(steel, glass, dark));

const corners = meshes.flatMap(({ geometry: { attributes } }) => Array.from({ length: attributes['position']!.count }, (_, i) => new Vector3().fromBufferAttribute(attributes['position']!, i)));
const stair = WELLS.find((r) => r.x[1] === PASSAGES.C[0]!.x[0])!;
/** What a line along the lane between two cabinets meets, `high` over the floor. */
const hits = (z: number, high: number): number =>
  new Raycaster(new Vector3(stair.x[1] + 0.1, CONCOURSE_Y + high, z), new Vector3(1, 0, 0), 0, 8).intersectObjects(meshes).length;

it('is made of what the gates of the station are made of: no other material, one mesh for each', () => {
  expect(new Set(meshes.map((m) => m.material))).toEqual(new Set([steel, glass, dark].map((m) => m.material)));
  expect(meshes).toHaveLength(3);
});

it('stands on the floor of the link to Entrance C and leaves 2.5 m before the stair free', () => {
  for (const { x, y, z } of corners) {
    expect(inRect(PASSAGES.C[0]!, x, z, -0.01), `${x} ${z}`).toBe(true);
    expect(y).toBeGreaterThan(CONCOURSE_Y - 0.001);
    expect(y).toBeLessThan(CONCOURSE_Y + 1.1);
    expect(x < stair.x[1] + 2.5 && z > stair.z[0] && z < stair.z[1], `${x} ${z}`).toBe(false);
  }
  expect(Math.min(...corners.map(({ y }) => y))).toBeCloseTo(CONCOURSE_Y);
});

it('has two lanes of the width of a person, each closed by one arm', () => {
  const middle = (stair.z[0] + stair.z[1]) / 2;
  for (const lane of [middle - 0.435, middle + 0.435]) {
    for (const off of [-0.25, 0, 0.25]) expect(hits(lane + off, 0.3), `${lane + off}`).toBe(0);
    expect(hits(lane, 0.9)).toBeGreaterThan(0);
  }
});
