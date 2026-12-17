import { Box3, Vector3 } from 'three';
import { framePose } from '../camera/nudge';
import { FACILITY_PRESET, PRESETS, type CameraPose, type PresetId } from '../camera/presets';
import { pickRegistry } from '../scene/picking';
import { targetKey, type SelectionTarget } from '../selection/selection';

const box = new Box3();
const centre = new Vector3();

/** Where a panel click flies: the object's own view when it has one, else the object framed from the current bearing. */
export function viewOf(target: SelectionTarget, from: CameraPose): { id: PresetId | null; pose: CameraPose } | null {
  const preset = target.kind === 'platform' ? 'platform' : target.kind === 'facility' ? FACILITY_PRESET[target.id] : undefined;
  if (preset) return { id: preset, pose: PRESETS[preset] };
  const obj = pickRegistry.get(targetKey(target));
  if (!obj) return null;
  box.setFromObject(obj).getCenter(centre);
  return { id: null, pose: framePose(centre.toArray(), from) };
}
