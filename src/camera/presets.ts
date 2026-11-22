import type { Vec3 } from '../scene/layout';

export type PresetId = 'overview' | 'concourse' | 'platform';

export interface CameraPose {
  eye: Vec3;
  target: Vec3;
}

/**
 * Concourse from ../assets/tools/preview/station.html; overview as the owner approved it with the cutaway
 * (2026-11-22); platform `proposed`. The platform eye stands at the foot of ESC-P1/P2: the preview's pose
 * had LFT-1 across 44 % of the frame.
 */
export const PRESETS: Record<PresetId, CameraPose> = {
  overview: { eye: [-105, 48, 42], target: [-18, 2, 0] },
  concourse: { eye: [-14, 9, 2], target: [-30, 6.3, -6.5] },
  platform: { eye: [-40.6, 1.7, 0], target: [-20, 0.5, 0] },
};

/** `proposed`: above and behind the entrance stub on the concourse axis, higher than the overview. */
export const FLY_IN_START: CameraPose = { eye: [-150, 70, 0], target: [-60, 11.5, 0] };

/** Clear of the box roof and the concourse ceiling (y 11.5). */
export const SAFE_Y = 14;
