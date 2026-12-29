import { useFrame } from '@react-three/fiber';
import { useLayoutEffect, useRef, type RefObject } from 'react';
import { Box3, BoxGeometry, Group, Mesh, MeshBasicMaterial, Plane, PlaneGeometry, Vector3, type BufferGeometry, type Material, type MeshStandardMaterial, type Object3D, type Ray } from 'three';
import type { StationFacilityId } from '../assets/facilityIds';
import type { SelectionTarget } from '../selection/selection';
import { floorsOf, type Level } from './floors';
import { FACILITY_LAYOUT, facilityRect, inRect, onOpeningRailing } from './layout';

/**
 * What is drawn: the rooms as they are built, the street over them, the whole station seen through (overview cutaway, owner
 * decision 2026-11-22), or one floor under a flat cut (VIEW-21).
 */
export type ShellView = 'solid' | 'street' | 'all' | 'concourse' | 'platform';
type OpenView = Exclude<ShellView, 'solid' | 'street'>;

const ROOF = [
  'SHELL-baffles',
  'SHELL-concourse-ceiling',
  'SHELL-platform-ceiling',
  'SHELL-column-heads',
  'SHELL-led-strips',
  'SHELL-passage-ceiling',
  'SHELL-street',
];
const HIDDEN: Record<OpenView | 'street', ReadonlySet<string>> = {
  // Behind walls or too far in for anybody over the street, also for one who looks down its stairs and lifts: nothing of it is ever in that picture.
  street: new Set([
    'SHELL-baffles',
    'SHELL-concourse-walls',
    'SHELL-concourse-columns',
    'SHELL-kiosks',
    'SHELL-floor-bands',
    'SHELL-staff-door-1',
    'SHELL-staff-door-2',
    'SHELL-staff-door-3',
    'SHELL-staff-door-4',
    'SHELL-platform-ceiling',
    'SHELL-platform-floor',
    'SHELL-platform-walls',
    'SHELL-platform-columns',
    'SHELL-column-heads',
    'SHELL-psd-rail-1',
    'SHELL-psd-rail-2',
    'SHELL-rails',
    'SHELL-trackbed-1',
    'SHELL-trackbed-2',
  ]),
  all: new Set(ROOF),
  concourse: new Set([
    ...ROOF,
    'SHELL-wells',
    'SHELL-psd-rail-1',
    'SHELL-psd-rail-2',
    'SHELL-rails',
    'SHELL-trackbed-1',
    'SHELL-trackbed-2',
    'SHELL-platform-floor',
    'SHELL-platform-walls',
    'SHELL-platform-columns',
  ]),
  platform: new Set([
    ...ROOF,
    'SHELL-wells',
    'SHELL-concourse-floor',
    'SHELL-concourse-walls',
    'SHELL-concourse-columns',
    'SHELL-passage-floor',
    'SHELL-passage-walls',
    'SHELL-kiosks',
    'SHELL-staff-door-1',
    'SHELL-staff-door-2',
    'SHELL-staff-door-3',
    'SHELL-staff-door-4',
  ]),
};
/** Ghosts. The passages and wells stay as ghosts so the entrances read in the overview. */
const FAINT: Record<OpenView, ReadonlySet<string>> = {
  all: new Set([
    'SHELL-concourse-floor',
    'SHELL-concourse-walls',
    'SHELL-concourse-columns',
    'SHELL-platform-walls',
    'SHELL-passage-floor',
    'SHELL-passage-walls',
    'SHELL-wells',
    // Strips on every level, street ones at y 18: they fade with the wells and floors they lie on.
    'SHELL-tactile',
  ]),
  concourse: new Set(['SHELL-concourse-walls', 'SHELL-passage-walls']),
  platform: new Set(['SHELL-platform-walls']),
};
const NONE: ReadonlySet<string> = new Set();
const setFor = (sets: Partial<Record<ShellView, ReadonlySet<string>>>, view: ShellView) => sets[view] ?? NONE;
const inAny = (sets: Partial<Record<ShellView, ReadonlySet<string>>>, name: string) => Object.values(sets).some((names) => names.has(name));

