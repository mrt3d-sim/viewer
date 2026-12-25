import type { Vec3 } from '../scene/layout';

export type PresetId =
  | 'overview'
  | 'floor-street'
  | 'floor-concourse'
  | 'floor-platform'
  | 'concourse'
  | 'platform'
  | 'paid'
  | 'ent-a'
  | 'ent-b'
  | 'ent-c'
  | 'ent-d'
  | 'ent-e'
  | 'ent-f'
  | 'scissors'
  | 'incident'
  | 'benches'
  | 'lift'
  | 'street-a'
  | 'street-b'
  | 'roundabout'
  | 'train-1'
  | 'train-2'
  | 'arrival-1'
  | 'arrival-2';

export interface CameraPose {
  eye: Vec3;
  target: Vec3;
}

/**
 * ../assets/work/layout-v2-phase1-report.md "Suggested camera targets" (concourse = the concourse hall at the
 * GATE-1 line, platform = the foot of group 1). Scissors `proposed`: from the trackway south of the platform,
 * looking at the crossing (shell.yaml track.scissors x_centre −128).
 */
export const PRESETS: Record<PresetId, CameraPose> = {
  overview: { eye: [-150, 60, -55], target: [-56.8, 6, 0] },
  // One floor from above (VIEW-21), diagonally along the hall: across it the box would fill a fifth of the window's height.
  // The street from over the road: beside it stand the buildings.
  'floor-street': { eye: [-262, 60, 22], target: [-150, 18, -5] },
  'floor-concourse': { eye: [-86, 50, -39], target: [-22, 8, 0] },
  'floor-platform': { eye: [-70, 40, -26], target: [-22, 0, 0] },
  concourse: { eye: [-20, 11, -5], target: [-44.3, 8.5, 1] },
  platform: { eye: [-45, 1.8, 3.5], target: [-39.4, 1.48, 1.7] },
  // Owner review v2 shot 14 (eye 0.5 m north, clear of the D/E connector's x range): the GATE-1 line and wide gate,
  // so it also serves as the wide-gate detail view (the near-duplicate "Gate lebar" pose was merged into it).
  paid: { eye: [-50.5, 9.8, 9.0], target: [-44.3, 8.5, 3] },
  // The entrances: each target lies near the foot of the way up. A turn goes round it, and round one farther off it would soon end at a wall.
  'ent-a': { eye: [-132.8, 9.6, -21], target: [-143.3, 10.8, -21.5] },
  // Entrance B: from the wide part before its three ways up (z −25.8), the escalator on the left, the lift, the stair on the right.
  'ent-b': { eye: [31.4, 9.9, -18.3], target: [31.2, 10.55, -25.15] },
  // Entrance C: from the link, whose side wall holds the foot of its stair (x −131.2); it rises south in an enclosed shaft.
  // So near the stair that the sign over the mouth of the link, blank from here, stays out of the picture on the right.
  'ent-c': { eye: [-122.8, 9.8, 1.1], target: [-132.5, 10.7, 1.1] },
  // Entrance D strip, z 19.24…24.24 (5.0 m), from the way in to the foot of ESC-C3 (x −63.9).
  'ent-d': { eye: [-57.2, 10, 20.2], target: [-64.22, 9.79, 20.59] },
  // Between LFT-2's door (x −37.8) and the foot of STR-C3 and ESC-C4 (x −25.7).
  'ent-e': { eye: [-32.7, 9.6, 21.6], target: [-25.85, 10.1, 21.75] },
  // Entrance F: where the way in has turned round the wall, before the foot of the street stair (x 43.5).
  'ent-f': { eye: [40.8, 9.7, 20.35], target: [46.4, 10.65, 20.35] },
  scissors: { eye: [-150, 3.2, -1], target: [-128, -1, 0] },
  // Demo incident: ESC-P2 from the track 1 side of the platform, its lower landing and outage marker in view.
  incident: { eye: [-21, 2.4, -4.4], target: [-7, 3, -1.4] },
  // Owner review v2 shots 12 and 13; the bench eye stands clear of STR-P2's head (x 5.37).
  benches: { eye: [7.2, 1.7, 3.9], target: [14, 0.5, 0.6] },
  lift: { eye: [13.5, 1.65, 3.6], target: [18.0, 0.8, 0.6] },
  // Entrance A as you walk to it: over the crossing, then right. Entrance B from the road, where its doors are: the target lies before
  // the ramp, not under the flat roof, so that a view tilted down over it shows the ramp and the pavement too. The eye is between the bus lane and the cars.
  'street-a': { eye: [-186.5, 20.2, -20.8], target: [-166, 18.7, -22.4] },
  'street-b': { eye: [15.6, 20.4, -6.2], target: [30, 18.8, -21.5] },
  // The pond and its fountain from the south, with the street to Entrance A behind it: offered only while the streets round the station
  // are there. Less than 87 m from its target on the level, so that a turn round the pond passes through no building.
  roundabout: { eye: [-462, 43, 16.5], target: [-378, 18, -2] },
  // Decision 138, "Dalam kereta": in the saloon of the middle car at world x 0…20 (a docked consist is centred on x 0,
  // trackMath STOP_POSITION_M), standing by the far wall and looking along the car at the open platform-side doors.
  // The target is near, so that a turn round it stays in the car.
  'train-1': { eye: [18.5, 1.6, -7.1], target: [13, 1.467, -6.8] },
  'train-2': { eye: [18.5, 1.6, 7.1], target: [13, 1.467, 6.8] },
  // Guided tour: over the rails, 10 m past the place where the train stops (its nose at x 60). It comes head-on, with the platform beside it.
  'arrival-1': { eye: [70, 1.9, -5.8], target: [40, 1.6, -3.6] },
  'arrival-2': { eye: [70, 1.9, 5.8], target: [40, 1.6, 3.6] },
};

