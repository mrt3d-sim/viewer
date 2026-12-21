import { renderHook } from '@testing-library/react';
import { StrictMode } from 'react';
import {
  BoxGeometry,
  BufferGeometry,
  Float32BufferAttribute,
  Group,
  Mesh,
  MeshStandardMaterial,
  Raycaster,
  Texture,
  Vector3,
  type Material,
  type Object3D,
} from 'three';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { glowOn } from '../alerts/OutageMarkers';
import { PRESETS } from '../camera/presets';
import type { SelectionTarget } from '../selection/selection';
import { createCutaway, setCutawayActive, setOutdoors, useShellCutaway, withoutGhosts } from './cutaway';
import { FACILITY_BOXES, PLATFORM_HALVES, RAIL_Y, TRACK_Z, type HitBox, type Vec3 } from './layout';
import { PlaceholderShell } from './Placeholders';
import { blockerHits, blockerRoots, choosePick, registerPick } from './picking';

const loop = vi.hoisted((): { frame: () => void } => ({ frame: () => {} }));

vi.mock('@react-three/fiber', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  useFrame: (cb: typeof loop.frame) => {
    loop.frame = cb;
  },
}));

const cleanups: (() => void)[] = [];
afterEach(() => {
  while (cleanups.length) cleanups.pop()?.();
  setCutawayActive(false);
  setOutdoors(false);
});

const HIDDEN = [
  'SHELL-baffles',
  'SHELL-concourse-ceiling',
  'SHELL-platform-ceiling',
  'SHELL-led-strips',
  'SHELL-passage-ceiling',
  'SHELL-street',
];
const GHOSTED = [
  'SHELL-concourse-floor',
  'SHELL-concourse-walls',
  'SHELL-platform-walls',
  'SHELL-passage-floor',
  'SHELL-passage-walls',
  'SHELL-wells',
  'SHELL-tactile',
];

/** y range of each shell part, in the shape of dist/shell.glb (layout v2): a box across the station. */
const PARTS: Record<string, [number, number]> = {
  'SHELL-baffles': [12.3, 12.5],
  'SHELL-concourse-ceiling': [12.5, 15.5],
  'SHELL-platform-ceiling': [4.95, 4.99],
  'SHELL-led-strips': [4.92, 4.95],
  'SHELL-concourse-floor': [7, 8],
  'SHELL-concourse-walls': [8, 8.1],
  'SHELL-platform-walls': [2.9, 3],
  'SHELL-platform-floor': [-1.15, 0],
  'SHELL-passage-ceiling': [12.5, 15.5],
  'SHELL-passage-floor': [7.5, 8],
  'SHELL-passage-walls': [8.1, 8.2],
  'SHELL-wells': [15.5, 17.7],
  'SHELL-street': [17.7, 18],
  'SHELL-tactile': [18, 18.01],
};

interface Shell {
  root: Group;
  meshes: Map<string, Mesh>;
  materials: Map<string, Material | Material[]>;
}

function makeShell(): Shell {
  const root = new Group();
  const meshes = new Map<string, Mesh>();
  const materials = new Map<string, Material | Material[]>();
  for (const [name, [bottom, top]] of Object.entries(PARTS)) {
    const node = new Group();
    node.name = name;
    const lit = new MeshStandardMaterial({ lightMap: new Texture(), lightMapIntensity: Math.PI, envMapIntensity: 0 });
    // The glTF loader gives a node with several primitives one mesh per material.
    const material = name === 'SHELL-concourse-walls' ? [lit, new MeshStandardMaterial()] : lit;
    const geometry = new BoxGeometry(400, top - bottom, 120);
    if (Array.isArray(material)) {
      geometry.clearGroups();
      geometry.addGroup(0, 18, 0);
      geometry.addGroup(18, 18, 1);
    }
    const mesh = new Mesh(geometry, material);
    mesh.position.y = (bottom + top) / 2;
    node.add(mesh);
    root.add(node);
    meshes.set(name, mesh);
    materials.set(name, material);
  }
  root.updateMatrixWorld(true);
  return { root, meshes, materials };
}

function shown(object: Object3D): boolean {
  for (let o: Object3D | null = object; o; o = o.parent) if (!o.visible) return false;
  return true;
}

function cutawayOf(root: Object3D) {
  const cutaway = createCutaway(root);
  cleanups.push(cutaway.dispose);
  return cutaway;
}

function expectSolid({ meshes, materials }: Shell): void {
  for (const [name, mesh] of meshes) {
    expect(mesh.material, name).toBe(materials.get(name));
    expect(shown(mesh), name).toBe(true);
    for (const material of [mesh.material].flat()) {
      expect([material.opacity, material.transparent, material.depthWrite], name).toEqual([1, false, true]);
    }
  }
}