/** Over each floor's trains, figures and signs (research floors.md), and right over the closed ends of its columns. */
const CUT_Y = { concourse: 11.15, platform: 3.45 };
const cutOf = (view: ShellView): number | undefined => (view === 'concourse' || view === 'platform' ? CUT_Y[view] : undefined);
const NO_CUT_Y = 1000;
/** A little nearer than it is, or from afar what ends a millimetre over it shows through in dots. */
const SECTION = new MeshBasicMaterial({ color: '#2B323C', polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -4 });
/**
 * The one plane that cuts the whole picture. The renderer has it from the first frame and only its height changes: another
 * number of planes would compile every shader again, in the middle of a flight.
 */
export const cutPlane = new Plane(new Vector3(0, -1, 0), NO_CUT_Y);

const GHOST_OPACITY = 0.12;
const STREET = 'SHELL-street';
/** Their stair handrails and balustrades stay with the solid stairs; the railings round the floor openings go. */
const RAILED = new Set(['SHELL-steel', 'SHELL-glass']);

let shellView: ShellView = 'solid';
let outdoors = false;

/**
 * The street and the sky are drawn (D1, E1): the camera is in a street view or in an entrance passage, not in the cutaway
 * and not on the concourse or the platform, where the street lies above the ceiling (exterior culled indoors).
 */
export function setOutdoors(next: boolean): void {
  outdoors = next;
}

export function outdoorsActive(): boolean {
  return outdoors;
}

/** The mode the camera rig wants for the frame about to be rendered. */
export function setShellView(next: ShellView): void {
  shellView = next;
  cutPlane.constant = cutOf(next) ?? NO_CUT_Y;
}

export function getShellView(): ShellView {
  return shellView;
}

/** The shell is open: seen from outside, whole or cut. */
export function cutawayActive(): boolean {
  return shellView !== 'solid' && shellView !== 'street';
}

/** What one sees of the concourse from the street, down its stairs and lifts. */
export const DOWNSTAIRS: readonly Level[] = ['concourse', 'street'];

/** Something on these floors is drawn. A cut hides the other floors, and the street hides all under it but `DOWNSTAIRS`. */
export function drawnOn(floors: readonly Level[]): boolean {
  if (shellView === 'street') return floors.includes('street');
  return cutOf(shellView) === undefined || floors.some((f) => f === shellView);
}

/** Its popup points at it and it has an outline. */
export function inView(target: SelectionTarget): boolean {
  return drawnOn(floorsOf(target));
}

/** The part of a ray that the cut leaves, as distances along it. */
export function underCut(ray: Ray): [near: number, far: number] {
  const crossing = ray.distanceToPlane(cutPlane) ?? Infinity;
  return cutPlane.distanceToPoint(ray.origin) < 0 ? [crossing, Infinity] : [0, crossing];
}

const ghostMeshes = new Set<Mesh>();

/**
 * Runs a render that must see through the ghosts. A depth pass overrides their materials, so without this
 * the slab would count as solid there and every outline under it would be drawn as hidden.
 */
export function withoutGhosts(render: () => void): void {
  const left = [...ghostMeshes].filter((mesh) => mesh.visible);
  for (const mesh of left) mesh.visible = false;
  try {
    render();
  } finally {
    for (const mesh of left) mesh.visible = true;
  }
}

export interface Cutaway {
  set(view: ShellView): void;
  /** SHELL-street (entrances, pavement, road) outside the cutaway; the cutaway hides it anyway. */
  street(on: boolean): void;
  /** Gives the ghosts the lightmaps their solid materials have by now. */
  relight(): void;
  dispose(): void;
}

/**
 * Moves the triangles of the railings round the floor openings to the end of the index and returns the index count
 * before them: a draw range then leaves them out without another mesh, so without another draw.
 */
