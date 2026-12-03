import { Euler, Matrix4, Quaternion, Vector3, type Object3D } from 'three';
import type { FacilityId } from '../contracts/types';
import { FACILITY_LAYOUT, STREET_Y } from '../scene/layout';
import { FACILITY_IDS, type StationFacilityId } from './facilityIds';

export { FACILITY_IDS, type StationFacilityId } from './facilityIds';

/** Street entrance anchors (not facilities): one per ESC-C pair, at the pair's centre on the street. */
export const ENTRANCE_IDS = ['ENT-1', 'ENT-2'] as const;
export type EntranceId = (typeof ENTRANCE_IDS)[number];
const ENTRANCE_PAIRS: Record<EntranceId, readonly [StationFacilityId, StationFacilityId]> = {
  'ENT-1': ['ESC-C1', 'ESC-C2'],
  'ENT-2': ['ESC-C3', 'ESC-C4'],
};

export type Anchors = Map<FacilityId | EntranceId, Matrix4>;

export function readAnchors(shell: Object3D): Anchors {
  shell.updateWorldMatrix(true, true);
  const anchors: Anchors = new Map();
  for (const id of [...FACILITY_IDS, ...ENTRANCE_IDS]) {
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
  // As scripts/blender/shell.py in ../assets: x of the pair, mean z, street level.
  for (const id of ENTRANCE_IDS) {
    const [a, b] = ENTRANCE_PAIRS[id].map((e) => FACILITY_LAYOUT[e].position);
    anchors.set(id, new Matrix4().makeTranslation(a![0], STREET_Y, (a![2] + b![2]) / 2));
  }
  return anchors;
}