describe('createCutaway', () => {
  it('hides the roof and ghosts the slab and walls', () => {
    const shell = makeShell();
    cutawayOf(shell.root).set(true);
    for (const name of HIDDEN) expect(shown(shell.meshes.get(name)!), name).toBe(false);
    for (const name of GHOSTED) {
      const mesh = shell.meshes.get(name)!;
      expect(shown(mesh), name).toBe(true);
      const originals = [shell.materials.get(name)!].flat() as MeshStandardMaterial[];
      ([mesh.material].flat() as MeshStandardMaterial[]).forEach((ghost, i) => {
        const original = originals[i]!;
        expect(ghost, name).not.toBe(original);
        expect([ghost.opacity, ghost.transparent, ghost.depthWrite], name).toEqual([0.12, true, false]);
        expect([original.opacity, original.transparent, original.depthWrite], name).toEqual([1, false, true]);
        expect(ghost.lightMap, name).toBe(original.lightMap);
        expect([ghost.lightMapIntensity, ghost.envMapIntensity]).toEqual([original.lightMapIntensity, original.envMapIntensity]);
      });
    }
    const floor = shell.meshes.get('SHELL-platform-floor')!;
    expect(floor.material).toBe(shell.materials.get('SHELL-platform-floor'));
    expect(shown(floor)).toBe(true);
  });

  it('restores exactly the solid materials, every time', () => {
    const shell = makeShell();
    const cutaway = cutawayOf(shell.root);
    expectSolid(shell);
    for (let i = 0; i < 3; i++) {
      cutaway.set(true);
      cutaway.set(true);
      cutaway.set(false);
      expectSolid(shell);
    }
  });

  it('clones each material once', () => {
    const shell = makeShell();
    const shared = shell.materials.get('SHELL-concourse-floor') as Material;
    const wall = shell.meshes.get('SHELL-platform-walls')!;
    wall.material = shared;
    const cutaway = cutawayOf(shell.root);
    cutaway.set(true);
    const ghost = wall.material;
    expect(shell.meshes.get('SHELL-concourse-floor')!.material).toBe(ghost);
    cutaway.set(false);
    cutaway.set(true);
    expect(wall.material).toBe(ghost);
  });

  it('puts the originals back and disposes only its clones', () => {
    const shell = makeShell();
    const cutaway = createCutaway(shell.root);
    cutaway.set(true);
    const disposed: unknown[] = [];
    const all = new Set<Material>();
    for (const [name, mesh] of shell.meshes) {
      for (const material of [mesh.material, shell.materials.get(name)!].flat()) all.add(material);
    }
    for (const material of all) material.addEventListener('dispose', () => disposed.push(material));
    const ghosts = new Set(GHOSTED.flatMap((name) => shell.meshes.get(name)!.material));
    cutaway.dispose();
    expectSolid(shell);
    expect(new Set(disposed)).toEqual(ghosts);
  });

  it('leaves out the railings round the openings, not the stair handrails, and draws them again when solid', () => {
    const root = new Group();
    const node = new Group();
    node.name = 'SHELL-steel';
    // One triangle of the well railing over STR-C2, then one of that stair's handrail head.
    const geometry = new BufferGeometry();
    geometry.setAttribute('position', new Float32BufferAttribute([
      32.34, 19.1, 22, 32.34, 19.1, 40, 32.32, 19.06, 22,
      32.57, 18.9, 41.3, 32.57, 18.9, 41.5, 32.55, 18.86, 41.5,
    ], 3));
    geometry.setIndex([0, 1, 2, 3, 4, 5]);
    const mesh = new Mesh(geometry, new MeshStandardMaterial());
    node.add(mesh);
    root.add(node);
    const cutaway = cutawayOf(root);
    cutaway.set(true);
    expect(geometry.drawRange.count).toBe(3);
    expect(Array.from(geometry.index!.array)).toEqual([3, 4, 5, 0, 1, 2]);
    cutaway.set(false);
    expect(geometry.drawRange.count).toBe(Infinity);
  });

  it('names the placeholder slab that stands for the concourse floor', () => {
    const children = (PlaceholderShell().props as { children: unknown[] }).children.flat() as { props: { name?: string } }[];
    expect(children.map((c) => c.props.name).filter(Boolean)).toEqual(['SHELL-concourse-floor']);
  });
});

describe('withoutGhosts', () => {
  it('leaves ghosted parts out of one render, and only while they are ghosts', () => {
    const shell = makeShell();
    const cutaway = cutawayOf(shell.root);
    const drawn = () => {
      let names: string[] = [];
      withoutGhosts(() => {
        names = GHOSTED.filter((name) => shown(shell.meshes.get(name)!));
      });
      return names;
    };
    expect(drawn()).toEqual(GHOSTED);
    cutaway.set(true);
    expect(drawn()).toEqual([]);
    for (const name of GHOSTED) expect(shown(shell.meshes.get(name)!), name).toBe(true);
    cutaway.set(false);
    expect(drawn()).toEqual(GHOSTED);
    cutaway.set(true);
    cutaway.dispose();
    expect(drawn()).toEqual(GHOSTED);
  });
});

