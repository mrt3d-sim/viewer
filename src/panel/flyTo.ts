import { Box3, Vector3 } from 'three';
import { isPortrait } from '../camera/fov';
import { frameFacility, framePose } from '../camera/nudge';
import { FACILITY_PRESET, presetPose, type CameraPose, type PresetId } from '../camera/presets';
import type { StationFacilityId } from '../assets/facilityIds';
import { pickRegistry } from '../scene/picking';
import { targetKey, type SelectionTarget } from '../selection/selection';

const box = new Box3();
const centre = new Vector3();

/** Where a panel click flies: the object's own view when it has one, else a facility framed from its front and a train from the current bearing. */
export function viewOf(target: SelectionTarget, from: CameraPose): { id: PresetId | null; pose: CameraPose } | null {
  const preset = target.kind === 'platform' ? 'platform' : target.kind === 'facility' ? FACILITY_PRESET[target.id] : undefined;
  if (preset) return { id: preset, pose: presetPose(preset, isPortrait(window.innerWidth, window.innerHeight)) };
  const obj = pickRegistry.get(targetKey(target));
  if (!obj) return null;
  // Only the station's own facilities have a pick root.
  if (target.kind === 'facility') return { id: null, pose: frameFacility(target.id as StationFacilityId) };
  box.setFromObject(obj).getCenter(centre);
  return { id: null, pose: framePose(centre.toArray(), from) };
}
