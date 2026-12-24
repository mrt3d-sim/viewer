import { Object3D, Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import { ENTRANCE_IDS, FACILITY_IDS, layoutAnchors, readAnchors } from './anchors';

const POSITIONS: Record<string, [number, number, number]> = {
  'ESC-C1': [-153.8, 8, -23.66], 'ESC-C2': [27.8, 8, -36], 'ESC-C3': [-74.4, 8, 21.46], 'ESC-C4': [-14.6, 8, 23.44],
  'ESC-P1': [-31.16, 0, -1.4], 'ESC-P2': [-3.38, 0, -1.4],
  'STR-C1': [-153.5, 8, -21.46], 'STR-C2': [34.1, 8, -35.7], 'STR-C3': [-14.9, 8, 21.4], 'STR-C4': [54.3, 8, 20.35],
  'STR-P1': [-30.96, 0, 1], 'STR-P2': [-3.18, 0, 1], 'STR-P3': [32.67, 0, 0],
  'LFT-1': [19.36, 0, 0], 'LFT-2': [-38.8, 8, 21.6], 'LFT-3': [30.4, 8, -33.5],
  'GATE-1': [-44.3, 8, 1.05], 'GATE-2': [45.6, 8, 1.05], 'PSD-1': [0, 0, -5], 'PSD-2': [0, 0, 5],
  'ENT-A': [-165.8, 18, -22.36], 'ENT-B': [31.2, 18, -28.3], 'ENT-C': [-154.2, 18, 0.55],
  'ENT-D': [-86.4, 18, 21.46], 'ENT-E': [-2.3, 18, 22.2], 'ENT-F': [65.5, 18, 20.35],
};
/** Turns of dist/shell.glb about +Y, in degrees. */
const TURNS: Record<string, number> = {
  'ESC-C1': 180, 'ESC-C2': 90, 'ESC-C3': 180, 'STR-C1': 180, 'STR-C2': 90, 'STR-P3': 180, 'LFT-1': -90, 'LFT-2': 90, 'GATE-1': -90, 'GATE-2': -90,
  'ENT-A': 180, 'ENT-B': -90, 'ENT-C': 180, 'ENT-D': 180,
};
const ALL_IDS = [...FACILITY_IDS, ...ENTRANCE_IDS];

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
  it('is the contract 0.2.0 registry in dashboard order', () => {
    expect(FACILITY_IDS).toEqual([
      'ESC-C1', 'ESC-C2', 'ESC-C3', 'ESC-C4', 'ESC-P1', 'ESC-P2',
      'STR-C1', 'STR-C2', 'STR-C3', 'STR-C4', 'STR-P1', 'STR-P2', 'STR-P3',
      'LFT-1', 'LFT-2', 'LFT-3', 'GATE-1', 'GATE-2', 'PSD-1', 'PSD-2',
    ]);
  });
});

describe('readAnchors', () => {
  it('returns world matrices for all facility and street entrance nodes', () => {
    const anchors = readAnchors(shellTree());
    expect([...anchors.keys()].sort()).toEqual([...ALL_IDS].sort());
    const at = (id: string) => new Vector3().setFromMatrixPosition(anchors.get(id as never)!);
    expect(at('ENT-B').toArray()).toEqual([31.2, 18, -28.3]);
    expect(at('LFT-2').toArray()).toEqual([-38.8, 8, 21.6]);
    expect(at('ESC-P2').toArray()).toEqual([-3.38, 0, -1.4]);
    expect(at('GATE-1').toArray()).toEqual([-44.3, 8, 1.05]);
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
    expect(fromLayout.size).toBe(26);
    expect(new Vector3().setFromMatrixPosition(fromLayout.get('ENT-B')!).toArray()).toEqual([31.2, 18, -28.3]);
    for (const id of ALL_IDS) {
      const a = fromLayout.get(id)!.elements;
      const b = fromShell.get(id)!.elements;
      a.forEach((v, i) => expect(Math.abs(v - b[i]!), `${id}[${i}]`).toBeLessThan(1e-6));
    }
  });
});