describe('picking', () => {
  function pickable(target: SelectionTarget, box: HitBox): Mesh {
    const root = new Group();
    const mesh = new Mesh(new BoxGeometry(...box.size), new MeshStandardMaterial({ visible: false }));
    mesh.position.set(...box.centre);
    root.add(mesh);
    root.updateMatrixWorld(true);
    cleanups.push(registerPick(target, root));
    return mesh;
  }

  const TRAIN: HitBox = { size: [120, 3.7, 3], centre: [0, RAIL_Y + 1.85, TRACK_Z[2]] };
  const cases: [string, SelectionTarget, HitBox][] = [
    ['train', { kind: 'train', id: 'TS-11' }, TRAIN],
    ['platform 1', { kind: 'platform', track: 1 }, PLATFORM_HALVES[1]],
    ['platform 2', { kind: 'platform', track: 2 }, PLATFORM_HALVES[2]],
    ['ESC-P2', { kind: 'facility', id: 'ESC-P2' }, FACILITY_BOXES['ESC-P2']],
  ];

  it.each(cases)('%s opens through the cutaway and not through the solid shell', (_, target, box) => {
    const shell = makeShell();
    blockerRoots.add(shell.root);
    cleanups.push(() => blockerRoots.delete(shell.root));
    const cutaway = cutawayOf(shell.root);
    const mesh = pickable(target, box);
    const eye = new Vector3(...PRESETS.overview.eye);
    const [x, y, z] = box.centre as Vec3;
    const raycaster = new Raycaster(eye, new Vector3(x, y, z).sub(eye).normalize());
    const pick = () => choosePick([...raycaster.intersectObject(mesh), ...blockerHits(raycaster.ray)]);
    expect(pick(), 'solid').toBeNull();
    cutaway.set(true);
    expect(pick(), 'cutaway').toEqual(target);
    cutaway.set(false);
    expect(pick(), 'solid again').toBeNull();
  });
});

describe('outage glow', () => {
  it.each([true, false])('starts with cutaway %s, clears in the other mode, and both restore exactly', (startsOpen) => {
    const shell = makeShell();
    const cutaway = cutawayOf(shell.root);
    const steel = new MeshStandardMaterial();
    const facility = new Mesh(new BoxGeometry(), steel);
    cutaway.set(startsOpen);
    const glow = glowOn([facility]);
    glow.set(1.5);
    expect((facility.material as MeshStandardMaterial).emissiveIntensity).toBe(1.5);
    // The base colour leans red too, so the glow does not wash to white on the bright, env-lit scene (V3).
    const { r, g, b } = (facility.material as MeshStandardMaterial).color;
    expect(r).toBeGreaterThan(g * 4);
    expect(r).toBeGreaterThan(b * 4);
    expect(steel.color.getHex(), 'the shared material is untouched').toBe(0xffffff);
    cutaway.set(!startsOpen);
    expect((facility.material as MeshStandardMaterial).emissiveIntensity, 'glow survives the switch').toBe(1.5);
    glow.restore();
    expect(facility.material).toBe(steel);
    cutaway.set(false);
    expectSolid(shell);
  });
});

describe('useShellCutaway', () => {
  function mount() {
    const shell = makeShell();
    const ref = { current: shell.root };
    const hook = renderHook(() => useShellCutaway(ref, null, true), { wrapper: StrictMode });
    cleanups.push(hook.unmount);
    const ghost = () => shell.meshes.get('SHELL-concourse-floor')!.material as Material;
    return { shell, hook, ghost };
  }

  it('draws one solid frame first, so that both sets of shaders are compiled under the splash', () => {
    const { shell, ghost } = mount();
    setCutawayActive(true);
    loop.frame();
    expectSolid(shell);
    loop.frame();
    expect(ghost().opacity).toBe(0.12);
  });

  it('shows the street only outdoors, never in the cutaway (exterior culled indoors)', () => {
    const { shell } = mount();
    const street = () => shown(shell.meshes.get('SHELL-street')!);
    loop.frame();
    setOutdoors(false);
    loop.frame();
    expect(street()).toBe(false);
    setOutdoors(true);
    loop.frame();
    expect(street()).toBe(true);
    setCutawayActive(true);
    loop.frame();
    expect(street()).toBe(false);
  });

  it('follows the mode after a StrictMode remount and restores on unmount', () => {
    const { shell, hook, ghost } = mount();
    setOutdoors(true);
    loop.frame();
    for (let i = 0; i < 2; i++) {
      setCutawayActive(true);
      loop.frame();
      expect(ghost().opacity).toBe(0.12);
      setCutawayActive(false);
      loop.frame();
      expectSolid(shell);
    }
    setCutawayActive(true);
    loop.frame();
    hook.unmount();
    expectSolid(shell);
  });
});
