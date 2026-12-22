import { Box3, Vector3, type Camera, type Mesh, type Object3D } from 'three';
import { cutPlane } from './cutaway';

interface PickPoint {
  object: Object3D;
  local: Vector3;
}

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
    point = { object: hit, local: b.getCenter(new Vector3()) };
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

/** Pick point in canvas CSS px, maybe outside the canvas; null if hidden or outside the depth range. */
export function projectPickPoint(
  root: Object3D,
  camera: Camera,
  size: { width: number; height: number },
): { x: number; y: number } | null {
  const point = pickPointOf(root);
  world.copy(point.local);
  point.object.localToWorld(world);
  // What a floor cut leaves of a lift or an escalator, not the air over it.
  world.y = Math.min(world.y, cutPlane.constant);
  world.project(camera);
  if (!shown(point.object) || world.z <= -1 || world.z >= 1) return null;
  return { x: ((world.x + 1) / 2) * size.width, y: ((1 - world.y) / 2) * size.height };
}