function sortRailings(mesh: Mesh): number {
  const { index, attributes } = mesh.geometry;
  if (!index) return Infinity;
  const at = new Vector3();
  const railing = (i: number): boolean => {
    at.fromBufferAttribute(attributes['position']!, i).applyMatrix4(mesh.matrixWorld);
    return onOpeningRailing(at.x, at.y, at.z);
  };
  const kept: number[] = [];
  const railings: number[] = [];
  for (let i = 0; i < index.count; i += 3) {
    const tri = [index.getX(i), index.getX(i + 1), index.getX(i + 2)];
    (tri.every(railing) ? railings : kept).push(...tri);
  }
  [...kept, ...railings].forEach((v, i) => index.setX(i, v));
  index.needsUpdate = true;
  return kept.length;
}

const STAIRS = (Object.keys(FACILITY_LAYOUT) as StationFacilityId[]).filter((id) => FACILITY_LAYOUT[id].kind === 'stair');

/** Dark faces where a cut opens the stairs, which are hollow: as on a drawing of a section. */
function sectionOf(stairs: Object3D, cutY: number): Group {
  const group = new Group();
  group.visible = false;
  const at = new Vector3();
  for (const id of STAIRS) {
    if (FACILITY_LAYOUT[id].position[1] > cutY) continue;
    const { x, z } = facilityRect(id);
    const above = new Box3();
    for (const mesh of stairs.getObjectsByProperty('isMesh', true) as Mesh[]) {
      const position = mesh.geometry.attributes['position']!;
      for (let i = 0; i < position.count; i++) {
        at.fromBufferAttribute(position, i).applyMatrix4(mesh.matrixWorld);
        if (at.y > cutY && inRect({ x: [x[0] - 1, x[1] + 1], z: [z[0] - 0.5, z[1] + 0.5] }, at.x, at.z)) above.expandByPoint(at);
      }
    }
    if (above.isEmpty()) continue;
    const size = above.getSize(new Vector3());
    const face = new Mesh(new BoxGeometry(size.x, 0.02, size.z), SECTION);
    // A millimetre under the cut, or the walls between the steps stand out of it.
    above.getCenter(face.position).setY(cutY - 0.011);
    group.add(face);
  }
  return group;
}

const TUNNEL = new MeshBasicMaterial({ color: '#2A2A2A' });

/**
 * The tracks go on through the end walls of the box, where nothing is built: a dark face closes each end from outside, right
 * behind the plane that cuts the trains, so that they come out of the dark and not out of the bright background.
 */
function closeTunnel(walls: Object3D): Mesh[] {
  const { min, max } = new Box3().setFromObject(walls);
  const face = new PlaneGeometry(max.z - min.z, max.y - min.y);
  return [min.x - 0.01, max.x + 0.01].map((x, i) => {
    const end = new Mesh(face, TUNNEL);
    end.name = 'tunnel-end';
    end.position.set(x, (min.y + max.y) / 2, (min.z + max.z) / 2);
    end.rotation.y = (i === 0 ? 1 : -1) * (Math.PI / 2);
    // A part of the walls: it fades and goes with them.
    walls.attach(end);
    return end;
  });
}

