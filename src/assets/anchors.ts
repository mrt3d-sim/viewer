import { Euler, Matrix4, Quaternion, Vector3, type Object3D } from 'three';
import type { FacilityId } from '../contracts/types';
import { FACILITY_LAYOUT } from '../scene/layout';
import { FACILITY_IDS } from './facilityIds';

export { FACILITY_IDS, type StationFacilityId } from './facilityIds';

export type Anchors = Map<FacilityId, Matrix4>;

export function readAnchors(shell: Object3D): Anchors {
  shell.updateWorldMatrix(true, true);
  const anchors: Anchors = new Map();
  for (const id of FACILITY_IDS) {
    const node = shell.getObjectByName(id);
    if (node) anchors.set(id, node.matrixWorld.clone());
  }
  return anchors;
}

/** Anchors from layout.ts (shell.yaml facilities) for placeholder mode, matching the shell nodes. */
export function layoutAnchors(): Anchors {
  const anchors: Anchors = new Map();
  for (const id of FACILITY_IDS) {
    const f = FACILITY_LAYOUT[id];
    const q = new Quaternion().setFromEuler(new Euler(0, (f.rotationDeg * Math.PI) / 180, 0));
    anchors.set(id, new Matrix4().compose(new Vector3(...f.position), q, new Vector3(1, 1, 1)));
  }
  return anchors;
}
