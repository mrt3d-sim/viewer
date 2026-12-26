import { Box3, Vector3, type Camera, type Mesh, type Object3D } from 'three';
import { cutPlane } from './cutaway';
import type { Vec3 } from './layout';

interface PickPoint {
  object: Object3D;
  local: Vector3;
  /** Of an escalator or a stair: from there to its lower end. */
  foot?: Vector3;
}

/** The places on an escalator or a stair, in shares of the way from its middle to its lower end: from the middle ever farther out to both ends. */
const ALONG = [0, 0.2, -0.2, 0.4, -0.4, 0.6, -0.6, 0.8, -0.8];

const pickPoints = new WeakMap<Object3D, PickPoint>();

/** Centre of the target's hit box (or of its bounds), in a descendant's local frame so moving trains carry it. */
function pickPointOf(root: Object3D): PickPoint {
  const cached = pickPoints.get(root);
  if (cached) return cached;
  let hit: Mesh | undefined;
  root.traverse((o) => {
    const m = o as Mesh;
    if (!hit && m.isMesh && m.userData['pick'] === true) hit = m;
  });
  let point: PickPoint;
  if (hit) {
    const g = hit.geometry;
    if (!g.boundingBox) g.computeBoundingBox();
    const b = g.boundingBox as Box3;
    const foot = hit.userData['foot'] as Vec3 | undefined;
    point = { object: hit, local: b.getCenter(new Vector3()), foot: foot && new Vector3(...foot) };
  } else {
    root.updateWorldMatrix(true, true);
    const b = new Box3().setFromObject(root);
    point = { object: root, local: root.worldToLocal(b.getCenter(new Vector3())) };
  }
  pickPoints.set(root, point);
  return point;
}

/** Visible along with all its parents: the renderer skips what is not, the raycaster does not. */
export function shown(o: Object3D | null): boolean {
  for (let p = o; p; p = p.parent) if (!p.visible) return false;
  return true;
}

const world = new Vector3();

/**
 * Pick point in canvas CSS px, maybe outside the canvas; null if hidden, outside the depth range or not one that `fits`. Of an escalator or a stair the first
 * place that fits: where one stands at its foot, its middle lies over the picture.
 */
export function projectPickPoint(
  root: Object3D,
  camera: Camera,
  size: { width: number; height: number },
  fits: (p: { x: number; y: number }) => boolean = () => true,
): { x: number; y: number } | null {
  const { object, local, foot } = pickPointOf(root);
  if (!shown(object)) return null;
  for (const share of foot ? ALONG : [0]) {
    world.copy(local);
    if (foot) world.addScaledVector(foot, share);
    object.localToWorld(world);
    // What a floor cut leaves of a lift or an escalator, not the air over it.
    world.y = Math.min(world.y, cutPlane.constant);
    world.project(camera);
    const p = { x: ((world.x + 1) / 2) * size.width, y: ((1 - world.y) / 2) * size.height };
    if (world.z > -1 && world.z < 1 && fits(p)) return p;
  }
  return null;
}