/** Switches a shell between its views by swapping references: ghost materials are cloned once. */
export function createCutaway(shell: Object3D): Cutaway {
  const clones = new Map<Material, Material>();
  const ghost = (material: Material): Material => {
    let clone = clones.get(material);
    if (!clone) {
      clone = material.clone();
      clone.transparent = true;
      clone.opacity = GHOST_OPACITY;
      clone.depthWrite = false;
      // The platform walls and the sides of the track beds lie in one plane: the solid one wins, or both flicker.
      if (!clone.polygonOffset) Object.assign(clone, { polygonOffset: true, polygonOffsetFactor: 1, polygonOffsetUnits: 4 });
      clones.set(material, clone);
    }
    return clone;
  };
  const parts: { object: Object3D; visible: boolean }[] = [];
  const ghosts: { part: string; mesh: Mesh; solid: Material | Material[]; faint: Material | Material[] }[] = [];
  const railed: { geometry: BufferGeometry; count: number }[] = [];
  shell.updateWorldMatrix(true, true);
  const walls = shell.getObjectByName('SHELL-platform-walls');
  const tunnelEnds = walls ? closeTunnel(walls) : [];
  shell.traverse((object) => {
    if (inAny(HIDDEN, object.name)) parts.push({ object, visible: object.visible });
    if (object.name === 'SHELL-tactile') {
      // They lie millimetres over the floor, too little to tell apart from as far away as a floor's view.
      for (const mesh of object.getObjectsByProperty('isMesh', true) as Mesh[]) {
        for (const material of [mesh.material].flat()) Object.assign(material, { polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -4 });
      }
    }
    if (RAILED.has(object.name)) {
      object.traverse((child) => {
        const mesh = child as Mesh;
        if (mesh.isMesh) railed.push({ geometry: mesh.geometry, count: sortRailings(mesh) });
      });
    }
    if (!inAny(FAINT, object.name)) return;
    object.traverse((child) => {
      const mesh = child as Mesh;
      if (!mesh.isMesh) return;
      const solid = mesh.material;
      ghosts.push({ part: object.name, mesh, solid, faint: Array.isArray(solid) ? solid.map(ghost) : ghost(solid) });
    });
  });

  const stairs = shell.getObjectByName('SHELL-stairs');
  const sections = stairs ? Object.entries(CUT_Y).map(([cut, y]) => ({ cut, group: sectionOf(stairs, y) })) : [];
  for (const { group } of sections) shell.add(group);

  let view: ShellView = 'solid';
  let streetOn = true;
  const show = (): void => {
    const hidden = setFor(HIDDEN, view);
    for (const { object, visible } of parts) object.visible = visible && !hidden.has(object.name) && (object.name !== STREET || streetOn);
  };
  const set = (next: ShellView): void => {
    if (next === view) return;
    view = next;
    show();
    for (const { geometry, count } of railed) geometry.setDrawRange(0, next === 'all' ? count : Infinity);
    for (const { cut, group } of sections) group.visible = cut === next;
    const faded = setFor(FAINT, next);
    for (const { part, mesh, solid, faint } of ghosts) {
      const on = faded.has(part);
      mesh.material = on ? faint : solid;
      if (on) ghostMeshes.add(mesh);
      else ghostMeshes.delete(mesh);
    }
  };

  const street = (on: boolean): void => {
    if (on === streetOn) return;
    streetOn = on;
    show();
  };

  return {
    set,
    street,
    relight() {
      for (const [solid, clone] of clones) (clone as MeshStandardMaterial).lightMap = (solid as MeshStandardMaterial).lightMap;
    },
    dispose() {
      set('solid');
      street(true);
      for (const clone of clones.values()) clone.dispose();
      for (const end of tunnelEnds) {
        end.removeFromParent();
        end.geometry.dispose();
      }
      for (const { group } of sections) {
        group.removeFromParent();
        for (const face of group.children) (face as Mesh).geometry.dispose();
      }
    },
  };
}

/**
 * Keeps the shell under `root` in the camera's mode. Its first frame is drawn solid, under the splash, so both
 * sets of shaders are compiled before a switch. A layout effect, so that unmounting restores the solid
 * materials before the assets that own them are disposed.
 */
export function useShellCutaway(root: RefObject<Object3D | null>, shell: Object3D | null, lit: boolean): void {
  const state = useRef<{ cutaway: Cutaway; drawnSolid: boolean }>(null);

  useLayoutEffect(() => {
    if (!root.current) return;
    const cutaway = createCutaway(root.current);
    state.current = { cutaway, drawnSolid: false };
    return () => {
      state.current = null;
      cutaway.dispose();
    };
  }, [root, shell]);

  useLayoutEffect(() => {
    if (lit) state.current?.cutaway.relight();
  }, [lit]);

  // After the camera rig (-0.5), before the composer (1): pose and mode are rendered together.
  useFrame(() => {
    const s = state.current;
    if (!s) return;
    if (s.drawnSolid) {
      s.cutaway.set(shellView);
      s.cutaway.street(outdoors);
    } else s.drawnSolid = true;
  });
}
