import type { Vec3 } from '../scene/layout';

export type PresetId =
  | 'overview'
  | 'floor-street'
  | 'floor-concourse'
  | 'floor-platform'
  | 'concourse'
  | 'platform'
  | 'paid'
  | 'security'
  | 'ent-a'
  | 'ent-b'
  | 'ent-c'
  | 'ent-d'
  | 'ent-e'
  | 'ent-f'
  | 'scissors'
  | 'incident'
  | 'benches'
  | 'side-exit'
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
 * The views of the menu and the tour. Scissors `proposed`: from the trackway south of the platform, looking at the crossing
 * (shell.yaml track.scissors x_centre −128). Indoors each target lies on the line of sight within a few steps of the eye: a turn goes
 * round it, and round one farther off it would soon end at a wall, a column or the screen doors.
 */
export const PRESETS: Record<PresetId, CameraPose> = {
  overview: { eye: [-150, 60, -55], target: [-56.8, 6, 0] },
  // One floor from above (VIEW-21), diagonally along the hall: across it the box would fill a fifth of the window's height.
  // The street from over the road: beside it stand the buildings.
  'floor-street': { eye: [-262, 60, 22], target: [-150, 18, -5] },
  'floor-concourse': { eye: [-76, 50, -39], target: [-12, 8, 0] },
  'floor-platform': { eye: [-70, 40, -26], target: [-22, 0, 0] },
  // At the head of ESC-P1: the way down, the columns under their vaults, the GATE-1 line on both sides of its office. The target
  // leaves room to zoom in; farther off, a turn would put a column before it.
  concourse: { eye: [-13.2, 10.3, -4.7], target: [-19, 9.94, -3.24] },
  // Before the foot of ESC-P1, along the lane between the columns and the screen doors of track 1.
  platform: { eye: [-41.4, 1.7, -3.3], target: [-37.6, 1.57, -2.75] },
  // The GATE-1 line from outside, past the security check: the gates, the ticket office beside them, and the hall behind.
  paid: { eye: [-41.2, 10.1, -8], target: [-36.2, 9.5, -4.2] },
  // The security check before that line, from the gates: here one sees who comes through the detector, and the bag that comes out of the machine.
  security: { eye: [-38.3, 10, -5.3], target: [-42.4, 9.1, -4.4] },
  // The entrances: each target lies near the foot of the way up. In all but B the eye is so near that the top of it shows under the ceiling, with daylight but in C.
  'ent-a': { eye: [-138.7, 9.6, -21.7], target: [-143.3, 10.4, -22] },
  // Entrance B: from the wide part before its three ways up (z −25.8), the escalator on the left, the lift, the stair on the right.
  'ent-b': { eye: [31.4, 9.6, -18.3], target: [31.2, 9.9, -25.15] },
  // Entrance C: from the link, whose side wall holds the foot of its stair (x −131.2); it rises south in an enclosed shaft.
  // The gates to the buses stand before it. So low because higher up the ceiling hides the top of the stair.
  'ent-c': { eye: [-125, 9.1, 0.7], target: [-130.9, 9.5, 0.9] },
  // Entrance D strip, z 19.24…24.6, from the way in to the foot of ESC-C3 (x −63.9).
  'ent-d': { eye: [-59.6, 9.6, 21.2], target: [-64.4, 10.4, 21.4] },
  // Between LFT-2's door (x −37.8) and the foot of STR-C3 and ESC-C4 (x −25.7).
  'ent-e': { eye: [-29.6, 9.6, 21.7], target: [-25.2, 10.3, 21.9] },
  // Entrance F: where the way in turns, before the foot of the street stair (x 43.5).
  'ent-f': { eye: [40.8, 9.7, 20.35], target: [46.4, 10.65, 20.35] },
  scissors: { eye: [-150, 3.2, -1], target: [-128, -1, 0] },
  // Demo incident: the open front of ESC-P2, from the side of the stair, so that the platform shows beside it. Walls close the other sides:
  // only from here, between the south group and this one, nothing stands before the outage marker.
  incident: { eye: [-17.3, 1.7, 1.7], target: [-14.46, 1.63, -0.16] },
  // Along the row of benches in the south, beside its first one: the second is near and whole, the next two lead to the stairs.
  benches: { eye: [-53.8, 1.65, -3.5], target: [-50.75, 0.8, -0.8] },
  // The gates of the side exit and the sign over them, from the paid area, between the columns and the railing of the way down.
  'side-exit': { eye: [1.75, 9.7, -2.4], target: [-1.32, 9.11, -5.21] },
  // The door of the platform lift and who waits before it, from the lane of track 2: from the other one they stand against the light.
  lift: { eye: [3.8, 2, 4], target: [4.7, 1.16, 1.28] },
  // Entrance A as you walk to it: over the crossing, then right. The eye is so low and so far back that the bicycle rack in front stands
  // whole over the chart of the trains; from farther back a turn to the right would go through the lamps of the crossing.
  // Entrance B from the road, where its doors are: the target lies before the ramp, not under the flat roof, so that a view tilted down
  // over it shows the ramp and the pavement too. The eye is between the bus lane and the cars.
  'street-a': { eye: [-192.1, 19.7, -21.6], target: [-173, 18.1, -23.1] },
  'street-b': { eye: [15.6, 20.4, -6.2], target: [30, 18.8, -21.5] },
  // The pond and its fountain from the south, with the street to Entrance A behind it: offered only while the streets round the station
  // are there. Less than 87 m from its target on the level, so that a turn round the pond passes through no building.
  roundabout: { eye: [-462, 43, 16.5], target: [-378, 18, -2] },
  // Decision 138, "Dalam kereta": in the saloon of the middle car at world x 0…20 (a docked consist is centred on x 0,
  // trackMath STOP_POSITION_M), standing by the far wall and looking along the car at the open platform-side doors.
  // The target is near, so that a turn round it stays in the car.
  'train-1': { eye: [18.5, 1.6, -7.1], target: [13, 1.467, -6.8] },
  'train-2': { eye: [18.5, 1.6, 7.1], target: [13, 1.467, 6.8] },
  // Guided tour: a few steps past the place where the train stops (its nose at x 60). It comes head-on; from the outer wall, so near the end
  // wall of the platform (x 62.5) that this stays out of the picture, one sees the platform through its doors. The target is near, so that a
  // step back stays inside the outer wall.
  'arrival-1': { eye: [63.6, 1.9, -9.1], target: [58.8, 1.75, -7.7] },
  'arrival-2': { eye: [63.6, 1.9, 9.1], target: [58.8, 1.75, 7.7] },
};

