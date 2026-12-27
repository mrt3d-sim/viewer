import { describe, expect, it } from 'vitest';
import { FACILITY_IDS } from '../assets/anchors';
import type { StationFacilityId } from '../assets/facilityIds';
import {
  AMBIENT_FOOTPRINT,
  AMBIENT_PROPS,
  BOX_CENTRE_X,
  BOX_LENGTH,
  BOX_WIDTH,
  COLUMN_HEADS,
  CONCOURSE_PUBLIC,
  CONCOURSE_Y,
  ESCALATOR_PROP_IDS,
  FACILITY_BOXES,
  FACILITY_LAYOUT,
  HALL_COLUMNS,
  HALL_ROOMS,
  PASSAGES,
  PLATFORM_COLUMNS,
  PLATFORM_EDGE,
  PLATFORM_LENGTH,
  PSD_YAW,
  PSD_Z,
  RAIL_Y,
  SIDE_EXIT,
  SIDE_EXIT_RECT,
  STAIR_GROUPS,
  STREET_Y,
  TRACKBED_Z,
  TRACK_Z,
  VOIDS,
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
    expect(PLATFORM_LENGTH).toBe(125);
  });

  it('has the public concourse and the six entrance passages', () => {
    expect(CONCOURSE_PUBLIC).toEqual([
      { x: [-140.32, -49.7], z: [-9.7, -2.5] },
      { x: [-140.32, -131.2], z: [-2.5, -1.25] },
      { x: [-49.7, 52], z: [-9.7, 9.7] },
    ]);
    expect(Object.keys(PASSAGES)).toEqual(['A', 'B', 'C', 'D', 'E', 'F']);
    expect(PASSAGES.A[1]).toEqual({ x: [-168.8, -140.32], z: [-24.86, -19.86] });
    // B: the neck, the forecourt, and a bay each for the escalator, the lift and the stair.
    expect(PASSAGES.B).toHaveLength(5);
    // F: straight in from the hall, then left up the stair.
    const inF = (x: number, z: number): boolean => PASSAGES.F.some((r) => inRect(r, x, z));
    expect([inF(39, 12), inF(39, 18.4), inF(39, 20), inF(60, 20), inF(50, 17)]).toEqual([true, true, true, true, false]);
  });

  it('has every street stair, escalator and lift in the passages of its entrance, and its well right over it', () => {
    const inside = (id: StationFacilityId, passages: readonly Rect[]): boolean => {
      const { x: [x0, x1], z: [z0, z1] } = facilityRect(id);
      return [x0 + 0.01, (x0 + x1) / 2, x1 - 0.01].every((x) => [z0 + 0.01, (z0 + z1) / 2, z1 - 0.01].every((z) => passages.some((r) => inRect(r, x, z))));
    };
    const of = { A: ['ESC-C1', 'STR-C1'], B: ['ESC-C2', 'STR-C2', 'LFT-3'], D: ['ESC-C3', 'LFT-2'], E: ['ESC-C4', 'STR-C3'], F: ['STR-C4'] } as const;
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

  it('places two groups of 5 gate cabinets per gate line, the ticket office between them, GATE-2 turned round', () => {
    const [g1, g2] = [gateCabinets('GATE-1'), gateCabinets('GATE-2')];
    expect(g1.map((c) => +c.position.z.toFixed(2))).toEqual([-6.71, -5.81, -4.91, -4.01, -3.11, 3.15, 4.05, 4.95, 5.85, 6.75]);
    expect(g2.map((c) => +c.position.z.toFixed(2))).toEqual([-6.75, -5.85, -4.95, -4.05, -3.15, 3.11, 4.01, 4.91, 5.81, 6.71]);
    for (const c of g1) expect([c.position.x, c.position.y, c.yaw]).toEqual([-34.8, 8, 0]);
    for (const c of g2) expect([c.position.x, c.position.y, c.yaw]).toEqual([27.2, 8, Math.PI]);
    expect(WIDE_GATES['GATE-1']).toEqual({ position: [-34.8, 8, 8.25], yaw: 0 });
    expect(WIDE_GATES['GATE-2']).toEqual({ position: [27.2, 8, 8.25], yaw: Math.PI });
    for (const { position: { x, z } } of [...g1, ...g2]) expect(HALL_ROOMS.some((r) => inRect(r, x, z, -0.4)), `${x} ${z}`).toBe(false);
  });

  it('has three gates and a wide one at the side exit, turned so that one walks into the passage, and none of them in it', () => {
    const rects = [...SIDE_EXIT.cabinets, SIDE_EXIT.wide].map(({ position: [x, y, z], yaw }, i) => {
      expect([y, yaw]).toEqual([CONCOURSE_Y, Math.PI / 2]);
      return footprint(x, z, i < 3 ? [1.6, 0.3] : [2, 1.5], yaw);
    });
    const ends = (axis: 'x' | 'z') => [Math.min(...rects.map((r) => r[axis][0])), Math.max(...rects.map((r) => r[axis][1]))].map((v) => +v.toFixed(3));
    expect({ x: ends('x'), z: ends('z') }).toEqual(SIDE_EXIT_RECT);
    // From one to the next as in the gate lines: a lane of 0.6 m, and the rail of the fence is as far out as they are.
    rects.slice(1).forEach(({ x }, i) => expect(x[0] - rects[i]!.x[1]).toBeCloseTo(0.6));
    expect(SIDE_EXIT_RECT.z[0]).toBe(-7.225);
  });

  it('stands columns in pairs from gate line to gate line, on the platform right under those of the hall, clear of the stairs, gates and offices', () => {
    const middles = (rects: readonly Rect[]) => rects.map(({ x, z }) => `${((x[0] + x[1]) / 2).toFixed(2)} ${((z[0] + z[1]) / 2).toFixed(1)}`);
    expect(HALL_COLUMNS).toHaveLength(14);
    expect(PLATFORM_COLUMNS).toHaveLength(24);
    expect(middles(HALL_COLUMNS).slice(0, 4)).toEqual(['-45.13 -2.5', '-45.13 2.5', '-24.47 -2.5', '-24.47 2.5']);
    expect(middles(HALL_COLUMNS).at(-1)).toBe('37.53 2.5');
    expect(middles(PLATFORM_COLUMNS)).toEqual(expect.arrayContaining(middles(HALL_COLUMNS)));
    for (const [columns, floor] of [[HALL_COLUMNS, CONCOURSE_Y], [PLATFORM_COLUMNS, 0]] as const) {
      const taken = FACILITY_IDS.filter((id) => FACILITY_LAYOUT[id].position[1] === floor).map(facilityRect);
      for (const c of columns) {
        expect([...taken, ...(floor ? [...HALL_ROOMS, ...VOIDS] : [])].filter((r) => overlaps(r, c)), JSON.stringify(c)).toEqual([]);
        if (!floor) expect(c.x[1]).toBeLessThan(PLATFORM_LENGTH / 2);
        if (!floor) expect(Math.abs(c.z[1])).toBeLessThan(PLATFORM_EDGE);
      }
    }
  });

  it('has walls from the side of every opening over the platform stairs to the columns, and across the end under the head', () => {
    expect(STAIR_GROUPS.map(({ x, z }) => [...x, ...z].map((v) => +v.toFixed(3)))).toEqual([
      [-35.6, -17.975, -1.925, 1.925],
      [-14.196, 3.525, -1.925, 1.925],
      [10.275, 27.8, -1.925, 1.925],
    ]);
    STAIR_GROUPS.forEach(({ z }, i) => expect(z[1] - VOIDS[i]!.z[1]).toBeCloseTo(0.125));
    expect(Math.min(...PLATFORM_COLUMNS.map((c) => Math.min(...c.z.map(Math.abs))))).toBeCloseTo(STAIR_GROUPS[0]!.z[1]);
    // A round column touches the wall in one line only, in its middle.
    for (const { x: [a, b] } of STAIR_GROUPS) for (const middle of PLATFORM_COLUMNS.map((c) => (c.x[0] + c.x[1]) / 2).filter((x) => x > a - 0.6 && x < b + 0.6))
      expect(middle > a + 0.02 && middle < b - 0.02, `a slit beside the column at ${middle}`).toBe(true);
  });

  it('has a square plate round the head of every column of the platform, a joint under the blades or the bare ceiling, which ends at the wall round the stairs', () => {
    const middles = COLUMN_HEADS.map((head, i) => {
      const column = PLATFORM_COLUMNS[i]!;
      const x = (column.x[0] + column.x[1]) / 2;
      expect(containsRect(grow(head, 1e-6), column), `${x}`).toBe(true);
      expect(head.x[1] - head.x[0]).toBeCloseTo(1.56);
      // Nothing of it shows in a stairwell, nor in the shaft of the lift.
      expect([...STAIR_GROUPS, facilityRect('LFT-1')].filter((r) => overlaps(grow(head, -1e-6), r)), `${x}`).toEqual([]);
      const [inner, outer] = head.z.map(Math.abs).sort((a, b) => a - b);
      // The blades end 3.3 m from the middle, the light rows begin at 3.45 m (../assets/params/shell.yaml).
      expect(outer! > 3.3 && outer! < 3.32, `${x} ${outer}`).toBe(true);
      return { x: +x.toFixed(1), inner: +inner!.toFixed(3), y: +head.y.toFixed(3) };
    });
    const at = (wanted: (head: (typeof middles)[number]) => boolean): number[] => [...new Set(middles.filter(wanted).map(({ x }) => x))];
    expect(middles).toHaveLength(PLATFORM_COLUMNS.length);
    expect(at(({ inner }) => inner === 1.925)).toEqual([-34.8, -24.5, -14.1, -3.8, 16.9, 27.2]);
    expect(at(({ inner }) => inner === 1.72)).toEqual([-55.5, -45.1, 6.5, 37.5, 47.9, 58.2]);
    // The blades of dist/shell.glb leave out x -33.3 to -18.1, -11.9 to 3.3, 5.9 to 7.9 and 10.5 to 25.7.
    expect(at(({ y }) => y === 3.39)).toEqual([-24.5, -3.8, 6.5, 16.9]);
    expect(at(({ y }) => y === 3.29)).toEqual([-55.5, -45.1, -34.8, -14.1, 27.2, 37.5, 47.9, 58.2]);
  });

  it('opens the concourse floor over the stairs and escalators whose heads are in line, and round the lift', () => {
    const groups: StationFacilityId[][] = [['ESC-P1', 'STR-P1'], ['ESC-P2', 'STR-P2'], ['STR-P3'], ['LFT-1']];
    expect(VOIDS).toHaveLength(groups.length);
    groups.forEach((ids, i) => {
      const units = ids.map(facilityRect);
      const head = ids[0] === 'STR-P3' ? 0 : 1;
      for (const r of units) expect(VOIDS[i]!.x[head], ids[0]).toBeCloseTo(r.x[head]);
      expect(VOIDS[i]!.z[0], ids[0]).toBeCloseTo(Math.min(...units.map((r) => r.z[0])));
      expect(VOIDS[i]!.z[1], ids[0]).toBeCloseTo(Math.max(...units.map((r) => r.z[1])));
    });
  });

  it('has a hit box for every facility', () => {
    for (const id of FACILITY_IDS) {
      const box = FACILITY_BOXES[id];
      expect(box, id).toBeDefined();
      expect(box!.size.every((s) => s > 0), id).toBe(true);
    }
  });

  it('sizes hit boxes from the shell facility list, swapping X and Z when turned ±90°', () => {
    expect(FACILITY_BOXES['ESC-P1']).toEqual({ size: [17.5, 8, 1.6], centre: [-26.85, 4, -1] });
    expect(FACILITY_BOXES['ESC-C1']).toEqual({ size: [21, 10, 1.6], centre: [-153.8, 13, -23.66] });
    expect(FACILITY_BOXES['ESC-C2']).toEqual({ size: [1.6, 10, 21], centre: [27.8, 13, -36] });
    expect(FACILITY_BOXES['STR-C2']).toEqual({ size: [2.4, 10, 21.6], centre: [34.1, 13, -35.7] });
    expect(FACILITY_BOXES['STR-P3']).toEqual({ size: [17.1, 8, 3.6], centre: [18.95, 4, 0] });
    expect(FACILITY_BOXES['LFT-1']).toEqual({ size: [2, 11, 2], centre: [6.9, 5.5, 0] });
    expect(FACILITY_BOXES['LFT-2']).toEqual({ size: [2, 13, 2], centre: [-38.8, 14.5, 21.6] });
    expect(FACILITY_BOXES['GATE-1']).toEqual({ size: [3, 1.2, 16.5], centre: [-34.8, 8.6, 1.05] });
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
    expect(onOpeningRailing(-25, 9.1, -1.91)).toBe(true);
    expect(onOpeningRailing(32.8, 19.1, -30)).toBe(true);
    // STR-P1's handrail at its head, STR-C2's at the street and its end post on the concourse, the paid-area fence.
    expect(onOpeningRailing(-18.19, 8.9, -0.07)).toBe(false);
    expect(onOpeningRailing(33.03, 18.9, -46.4)).toBe(false);
    expect(onOpeningRailing(33.03, 8.5, -24.61)).toBe(false);
    expect(onOpeningRailing(0, 9.05, -7.2)).toBe(false);
  });

  it('places the v2 ambient props from placements.json', () => {
    // One row of four benches on the centreline, every 5.0 m, and one bench in the north.
    expect(AMBIENT_PROPS['platform-bench'].map((p) => p.position)).toEqual([-56.5, -51.5, -46.5, -41.5, 51.1].map((x) => [x, 0, 0]));
    expect(AMBIENT_PROPS.tvm).toHaveLength(6);
    expect(AMBIENT_PROPS.planter).toHaveLength(8);
    expect(AMBIENT_PROPS['waste-bin']).toHaveLength(7);
    // Entrance B forecourt: planters 2.4 m apart against both walls, a bin against the west one.
    expect(AMBIENT_PROPS.planter.slice(4).map((p) => p.position.map((v) => +v.toFixed(6)))).toEqual([
      [37.4, 8, -25.28],
      [39.8, 8, -25.28],
      [27.2, 8, -18.4],
      [29.6, 8, -18.4],
    ]);
    expect(AMBIENT_PROPS['waste-bin'].filter(({ position: [, , z] }) => z < -10).map((p) => p.position)).toEqual([[42.4, 8, -25.53]]);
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
