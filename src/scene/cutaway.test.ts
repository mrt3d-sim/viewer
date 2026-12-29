import { renderHook } from '@testing-library/react';
import { StrictMode } from 'react';
import {
  Box3,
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
  type MeshBasicMaterial,
  type Object3D,
} from 'three';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { glowOn } from '../alerts/OutageMarkers';
import { PRESETS } from '../camera/presets';
import type { SelectionTarget } from '../selection/selection';
import { createCutaway, cutPlane, DOWNSTAIRS, drawnOn, inView, setOutdoors, setShellView, useShellCutaway, withoutGhosts, type ShellView } from './cutaway';
import { FACILITY_BOXES, FACILITY_LAYOUT, PLATFORM_HALVES, RAIL_Y, TRACK_Z, type HitBox, type Vec3 } from './layout';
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
  setShellView('solid');
  setOutdoors(false);
});

const HIDDEN = [
  'SHELL-baffles',
  'SHELL-concourse-ceiling',
  'SHELL-platform-ceiling',
  'SHELL-column-heads',
  'SHELL-led-strips',
  'SHELL-passage-ceiling',
  'SHELL-street',
];
const GHOSTED = [
  'SHELL-concourse-floor',
  'SHELL-concourse-walls',
  'SHELL-concourse-columns',
  'SHELL-platform-walls',
  'SHELL-passage-floor',
  'SHELL-passage-walls',
  'SHELL-wells',
  'SHELL-tactile',
];

/** y range of each shell part, in the shape of dist/shell.glb: a box across the station, or one column. */
const PARTS: Record<string, [number, number]> = {
  'SHELL-baffles': [3.3, 3.4],
  'SHELL-concourse-ceiling': [11.1, 15.5],
  'SHELL-platform-ceiling': [3.4, 4.99],
  'SHELL-column-heads': [3.29, 3.4],
  'SHELL-led-strips': [3.37, 3.4],
  'SHELL-concourse-floor': [7, 8],
  'SHELL-concourse-walls': [8, 8.1],
  'SHELL-concourse-columns': [7.99, 11.11],
  'SHELL-platform-walls': [2.9, 3],
  'SHELL-platform-columns': [-0.01, 3.41],
  'SHELL-platform-floor': [-1.15, 0],
  'SHELL-passage-ceiling': [11.2, 15.5],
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
    const [length, width] = name.endsWith('columns') ? [1, 1] : [400, 120];
    const geometry = new BoxGeometry(length, top - bottom, width);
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
    cutawayOf(shell.root).set('all');
    for (const name of HIDDEN) expect(shown(shell.meshes.get(name)!), name).toBe(false);
    for (const name of GHOSTED) {
      const mesh = shell.meshes.get(name)!;
      expect(shown(mesh), name).toBe(true);
      const originals = [shell.materials.get(name)!].flat() as MeshStandardMaterial[];
      ([mesh.material].flat() as MeshStandardMaterial[]).forEach((ghost, i) => {
        const original = originals[i]!;
        expect(ghost, name).not.toBe(original);
        expect([ghost.opacity, ghost.transparent, ghost.depthWrite], name).toEqual([0.12, true, false]);
        // A wall and the side of the track bed lie in one plane: the solid one wins, so nothing flickers. The strips lie on their floor.
        expect(ghost.polygonOffset && Math.sign(ghost.polygonOffsetFactor), name).toBe(name === 'SHELL-tactile' ? -1 : 1);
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
      cutaway.set('all');
      cutaway.set('all');
      cutaway.set('solid');
      expectSolid(shell);
    }
  });

  it('shuts the open ends of the tunnel with darkness, which fades and goes with the walls', () => {
    const shell = makeShell();
    const cutaway = createCutaway(shell.root);
    const dark = () => shell.root.getObjectsByProperty('name', 'tunnel-end') as Mesh[];
    // The walls of this shell reach from x -200 to 200, y 2.9 to 3.
    const along = (from: number, way: number) => new Raycaster(new Vector3(from, 2.94, 3), new Vector3(way, 0, 0), 0, 20).intersectObjects(dark());
    expect([along(-190, -1).length, along(190, 1).length], 'seen from inside, right behind the wall').toEqual([1, 1]);
    expect(along(-190, -1)[0]!.distance).toBeCloseTo(10, 1);
    expect([along(-210, 1).length, along(210, -1).length], 'not from outside').toEqual([0, 0]);
    const sides = dark().map((end) => new Box3().setFromObject(end)).flatMap(({ min, max }) => [min.y, max.y, min.z, max.z].map((v) => Math.round(v * 100) / 100));
    expect(sides, 'as high and as wide as the walls').toEqual([2.9, 3, -60, 60, 2.9, 3, -60, 60]);
    for (const end of dark()) expect(Math.max(...(end.material as MeshBasicMaterial).color.toArray()), 'dark').toBeLessThan(0.1);
    const opacity = () => dark().map((end) => (end.material as Material).opacity);
    expect(opacity()).toEqual([1, 1]);
    cutaway.set('all');
    expect(opacity()).toEqual([0.12, 0.12]);
    cutaway.set('concourse');
    expect(dark().map(shown)).toEqual([false, false]);
    cutaway.dispose();
    expect(dark()).toEqual([]);
  });

  it('clones each material once', () => {
    const shell = makeShell();
    const shared = shell.materials.get('SHELL-concourse-floor') as Material;
    const wall = shell.meshes.get('SHELL-platform-walls')!;
    wall.material = shared;
    const cutaway = cutawayOf(shell.root);
    cutaway.set('all');
    const ghost = wall.material;
    expect(shell.meshes.get('SHELL-concourse-floor')!.material).toBe(ghost);
    cutaway.set('solid');
    cutaway.set('all');
    expect(wall.material).toBe(ghost);
  });

  it('puts the originals back and disposes only its clones', () => {
    const shell = makeShell();
    const cutaway = createCutaway(shell.root);
    cutaway.set('all');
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
      32.8, 19.1, -27, 32.8, 19.1, -45, 32.78, 19.06, -27,
      33.03, 18.9, -46.2, 33.03, 18.9, -46.4, 33.01, 18.86, -46.4,
    ], 3));
    geometry.setIndex([0, 1, 2, 3, 4, 5]);
    const mesh = new Mesh(geometry, new MeshStandardMaterial());
    node.add(mesh);
    root.add(node);
    const cutaway = cutawayOf(root);
    cutaway.set('all');
    expect(geometry.drawRange.count).toBe(3);
    expect(Array.from(geometry.index!.array)).toEqual([3, 4, 5, 0, 1, 2]);
    cutaway.set('solid');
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
    cutaway.set('all');
    expect(drawn()).toEqual([]);
    for (const name of GHOSTED) expect(shown(shell.meshes.get(name)!), name).toBe(true);
    cutaway.set('solid');
    expect(drawn()).toEqual(GHOSTED);
    cutaway.set('all');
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
    cutaway.set('all');
    expect(pick(), 'cutaway').toEqual(target);
    cutaway.set('solid');
    expect(pick(), 'solid again').toBeNull();
  });
});

