import { BackSide, FrontSide, Mesh, Raycaster, Vector3, type Intersection, type Material, type Object3D, type Ray } from 'three';
import { targetKey, type SelectionTarget } from '../selection/selection';
import { cutawayActive, underCut } from './cutaway';
import { shown } from './pickPoint';

/** targetKey → Pickable root, for popups, outlines and test hooks. */
export const pickRegistry = new Map<string, Object3D>();
const pickTargets = new Map<Object3D, SelectionTarget>();
let pickVersion = 0;

export function pickRegistryVersion(): number {
  return pickVersion;
}

export function registerPick(target: SelectionTarget, root: Object3D): () => void {
  const key = targetKey(target);
  pickRegistry.set(key, root);
  pickTargets.set(root, target);
  pickVersion += 1;
  return () => {
    pickTargets.delete(root);
    if (pickRegistry.get(key) === root) pickRegistry.delete(key);
    pickVersion += 1;
  };
}

/** targetKey → visual roots to outline (real props, or outline-only proxies where none exist). */
export const outlineRegistry = new Map<string, Object3D[]>();
let outlineVersion = 0;

export function outlineRegistryVersion(): number {
  return outlineVersion;
}

export function registerOutline(key: string, roots: Object3D[]): () => void {
  outlineRegistry.set(key, roots);
  outlineVersion += 1;
  return () => {
    if (outlineRegistry.get(key) === roots) outlineRegistry.delete(key);
    outlineVersion += 1;
  };
}

/** Layer for outline-only proxy meshes: never drawn by the camera (layer 0) nor hit by the raycaster. */
export const OUTLINE_PROXY_LAYER = 11;

/** Roots (shell) whose meshes block picks behind them while they are drawn solid. */
export const blockerRoots = new Set<Object3D>();

/** A train behind the nearest pickable hit by up to this much still wins (the PSD box sits ~1.7 m in front). */
export const TRAIN_WINDOW_M = 3;
const BLOCK_EPSILON_M = 0.05;

/** Raycast of a spare pick volume (userData.spare): it exists only while the cutaway is shown. */
export function spareRaycast(this: Mesh, raycaster: Raycaster, hits: Intersection[]): void {
  if (cutawayActive()) Mesh.prototype.raycast.call(this, raycaster, hits);
}

/**
 * Raycast of a pick volume that a floor cut may go through: only what is left under the cut is there, and a ray that comes
 * through the cut into the volume hits it at the cut.
 */
export function volumeRaycast(this: Mesh, raycaster: Raycaster, hits: Intersection[]): void {
  const [near, far] = underCut(raycaster.ray);
  const material = this.material as Material;
  const cast = (side: typeof FrontSide | typeof BackSide): Intersection[] => {
    const found: Intersection[] = [];
    material.side = side;
    Mesh.prototype.raycast.call(this, raycaster, found);
    material.side = FrontSide;
    return found;
  };
  const entries = cast(FrontSide);
  const before = (list: Intersection[]): number => list.filter((h) => h.distance < near).length;
  const first = entries[0];
  if (first && near > 0 && near < Infinity && before(entries) > before(cast(BackSide))) {
    hits.push({ ...first, distance: near, point: raycaster.ray.at(near, new Vector3()) });
  }
  hits.push(...entries.filter((h) => h.distance >= near && h.distance <= far));
}

const RANK: Record<SelectionTarget['kind'], number> = { train: 3, facility: 2, platform: 1 };

export interface PickHit {
  object: Object3D;
  distance: number;
}

function targetOf(o: Object3D): SelectionTarget | null {
  for (let p: Object3D | null = o; p; p = p.parent) {
    const t = pickTargets.get(p);
    if (t) return t;
  }
  return null;
}

/** Handrails and railings: too thin to hide what stands behind them, so a click on one goes there. */
const RAILS = 'SHELL-steel';

function blocks(o: Object3D): boolean {
  const mesh = o as Mesh;
  if (!mesh.isMesh || mesh.name === RAILS || !shown(mesh)) return false;
  const mats: Material[] = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
  return mats.some((m) => m.visible && m.depthWrite);
}

/**
 * Target for a pointer ray: among pickable hits in front of the first opaque non-pickable mesh and within
 * TRAIN_WINDOW_M of the nearest, the highest rank wins (train > facility > platform), ties by distance.
 * A spare hit only counts where no real pick is in reach, and never past a blocker.
 */
export function choosePick(hits: readonly PickHit[]): SelectionTarget | null {
  const sorted = [...hits].sort((a, b) => a.distance - b.distance);
  const picks: { target: SelectionTarget; distance: number }[] = [];
  let spare: SelectionTarget | undefined;
  let spareDistance = Infinity;
  let blocker = Infinity;
  for (const h of sorted) {
    const target = shown(h.object) ? targetOf(h.object) : null;
    if (target && h.object.userData['spare'] === true) {
      if (!spare) {
        spare = target;
        spareDistance = h.distance;
      }
    } else if (target) picks.push({ target, distance: h.distance });
    else if (blocker === Infinity && blocks(h.object)) blocker = h.distance;
  }
  const nearest = picks[0];
  const reach = blocker + BLOCK_EPSILON_M;
  if (!nearest || nearest.distance > reach) return spare && spareDistance <= reach ? spare : null;
  let best = nearest;
  for (const p of picks) {
    if (p.distance > reach || p.distance > nearest.distance + TRAIN_WINDOW_M) break;
    if (RANK[p.target.kind] > RANK[best.target.kind]) best = p;
  }
  return best.target;
}

const raycaster = new Raycaster();

/** Hits on the shell blockers along the event ray (R3F only reports objects with handlers). */
export function blockerHits(ray: Ray): PickHit[] {
  if (blockerRoots.size === 0) return [];
  raycaster.ray.copy(ray);
  [raycaster.near, raycaster.far] = underCut(ray);
  return raycaster.intersectObjects([...blockerRoots], true);
}
