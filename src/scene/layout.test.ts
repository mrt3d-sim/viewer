import { describe, expect, it } from 'vitest';
import { FACILITY_IDS } from '../assets/anchors';
import {
  BENCHES,
  ESCALATOR_PROP_IDS,
  FACILITY_BOXES,
  PSD_YAW,
  PSD_Z,
  RAIL_Y,
  STREET_Y,
  TRACK_Z,
  gateCabinets,
  psdBayCentres,
} from './layout';

describe('layout', () => {
  it('places tracks, rails and PSD lines', () => {
    expect(TRACK_Z).toEqual({ 1: -6.6, 2: 6.6 });
    expect(RAIL_Y).toBe(-1.15);
    expect(PSD_Z).toEqual({ 1: -4.875, 2: 4.875 });
    expect(PSD_YAW).toEqual({ 1: 0, 2: Math.PI });
    expect(STREET_Y).toBe(11.5);
  });

  it('has 24 PSD bay centres at a 5 m pitch', () => {
    const bays = psdBayCentres();
    expect(bays).toHaveLength(24);
    expect(bays[0]).toBe(-57.5);
    expect(bays.at(-1)).toBe(57.5);
    expect(bays[1]! - bays[0]!).toBe(5);
  });

  it('places 9 gate cabinets per gate array', () => {
    const g1 = gateCabinets('GATE-1');
    const g2 = gateCabinets('GATE-2');
    expect(g1).toHaveLength(9);
    expect(g2).toHaveLength(9);
    expect(g1[0]!.z).toBeCloseTo(-11.6);
    expect(g1.at(-1)!.z).toBeCloseTo(-4.4);
    expect(g2[0]!.z).toBeCloseTo(4.4);
    expect(g2.at(-1)!.z).toBeCloseTo(11.6);
    for (const c of [...g1, ...g2]) {
      expect(c.x).toBe(-30);
      expect(c.y).toBe(6);
    }
  });

  it('has a hit box for every facility', () => {
    for (const id of FACILITY_IDS) {
      const box = FACILITY_BOXES[id];
      expect(box, id).toBeDefined();
      expect(box!.size.every((s) => s > 0), id).toBe(true);
    }
  });

  it('sizes hit boxes from the shell facility list', () => {
    expect(FACILITY_BOXES['ESC-P2']).toEqual({ size: [12, 6, 1.6], centre: [-30, 3, 1.6] });
    expect(FACILITY_BOXES['ESC-C1']).toEqual({ size: [12, 5.5, 1.6], centre: [-60, 8.75, -2.5] });
    expect(FACILITY_BOXES['STR-C2']).toEqual({ size: [8, 5.5, 2.4], centre: [45, 8.75, 2.5] });
    expect(FACILITY_BOXES['STR-P3']).toEqual({ size: [8, 6, 2.4], centre: [0, 3, 0] });
    expect(FACILITY_BOXES['LFT-1']).toEqual({ size: [2, 6, 2], centre: [15, 3, 0] });
    expect(FACILITY_BOXES['GATE-1']).toEqual({ size: [3, 1.2, 8], centre: [-30, 6.6, -8] });
    expect(FACILITY_BOXES['PSD-2']).toEqual({ size: [120, 2.4, 0.3], centre: [0, 1.2, 4.875] });
  });

  it('places the escalator prop only at the platform escalators', () => {
    expect(ESCALATOR_PROP_IDS).toEqual(['ESC-P1', 'ESC-P2', 'ESC-P3', 'ESC-P4']);
    for (const id of ['ESC-C1', 'ESC-C2', 'ESC-C3', 'ESC-C4']) {
      expect(ESCALATOR_PROP_IDS).not.toContain(id);
    }
  });

  it('places two benches facing the tracks', () => {
    expect(BENCHES).toEqual([
      { position: [8, 0, -2.5], yaw: Math.PI },
      { position: [8, 0, 2.5], yaw: 0 },
    ]);
  });
});