describe('one floor under a cut (VIEW-21)', () => {
  const visible = ({ meshes }: Shell) => [...meshes].filter(([, m]) => shown(m)).map(([name]) => name);
  const faint = ({ meshes, materials }: Shell) => [...meshes].filter(([name, m]) => m.material !== materials.get(name)).map(([name]) => name);

  it.each([
    [
      'concourse',
      ['SHELL-concourse-floor', 'SHELL-concourse-walls', 'SHELL-concourse-columns', 'SHELL-passage-floor', 'SHELL-passage-walls', 'SHELL-tactile'],
      ['SHELL-concourse-walls', 'SHELL-passage-walls'],
    ],
    ['platform', ['SHELL-platform-walls', 'SHELL-platform-columns', 'SHELL-platform-floor', 'SHELL-tactile'], ['SHELL-platform-walls']],
  ] as const)('%s: its floor is solid, its walls are faint, the rest is away; both restore exactly', (floor, seen, ghosts) => {
    const shell = makeShell();
    const cutaway = cutawayOf(shell.root);
    cutaway.set('all');
    cutaway.set(floor);
    expect(visible(shell).sort()).toEqual([...seen].sort());
    expect(faint(shell).sort()).toEqual([...ghosts].sort());
    cutaway.set('solid');
    expectSolid(shell);
  });

  it('moves the one plane, never adds one, and parks it out of the way', () => {
    const heights = (['solid', 'street', 'all', 'concourse', 'platform', 'solid'] as const).map((view) => {
      setShellView(view);
      return cutPlane.constant;
    });
    expect(heights).toEqual([1000, 1000, 1000, 11.15, 3.45, 1000]);
  });

  it('cuts right over the columns, whose ends are closed: under that one would look into them', () => {
    for (const [floor, part] of [['concourse', 'SHELL-concourse-columns'], ['platform', 'SHELL-platform-columns']] as const) {
      setShellView(floor);
      const [, top] = PARTS[part]!;
      expect(cutPlane.constant).toBeGreaterThan(top);
      expect(cutPlane.constant).toBeLessThan(top + 0.1);
    }
  });

  it('leaves out what is on another floor, and lets go of its popup and outline', () => {
    const gate = { kind: 'facility', id: 'GATE-1' } as const;
    const lift = { kind: 'facility', id: 'LFT-1' } as const;
    const train = { kind: 'train', id: 'TS-01' } as const;
    const seen = (view: ShellView) => {
      setShellView(view);
      return [gate, lift, train].filter(inView).map((t) => t.id);
    };
    expect(seen('all')).toEqual(['GATE-1', 'LFT-1', 'TS-01']);
    expect(seen('solid'), 'the shell itself hides them').toEqual(['GATE-1', 'LFT-1', 'TS-01']);
    expect(seen('concourse')).toEqual(['GATE-1', 'LFT-1']);
    expect(seen('platform')).toEqual(['LFT-1', 'TS-01']);
    expect(seen('street')).toEqual([]);
  });

  it('leaves out what lies under the street, but for what the stairs and lifts show', () => {
    const drawn = (view: ShellView) => {
      setShellView(view);
      return ([['platform'], ['concourse'], ['platform', 'concourse'], DOWNSTAIRS] as const).map((floors) => drawnOn(floors));
    };
    expect(drawn('street')).toEqual([false, false, false, true]);
    expect(drawn('solid')).toEqual([true, true, true, true]);
    expect(drawn('concourse'), 'its people and gates').toEqual([false, true, true, true]);
    const shell = makeShell();
    const cutaway = cutawayOf(shell.root);
    cutaway.set('street');
    const seen = visible(shell);
    expect(seen).toEqual(expect.arrayContaining(['SHELL-passage-walls', 'SHELL-wells', 'SHELL-concourse-floor', 'SHELL-street']));
    expect(seen.filter((name) => /platform|trackbed|kiosks|concourse-walls|baffles/.test(name))).toEqual([]);
    cutaway.set('solid');
    expectSolid(shell);
  });

  it('keeps every part of the station that one can see from the street', () => {
    const names = ['concourse-ceiling', 'concourse-floor', 'glass', 'led-strips', 'passage-ceiling', 'passage-floor', 'passage-walls', 'stairs', 'steel', 'tactile', 'wells', 'pavement', 'plinths', 'canopies', 'entrance-A', 'entrance-B', 'street'];
    const root = new Group().add(...names.map((name) => Object.assign(new Mesh(new BoxGeometry(), new MeshStandardMaterial()), { name: `SHELL-${name}` })));
    cutawayOf(root).set('street');
    expect(names.filter((name) => !root.getObjectByName(`SHELL-${name}`)!.visible)).toEqual([]);
  });

  it('closes the stairs it cuts, over their full width and no farther', () => {
    const shell = makeShell();
    const { position: [x, , z], length, width } = FACILITY_LAYOUT['STR-P1'];
    const stairs = new Group();
    stairs.name = 'SHELL-stairs';
    // Rises along +X in steps of a metre, each a box from the floor up.
    for (let i = 0; i < 8; i++) {
      const step = new Mesh(new BoxGeometry(length / 8, i + 1, width));
      step.position.set(x - length / 2 + (length * (i + 0.5)) / 8, (i + 1) / 2, z);
      stairs.add(step);
    }
    shell.root.add(stairs);
    const cutaway = cutawayOf(shell.root);
    const faces = () => shell.root.children.slice(-2).filter((g) => g.visible).flatMap((g) => g.children) as Mesh[];
    expect(faces()).toEqual([]);
    cutaway.set('platform');
    expect(faces()).toHaveLength(1);
    const box = new Box3().setFromObject(faces()[0]!);
    // Steps four to eight reach over 3.45 m.
    [x - length / 8, x + length / 2, 3.449].forEach((v, i) => expect([box.min.x, box.max.x, box.max.y][i]).toBeCloseTo(v, 4));
    expect(box.max.z - box.min.z).toBeCloseTo(width);
    cutaway.set('concourse');
    expect(faces(), 'they end under the concourse').toEqual([]);
  });
});

