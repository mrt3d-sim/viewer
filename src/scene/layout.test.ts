import { describe, expect, it } from 'vitest';
import { FACILITY_IDS } from '../assets/anchors';
import type { StationFacilityId } from '../assets/facilityIds';
import {
  AMBIENT_FOOTPRINT,
  AMBIENT_PROPS,
  BOX_CENTRE_X,
  BOX_LENGTH,
  BOX_WIDTH,
  CONCOURSE_PUBLIC,
  CONCOURSE_Y,
  ESCALATOR_PROP_IDS,
  FACILITY_BOXES,
  FACILITY_LAYOUT,
  PASSAGES,
  PSD_YAW,
  PSD_Z,
  RAIL_Y,
  STREET_Y,
  TRACKBED_Z,
  TRACK_Z,
  WELLS,
  WIDE_GATES,
  containsRect,
  facilityRect,
  footprint,
  gateCabinets,
  grow,
  inRect,
  onOpeningRailing,
  overlaps,
  psdBayCentres,
  type AmbientPropId,
  type EntranceLetter,
  type Rect,
} from './layout';

describe('layout', () => {
  it('mirrors the v2 shell constants', () => {
    expect(TRACK_Z).toEqual({ 1: -6.6, 2: 6.6 });
    expect(RAIL_Y).toBe(-1.15);
    expect(PSD_Z).toEqual({ 1: -4.875, 2: 4.875 });
    expect(PSD_YAW).toEqual({ 1: 0, 2: Math.PI });
    expect(CONCOURSE_Y).toBe(8);
    expect(STREET_Y).toBe(18);
    expect(BOX_LENGTH).toBe(400);
    expect(BOX_WIDTH).toBe(20);
    expect(BOX_CENTRE_X).toBe(-56.8);
    expect(TRACKBED_Z).toEqual({ 1: [-9.7, -5], 2: [5, 9.7] });
  });

  it('has the public concourse and the six entrance passages', () => {
    expect(CONCOURSE_PUBLIC).toEqual([
      { x: [-140.32, -69.0], z: [-9.7, -2.5] },
      { x: [-140.32, -131.2], z: [-2.5, -1.25] },
      { x: [-69.0, 68.96], z: [-9.7, 9.7] },
    ]);
    expect(Object.keys(PASSAGES)).toEqual(['A', 'B', 'C', 'D', 'E', 'F']);
    expect(PASSAGES.A[1]).toEqual({ x: [-168.8, -140.32], z: [-24.86, -19.86] });
    // B: the neck, the forecourt, and a bay each for the escalator, the lift and the stair.
    expect(PASSAGES.B).toHaveLength(5);
    // F: a wall stands between the way in and the side of the stair; people turn round its south end.
    const inF = (x: number, z: number): boolean => PASSAGES.F.some((r) => inRect(r, x, z));
    expect([inF(50, 17), inF(50, 18.4), inF(50, 20), inF(59, 18.4), inF(42, 18.4)]).toEqual([true, false, true, false, true]);
  });

  it('has every street stair, escalator and lift in the passages of its entrance, and its well right over it', () => {
    const inside = (id: StationFacilityId, passages: readonly Rect[]): boolean => {
      const { x: [x0, x1], z: [z0, z1] } = facilityRect(id);
      return [x0 + 0.01, (x0 + x1) / 2, x1 - 0.01].every((x) => [z0 + 0.01, (z0 + z1) / 2, z1 - 0.01].every((z) => passages.some((r) => inRect(r, x, z))));
    };
    const of = { A: ['ESC-C1', 'STR-C1'], B: ['ESC-C2', 'STR-C2', 'LFT-3'], D: ['ESC-C3'], E: ['ESC-C4', 'STR-C3', 'LFT-2'], F: ['STR-C4'] } as const;
    for (const [letter, ids] of Object.entries(of)) for (const id of ids) expect(inside(id, PASSAGES[letter as EntranceLetter]), id).toBe(true);
    for (const id of FACILITY_IDS.filter((id) => /^(ESC|STR)-C/.test(id))) {
      const rect = facilityRect(id);
      expect(WELLS.filter((well) => containsRect(grow(well, 0.001), rect)), id).toHaveLength(1);
    }
  });

  it('has 24 PSD bay centres at a 5 m pitch', () => {
    const bays = psdBayCentres();
    expect(bays).toHaveLength(24);
    expect(bays[0]).toBe(-57.5);
    expect(bays.at(-1)).toBe(57.5);
    expect(bays[1]! - bays[0]!).toBe(5);
  });

  it('places 9 gate cabinets per gate array, GATE-2 turned round', () => {
    const g1 = gateCabinets('GATE-1');
    const g2 = gateCabinets('GATE-2');
    expect(g1).toHaveLength(9);
    expect(g2).toHaveLength(9);
    expect(g1[0]!.position.z).toBeCloseTo(-3.6);
    expect(g1.at(-1)!.position.z).toBeCloseTo(3.6);
    expect(g2[0]!.position.toArray()).toEqual([45.6, 8, -3.64]);
    expect(g2[0]!.yaw).toBe(Math.PI);
    expect(g2.at(-1)!.position.z).toBeCloseTo(3.56);
    for (const c of g1) expect([c.position.x, c.position.y, c.yaw]).toEqual([-44.3, 8, 0]);
    expect(WIDE_GATES['GATE-1']).toEqual({ position: [-44.3, 8, 5.1], yaw: 0 });
    expect(WIDE_GATES['GATE-2']).toEqual({ position: [45.6, 8, 5.1], yaw: Math.PI });
  });

  it('has a hit box for every facility', () => {
    for (const id of FACILITY_IDS) {
      const box = FACILITY_BOXES[id];
      expect(box, id).toBeDefined();
      expect(box!.size.every((s) => s > 0), id).toBe(true);
    }
  });

  it('sizes hit boxes from the shell facility list, swapping X and Z when turned ±90°', () => {
    expect(FACILITY_BOXES['ESC-P1']).toEqual({ size: [17.5, 8, 1.6], centre: [-31.16, 4, -1.4] });
    expect(FACILITY_BOXES['ESC-C1']).toEqual({ size: [21, 10, 1.6], centre: [-153.8, 13, -23.66] });
    expect(FACILITY_BOXES['ESC-C2']).toEqual({ size: [1.6, 10, 21], centre: [27.8, 13, -36] });
    expect(FACILITY_BOXES['STR-C2']).toEqual({ size: [2.4, 10, 21.6], centre: [34.1, 13, -35.7] });
    expect(FACILITY_BOXES['STR-P3']).toEqual({ size: [17.1, 8, 2.4], centre: [32.67, 4, 0] });
    expect(FACILITY_BOXES['LFT-1']).toEqual({ size: [2, 11, 2], centre: [19.36, 5.5, 0] });
    expect(FACILITY_BOXES['LFT-2']).toEqual({ size: [2, 13, 2], centre: [-38.8, 14.5, 21.6] });
    expect(FACILITY_BOXES['GATE-1']).toEqual({ size: [3, 1.2, 10.2], centre: [-44.3, 8.6, 1.05] });
    expect(FACILITY_BOXES['PSD-2']).toEqual({ size: [120, 2.4, 0.3], centre: [0, 1.2, 4.875] });
  });

  it('places the escalator prop only at the platform escalators', () => {
    expect(ESCALATOR_PROP_IDS).toEqual(['ESC-P1', 'ESC-P2']);
    for (const id of ['ESC-C1', 'ESC-C2', 'ESC-C3', 'ESC-C4']) {
      expect(ESCALATOR_PROP_IDS).not.toContain(id);
    }
  });

  it('tells the railings round voids and wells from the handrails inside them', () => {
    // dist/shell.glb: the void railing beside ESC-P1 and the well railing over STR-C2.
    expect(onOpeningRailing(-31, 9.1, -2.31)).toBe(true);
    expect(onOpeningRailing(32.8, 19.1, -30)).toBe(true);
    // STR-P1's handrail at its head, STR-C2's at the street and its end post on the concourse, the paid-area fence.
    expect(onOpeningRailing(-22.5, 8.9, -0.07)).toBe(false);
    expect(onOpeningRailing(33.03, 18.9, -46.4)).toBe(false);
    expect(onOpeningRailing(33.03, 8.5, -24.61)).toBe(false);
    expect(onOpeningRailing(0, 9.05, -6.74)).toBe(false);
  });

  it('places the v2 ambient props from placements.json', () => {
    expect(AMBIENT_PROPS['platform-bench']).toHaveLength(28);
    expect(AMBIENT_PROPS.tvm).toHaveLength(6);
    expect(AMBIENT_PROPS.planter).toHaveLength(8);
    expect(AMBIENT_PROPS['waste-bin']).toHaveLength(8);
    // Entrance B forecourt: planters 2.4 m apart against the west wall, a bin on each side.
    expect(AMBIENT_PROPS.planter.slice(4).map((p) => p.position.map((v) => +v.toFixed(6)))).toEqual([
      [40, 8, -25.28],
      [42.4, 8, -25.28],
      [54.8, 8, -25.28],
      [57.2, 8, -25.28],
    ]);
    expect(AMBIENT_PROPS['waste-bin'].slice(0, 2).map((p) => p.position)).toEqual([[40, 8, -18.15], [61, 8, -25.53]]);
    expect(AMBIENT_PROPS['crowd-wheelchair']).toHaveLength(6);
    for (const [id, poses] of Object.entries(AMBIENT_PROPS)) {
      for (const p of poses) expect([0, 8, 8.9], id).toContain(p.position[1]);
    }
  });

  it('stands every prop of the concourse on a public floor, clear of the stairs, escalators and lifts', () => {
    const floors = [...CONCOURSE_PUBLIC, ...Object.values(PASSAGES).flat()];
    const ids = FACILITY_IDS.filter((id) => FACILITY_LAYOUT[id].position[1] === CONCOURSE_Y && FACILITY_LAYOUT[id].kind !== 'gate');
    for (const [id, poses] of Object.entries(AMBIENT_PROPS)) {
      for (const { position: [x, y, z], yaw } of poses.filter(({ position }) => position[1] >= CONCOURSE_Y)) {
        const place = footprint(x, z, AMBIENT_FOOTPRINT[id as AmbientPropId], yaw);
        expect(floors.some((r) => inRect(r, x, z)), `${id} ${x} ${y} ${z}`).toBe(true);
        expect(ids.filter((other) => overlaps(place, facilityRect(other))), `${id} ${x} ${y} ${z}`).toEqual([]);
      }
    }
  });
});
