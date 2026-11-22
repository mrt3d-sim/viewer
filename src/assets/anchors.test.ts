import { Object3D, Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import { FACILITY_IDS, layoutAnchors, readAnchors } from './anchors';

const POSITIONS: Record<string, [number, number, number]> = {
  'ESC-C1': [-60, 6, -2.5], 'ESC-C2': [-60, 6, 2.5], 'ESC-C3': [60, 6, -2.5], 'ESC-C4': [60, 6, 2.5],
  'ESC-P1': [-30, 0, -1.6], 'ESC-P2': [-30, 0, 1.6], 'ESC-P3': [30, 0, -1.6], 'ESC-P4': [30, 0, 1.6],
  'STR-C1': [-45, 6, -2.5], 'STR-C2': [45, 6, 2.5],
  'STR-P1': [-55, 0, 0], 'STR-P2': [-45, 0, 0], 'STR-P3': [0, 0, 0], 'STR-P4': [45, 0, 0], 'STR-P5': [55, 0, 0],
  'LFT-1': [15, 0, 0], 'GATE-1': [-30, 6, -8], 'GATE-2': [-30, 6, 8], 'PSD-1': [0, 0, -5], 'PSD-2': [0, 0, 5],
};

function shellTree(): Object3D {
  const scene = new Object3D();
  const root = new Object3D();
  root.position.set(0, 0, 0);
  scene.add(root);
  for (const [name, p] of Object.entries(POSITIONS)) {
    const n = new Object3D();
    n.name = name;
    n.position.set(...p);
    if (name.startsWith('GATE')) n.rotation.y = Math.PI / 2;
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
  it('returns world matrices for all facility nodes', () => {
    const anchors = readAnchors(shellTree());
    expect([...anchors.keys()].sort()).toEqual([...FACILITY_IDS].sort());
    const at = (id: string) => new Vector3().setFromMatrixPosition(anchors.get(id)!);
    expect(at('ESC-P2').toArray()).toEqual([-30, 0, 1.6]);
    expect(at('GATE-1').toArray()).toEqual([-30, 6, -8]);
  });

  it('includes parent transforms', () => {
    const scene = shellTree();
    scene.children[0]!.position.set(1, 2, 3);
    const p = new Vector3().setFromMatrixPosition(readAnchors(scene).get('LFT-1')!);
    expect(p.toArray()).toEqual([16, 2, 3]);
  });

  it('skips missing nodes', () => {
    const scene = shellTree();
    scene.children[0]!.remove(scene.getObjectByName('LFT-1')!);
    const anchors = readAnchors(scene);
    expect(anchors.size).toBe(19);
    expect(anchors.has('LFT-1')).toBe(false);
  });
});

describe('layoutAnchors', () => {
  it('matches the shell anchors for placeholder mode', () => {
    const fromShell = readAnchors(shellTree());
    const fromLayout = layoutAnchors();
    expect(fromLayout.size).toBe(20);
    for (const id of FACILITY_IDS) {
      const a = new Vector3().setFromMatrixPosition(fromLayout.get(id)!);
      const b = new Vector3().setFromMatrixPosition(fromShell.get(id)!);
      expect(a.distanceTo(b), id).toBeLessThan(1e-6);
    }
  });
});
