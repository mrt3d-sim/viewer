import type { Vec3 } from '../scene/layout';

export type PresetId =
  | 'overview'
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
  | 'wide-gate';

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
  overview: { eye: [-150, 60, 55], target: [-56.8, 6, 0] },
  concourse: { eye: [-20, 11, 5], target: [-44.3, 8.5, -1] },
  platform: { eye: [-45, 1.8, 3.5], target: [-31, 1.0, -1] },
  // Owner review v2 shot 14 (eye 0.5 m east, clear of the D/E connector's x range): the GATE-1 line and wide gate.
  paid: { eye: [-50.5, 9.8, -9.0], target: [-44.3, 8.5, -3] },
  'ent-a': { eye: [-200, 9.6, 21], target: [-221, 12, 22] },
  'ent-b': { eye: [57, 9.6, 12], target: [63.22, 12, 30] },
  // shell.yaml street_stairs C: x −185.6, foot at z −12, enclosed shaft against the west wall.
  'ent-c': { eye: [-181, 9.8, 1.5], target: [-185.6, 11.5, -20] },
  // shell.yaml D-strip z −24.24…−19.24 (5.0 m): inside the strip, beside ESC-C3's foot.
  'ent-d': { eye: [-74, 10.2, -21.74], target: [-100, 12.5, -21.5] },
  'ent-e': { eye: [-55, 9.6, -22], target: [-30, 12, -22] },
  // shell.yaml F-foot (z −22.01…−18.68): from its west end along the street stair.
  'ent-f': { eye: [56, 9.8, -20.0], target: [80, 13, -20.35] },
  scissors: { eye: [-150, 3.2, -1], target: [-128, -1, 0] },
  // Demo incident: ESC-P2 from the track 1 side of the platform, its lower landing and outage marker in view.
  incident: { eye: [-21, 2.4, -4.4], target: [-7, 3, -1.6] },
  // Owner review v2 shots 12 and 13.
  benches: { eye: [6, 1.7, 3.9], target: [14, 0.5, 0.6] },
  lift: { eye: [13.5, 1.65, 3.6], target: [18.0, 0.8, 0.6] },
  // The GATE-1 wide gate (WIDE_GATES) close up, from the unpaid side.
  'wide-gate': { eye: [-49.5, 9.6, -8.4], target: [-44.3, 8.6, -5.1] },
};

/** Facilities whose alert toast flies to a view of them: the demo incident (decision 91). */
export const FACILITY_PRESET: Readonly<Partial<Record<string, PresetId>>> = { 'ESC-P2': 'incident' };

/** Layout v2 report: above and behind the south end of the box, looking along it at the street datum. */
export const FLY_IN_START: CameraPose = { eye: [-300, 80, 0], target: [-56.8, 18, 0] };

/** Clear of the entrance canopies (roof top 21.0) and the box roof and street plinth (18). */
export const SAFE_Y = 22;
