import { useFrame } from '@react-three/fiber';
import { useLayoutEffect, useRef, type RefObject } from 'react';
import { Vector3, type BufferGeometry, type Material, type Mesh, type MeshStandardMaterial, type Object3D } from 'three';
import { onOpeningRailing } from './layout';

// Overview cutaway (owner decision 2026-11-22): what is taken away and what stays as a ghost.
// Layout v2: the passage ceiling and the street plinth go too, the passages and wells stay as ghosts so the
// entrances read in the overview.
const HIDDEN = new Set([
  'SHELL-baffles',
  'SHELL-concourse-ceiling',
  'SHELL-platform-ceiling',
  'SHELL-led-strips',
  'SHELL-passage-ceiling',
  'SHELL-street',
]);
const GHOSTED = new Set([
  'SHELL-concourse-floor',
  'SHELL-concourse-walls',
  'SHELL-platform-walls',
  'SHELL-passage-floor',
  'SHELL-passage-walls',
  'SHELL-wells',
  // Strips on every level, street ones at y 18: they fade with the wells and floors they lie on.
  'SHELL-tactile',
]);
const GHOST_OPACITY = 0.12;
const STREET = 'SHELL-street';
/** Their stair handrails and balustrades stay with the solid stairs; the railings round the floor openings go. */
const RAILED = new Set(['SHELL-steel', 'SHELL-glass']);

let active = false;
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
export function setCutawayActive(next: boolean): void {
  active = next;
}

export function cutawayActive(): boolean {
  return active;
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
  set(open: boolean): void;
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

/** Switches a shell between solid and cutaway by swapping references: ghost materials are cloned once. */
export function createCutaway(shell: Object3D): Cutaway {
  const clones = new Map<Material, Material>();
  const ghost = (material: Material): Material => {
    let clone = clones.get(material);
    if (!clone) {
      clone = material.clone();
      clone.transparent = true;
      clone.opacity = GHOST_OPACITY;
      clone.depthWrite = false;
      clones.set(material, clone);
    }
    return clone;
  };
  const roofs: { object: Object3D; visible: boolean }[] = [];
  const streets: Object3D[] = [];
  const ghosts: { mesh: Mesh; solid: Material | Material[]; faint: Material | Material[] }[] = [];
  const railed: { geometry: BufferGeometry; count: number }[] = [];
  shell.updateWorldMatrix(true, true);
  shell.traverse((object) => {
    if (HIDDEN.has(object.name)) roofs.push({ object, visible: object.visible });
    if (object.name === STREET) streets.push(object);
    if (RAILED.has(object.name)) {
      object.traverse((child) => {
        const mesh = child as Mesh;
        if (mesh.isMesh) railed.push({ geometry: mesh.geometry, count: sortRailings(mesh) });
      });
    }
    if (!GHOSTED.has(object.name)) return;
    object.traverse((child) => {
      const mesh = child as Mesh;
      if (!mesh.isMesh) return;
      const solid = mesh.material;
      ghosts.push({ mesh, solid, faint: Array.isArray(solid) ? solid.map(ghost) : ghost(solid) });
    });
  });

  let open = false;
  let streetOn = true;
  const set = (next: boolean): void => {
    if (next === open) return;
    open = next;
    for (const { object, visible } of roofs) object.visible = !next && visible && (object.name !== STREET || streetOn);
    for (const { geometry, count } of railed) geometry.setDrawRange(0, next ? count : Infinity);
    for (const { mesh, solid, faint } of ghosts) {
      mesh.material = next ? faint : solid;
      if (next) ghostMeshes.add(mesh);
      else ghostMeshes.delete(mesh);
    }
  };

  const street = (on: boolean): void => {
    if (on === streetOn) return;
    streetOn = on;
    for (const object of streets) object.visible = on && !open;
  };

  return {
    set,
    street,
    relight() {
      for (const [solid, clone] of clones) (clone as MeshStandardMaterial).lightMap = (solid as MeshStandardMaterial).lightMap;
    },
    dispose() {
      set(false);
      street(true);
      for (const clone of clones.values()) clone.dispose();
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
      s.cutaway.set(active);
      s.cutaway.street(outdoors);
    } else s.drawnSolid = true;
  });
}
