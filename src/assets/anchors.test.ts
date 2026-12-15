import { Object3D, Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import { ENTRANCE_IDS, FACILITY_IDS, layoutAnchors, readAnchors, STREET_LIFT_IDS } from './anchors';

const POSITIONS: Record<string, [number, number, number]> = {
  'ESC-C1': [-221, 8, 21.06], 'ESC-C2': [63.22, 8, 30], 'ESC-C3': [-97, 8, -21.46], 'ESC-C4': [-39.3, 8, -21],
  'ESC-P1': [-31.16, 0, -2.4], 'ESC-P2': [-3.38, 0, -2.4], 'ESC-P3': [-31.16, 0, -0.4], 'ESC-P4': [-3.38, 0, -0.4],
  'STR-C1': [-220.5, 8, 23.46], 'STR-C2': [33.64, 8, 29.5],
  'STR-P1': [-31.16, 0, 2], 'STR-P2': [-3.38, 0, 2], 'STR-P3': [33.22, 0, 0], 'STR-P4': [33.22, 0, -2.4], 'STR-P5': [33.22, 0, 2.4],
  'LFT-1': [19.36, 0, 0], 'GATE-1': [-44.3, 8, -1.05], 'GATE-2': [45.6, 8, -1.05], 'PSD-1': [0, 0, -5], 'PSD-2': [0, 0, 5],
  'ENT-A': [-233, 18, 22.36], 'ENT-B': [63.22, 18, 42], 'ENT-C': [-180.16, 18, -33.5],
  'ENT-D': [-109, 18, -21.46], 'ENT-E': [-27, 18, -22.2], 'ENT-F': [85, 18, -20.35],
  'LIFT-STREET-B': [48.66, 8, 27.15], 'LIFT-STREET-DE': [-59.24, 8, -22.16],
};
/** shell.yaml rotation_deg of the turned nodes. */
const TURNS: Record<string, number> = {
  'ESC-C1': 180, 'ESC-C2': -90, 'ESC-C3': 180, 'STR-C1': 180, 'STR-C2': -90, 'LFT-1': -90, 'GATE-1': 90, 'GATE-2': 90,
  'ENT-A': 180, 'ENT-B': -90, 'ENT-C': 90, 'ENT-D': 180, 'LIFT-STREET-B': -90,
};
const ALL_IDS = [...FACILITY_IDS, ...ENTRANCE_IDS, ...STREET_LIFT_IDS];

function shellTree(): Object3D {
  const scene = new Object3D();
  const root = new Object3D();
  root.position.set(0, 0, 0);
  scene.add(root);
  for (const [name, p] of Object.entries(POSITIONS)) {
    const n = new Object3D();
    n.name = name;
    n.position.set(...p);
    n.rotation.y = ((TURNS[name] ?? 0) * Math.PI) / 180;
    root.add(n);
  }
  const geo = new Object3D();
  geo.name = 'SHELL-platform-floor';
  root.add(geo);
  return scene;
}

describe('FACILITY_IDS', () => {
  it('lists the 20 facilities in dashboard order', () => {
    expect(FACILITY_IDS).toHaveLength(20);
    expect(FACILITY_IDS[0]).toBe('ESC-C1');
    expect(FACILITY_IDS.at(-1)).toBe('PSD-2');
  });
});

describe('readAnchors', () => {
  it('returns world matrices for all facility, street entrance and street lift nodes', () => {
    const anchors = readAnchors(shellTree());
    expect([...anchors.keys()].sort()).toEqual([...ALL_IDS].sort());
    const at = (id: string) => new Vector3().setFromMatrixPosition(anchors.get(id as never)!);
    expect(at('ENT-B').toArray()).toEqual([63.22, 18, 42]);
    expect(at('LIFT-STREET-DE').toArray()).toEqual([-59.24, 8, -22.16]);
    expect(at('ESC-P2').toArray()).toEqual([-3.38, 0, -2.4]);
    expect(at('GATE-1').toArray()).toEqual([-44.3, 8, -1.05]);
  });

  it('includes parent transforms', () => {
    const scene = shellTree();
    scene.children[0]!.position.set(1, 2, 3);
    const p = new Vector3().setFromMatrixPosition(readAnchors(scene).get('LFT-1')!);
    expect(p.toArray()).toEqual([20.36, 2, 3]);
  });

  it('skips missing nodes', () => {
    const scene = shellTree();
    scene.children[0]!.remove(scene.getObjectByName('LFT-1')!);
    const anchors = readAnchors(scene);
    expect(anchors.size).toBe(ALL_IDS.length - 1);
    expect(anchors.has('LFT-1')).toBe(false);
  });
});

describe('layoutAnchors', () => {
  it('matches the shell anchors for placeholder mode', () => {
    const fromShell = readAnchors(shellTree());
    const fromLayout = layoutAnchors();
    expect(fromLayout.size).toBe(28);
    expect(new Vector3().setFromMatrixPosition(fromLayout.get('ENT-B')!).toArray()).toEqual([63.22, 18, 42]);
    for (const id of ALL_IDS) {
      const a = fromLayout.get(id)!.elements;
      const b = fromShell.get(id)!.elements;
      a.forEach((v, i) => expect(Math.abs(v - b[i]!), `${id}[${i}]`).toBeLessThan(1e-6));
    }
  });
});