describe('outage glow', () => {
  it.each([
    ['all', 'solid'],
    ['solid', 'all'],
  ] as const)('starts in the view %s, clears in %s, and both restore exactly', (first, other) => {
    const shell = makeShell();
    const cutaway = cutawayOf(shell.root);
    const steel = new MeshStandardMaterial();
    const facility = new Mesh(new BoxGeometry(), steel);
    cutaway.set(first);
    const glow = glowOn([facility]);
    glow.set(1.5);
    expect((facility.material as MeshStandardMaterial).emissiveIntensity).toBe(1.5);
    // The base colour leans red too, so the glow does not wash to white on the bright, env-lit scene (V3).
    const { r, g, b } = (facility.material as MeshStandardMaterial).color;
    expect(r).toBeGreaterThan(g * 4);
    expect(r).toBeGreaterThan(b * 4);
    expect(steel.color.getHex(), 'the shared material is untouched').toBe(0xffffff);
    cutaway.set(other);
    expect((facility.material as MeshStandardMaterial).emissiveIntensity, 'glow survives the switch').toBe(1.5);
    glow.restore();
    expect(facility.material).toBe(steel);
    cutaway.set('solid');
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
    setShellView('all');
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
    setShellView('all');
    loop.frame();
    expect(street()).toBe(false);
  });

  it('follows the mode after a StrictMode remount and restores on unmount', () => {
    const { shell, hook, ghost } = mount();
    setOutdoors(true);
    loop.frame();
    for (let i = 0; i < 2; i++) {
      setShellView('all');
      loop.frame();
      expect(ghost().opacity).toBe(0.12);
      setShellView('solid');
      loop.frame();
      expectSolid(shell);
    }
    setShellView('all');
    loop.frame();
    hook.unmount();
    expectSolid(shell);
  });
});
