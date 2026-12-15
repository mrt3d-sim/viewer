import { Euler, Matrix4, Quaternion, Vector3, type Object3D } from 'three';
import type { FacilityId } from '../contracts/types';
import { ENTRANCES, FACILITY_LAYOUT, STREET_LIFTS, type Vec3 } from '../scene/layout';
import { FACILITY_IDS } from './facilityIds';

export { FACILITY_IDS, type StationFacilityId } from './facilityIds';

/** Street entrance anchors (not facilities): ENT-<letter> where each entrance meets the street. */
export const ENTRANCE_IDS = ['ENT-A', 'ENT-B', 'ENT-C', 'ENT-D', 'ENT-E', 'ENT-F'] as const;
export type EntranceId = (typeof ENTRANCE_IDS)[number];
/** Concourse-to-street lifts (not facilities): the lift-street prop stands at each. */
export const STREET_LIFT_IDS = ['LIFT-STREET-B', 'LIFT-STREET-DE'] as const;
export type StreetLiftId = (typeof STREET_LIFT_IDS)[number];

export type AnchorId = FacilityId | EntranceId | StreetLiftId;
export type Anchors = Map<AnchorId, Matrix4>;

export function readAnchors(shell: Object3D): Anchors {
  shell.updateWorldMatrix(true, true);
  const anchors: Anchors = new Map();
  for (const id of [...FACILITY_IDS, ...ENTRANCE_IDS, ...STREET_LIFT_IDS]) {
    const node = shell.getObjectByName(id);
    if (node) anchors.set(id, node.matrixWorld.clone());
  }
  return anchors;
}

function pose(position: Vec3, rotationDeg: number): Matrix4 {
  const q = new Quaternion().setFromEuler(new Euler(0, (rotationDeg * Math.PI) / 180, 0));
  return new Matrix4().compose(new Vector3(...position), q, new Vector3(1, 1, 1));
}

/** Anchors from layout.ts (shell.yaml facilities, entrances, street lifts) for placeholder mode, matching the shell nodes. */
export function layoutAnchors(): Anchors {
  const anchors: Anchors = new Map();
  for (const id of FACILITY_IDS) anchors.set(id, pose(FACILITY_LAYOUT[id].position, FACILITY_LAYOUT[id].rotationDeg));
  for (const id of ENTRANCE_IDS) anchors.set(id, pose(ENTRANCES[id].position, ENTRANCES[id].rotationDeg));
  for (const id of STREET_LIFT_IDS) anchors.set(id, pose(STREET_LIFTS[id].position, STREET_LIFTS[id].rotationDeg));
  return anchors;
}
