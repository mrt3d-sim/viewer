import type { Vec3 } from '../scene/layout';

export type PresetId = 'overview' | 'concourse' | 'platform';

export interface CameraPose {
  eye: Vec3;
  target: Vec3;
}

/** Concourse and platform from ../assets/tools/preview/station.html; overview `proposed`. */
export const PRESETS: Record<PresetId, CameraPose> = {
  overview: { eye: [-95, 22, 30], target: [0, 2, 0] },
  concourse: { eye: [-14, 9, 2], target: [-30, 6.3, -6.5] },
  platform: { eye: [12, 1.7, 2.5], target: [40, 1.3, -5.5] },
};

/** Above and behind the entrance stub, on the concourse axis. */
export const FLY_IN_START: CameraPose = { eye: [-150, 30, 0], target: [-60, 11.5, 0] };

/** Clear of the box roof and the concourse ceiling (y 11.5). */
export const SAFE_Y = 14;