/** On an upright phone (`isPortrait`) these views need another place: along the box, not across it, the whole entrance, and over the rails. */
const PORTRAIT: Partial<Record<PresetId, CameraPose>> = {
  overview: { eye: [-215, 75, -12], target: [-80, 0, 0] },
  'floor-street': { eye: [-268, 60, 14], target: [-150, 18, -8] },
  'floor-concourse': { eye: [-104, 48, -7], target: [-28, 8, 0] },
  'floor-platform': { eye: [-85, 38, -6], target: [-22, 0, 0] },
  // The three ways up of Entrance B from the side: from the front only the lift fits in.
  'ent-b': { eye: [43.5, 10.2, -18.6], target: [31, 10.5, -26.5] },
  'street-a': { eye: [-190.5, 20.4, -20.6], target: [-166, 18.7, -22.4] },
  'street-b': { eye: [12.5, 20.6, -6.2], target: [29.5, 18.8, -21.6] },
  roundabout: { eye: [-471, 58, 17], target: [-385, 16, 1] },
  'arrival-1': { eye: [74, 2.6, -6.6], target: [40, 0, -4.2] },
  'arrival-2': { eye: [74, 2.6, 6.6], target: [40, 0, 4.2] },
};

export function presetPose(id: PresetId, portrait: boolean): CameraPose {
  return (portrait && PORTRAIT[id]) || PRESETS[id];
}

/** Where the page opens: at an entrance, as a passenger arrives. */
export const START_VIEW: PresetId = 'street-a';
const APPROACH_M = 6;

/** The pose a few steps before `pose`, on its line of sight. */
export function approach({ eye, target }: CameraPose): CameraPose {
  const d = eye.map((v, i) => target[i]! - v);
  const k = APPROACH_M / Math.hypot(...d);
  return { eye: eye.map((v, i) => v - d[i]! * k) as Vec3, target };
}

/** Facilities whose alert toast flies to a view of them: the demo incident (decision 91). */
export const FACILITY_PRESET: Readonly<Partial<Record<string, PresetId>>> = { 'ESC-P2': 'incident' };

/** Where a flight to `?focus=` and the capture orbit begin. Layout v2 report: above and behind the south end of the box, looking along it at the street datum. */
export const FLY_IN_START: CameraPose = { eye: [-300, 80, 0], target: [-56.8, 18, 0] };

/** Clear of the entrance canopies (roof top 21.0) and the box roof and street plinth (18). */
export const SAFE_Y = 22;