/** On an upright phone (`isPortrait`) these views need another place: along the box, not across it, the whole entrance, and down on the rails. */
const PORTRAIT: Partial<Record<PresetId, CameraPose>> = {
  overview: { eye: [-215, 75, -12], target: [-80, 0, 0] },
  'floor-street': { eye: [-268, 60, 14], target: [-150, 18, -8] },
  // The closed rooms south of the hall lie under the sheet.
  'floor-concourse': { eye: [-82, 46, -6.5], target: [-8, 8, 0] },
  'floor-platform': { eye: [-85, 38, -6], target: [-22, 0, 0] },
  // The ticket office and the gates beside it: from the place of the wide view a column stands before them.
  concourse: { eye: [-17.6, 10.4, -7], target: [-23.06, 10, -5.74] },
  // Nearer to the screen doors: from the place of the wide view the first column fills the middle.
  platform: { eye: [-41.4, 1.7, -3.9], target: [-38.42, 1.58, -3.59] },
  // Turned less: the marker lies between the toolbar and the floor switch, over the foot of the escalator.
  incident: { eye: [-17.4, 1.8, 2.3], target: [-15.1, 1.49, 0.73] },
  // More of the gates beside the office.
  paid: { eye: [-41.4, 10.1, -8], target: [-36, 9.4, -4.9] },
  // Farther off, over the gates: the detector stands between the toolbar and the floor switch, the guard under that one, and the bag beside her who waits for it.
  security: { eye: [-35.1, 10.4, -5.4], target: [-42.4, 9.2, -4.7] },
  // The escalator, and its sign when it is out of service, away from the edge.
  'ent-a': { eye: [-138.7, 9.6, -21.7], target: [-143.3, 10.4, -22.6] },
  'ent-e': { eye: [-29.6, 9.6, 21.7], target: [-25.2, 10.3, 22.4] },
  // All four from the south end of the row: from the place of the wide view only two fit in, one of them under the toolbar.
  benches: { eye: [-60.7, 1.8, -1], target: [-56.55, 0.7, -0.15] },
  // From before the lift: nearer, not all of the gates fit in. The sign is clear of the floor switch, in low windows too.
  'side-exit': { eye: [3.8, 10.2, -0.3], target: [0.72, 10.33, -3.14] },
  // The door of the lift whole, between the toolbar and the floor switch: from the place of the wide view the switch covers it.
  lift: { eye: [3.1, 1.85, -4.2], target: [4.28, 1.47, -2.14] },
  // The three ways up of Entrance B from the side: from the front only the lift fits in.
  'ent-b': { eye: [42, 10.2, -19], target: [37.7, 10.3, -21.9] },
  // Straight along the pavement: from the place of the wide view the floor switch lies over the entrance.
  'street-a': { eye: [-192.1, 19.6, -22.2], target: [-172.9, 18.55, -22.2] },
  'street-b': { eye: [12.5, 20.6, -6.2], target: [29.5, 18.8, -21.6] },
  roundabout: { eye: [-471, 58, 17], target: [-385, 16, 1] },
  // The train shows beside the floor switch while it is far off, from windows 360 px wide on, and fits in when it stands.
  'arrival-1': { eye: [69, 2.2, -8.5], target: [59, 1.55, -7.6] },
  'arrival-2': { eye: [69, 2.2, 8.5], target: [59, 1.55, 7.6] },
};

/**
 * In a wide window lower than this the card of the tour would lie over the front of the train, most of all where the bar of a recording
 * pushes it down: there the train stands to the right of the card. Narrower than `SHEET` the card is a sheet at the bottom (app.css), and
 * the train stands over it as on an upright phone.
 */
const LOW = 700;
const SHEET = 600;
const BESIDE_CARD: Partial<Record<PresetId, CameraPose>> = {
  'arrival-1': { eye: [69, 2.2, -8.5], target: [65, 1.4, -5.6] },
  'arrival-2': { eye: [69, 2.2, 8.5], target: [66.1, 1.6, 9.2] },
};

export function presetPose(id: PresetId, portrait: boolean, width = SHEET, height = LOW): CameraPose {
  const beside = BESIDE_CARD[id];
  if (beside && !portrait && width >= SHEET && height < LOW) return beside;
  return ((portrait || (beside && width < SHEET)) && PORTRAIT[id]) || PRESETS[id];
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
