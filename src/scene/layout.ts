import { Vector3 } from 'three';
import type { StationFacilityId as FacilityId } from '../assets/facilityIds';
import type { CrowdId } from '../assets/manifest';

/** Contract Track is a number; the station has tracks 1 and 2. */
export type Track = 1 | 2;

// All values in metres, glTF frame of ../assets (origin = platform centre on the B2 platform floor,
// +X north, +Y up, +Z east). `shell.yaml` = ../assets/params/shell.yaml, which has the same numbers.

export type Vec3 = [number, number, number];

/** shell.yaml levels.platform_ffl. */
export const PLATFORM_Y = 0;
/** shell.yaml levels.concourse_ffl. */
export const CONCOURSE_Y = 8.0;
/** shell.yaml levels.street_datum; ESC-C/STR-C top. */
export const STREET_Y = 18.0;
/** shell.yaml levels.platform_height: the closed ceiling over the platform; over the tracks it is higher (trackway_height 5.0). */
export const PLATFORM_HEIGHT = 3.4;
/** shell.yaml box.length / box.width / box.centre_x (box x −256.8…143.2; the platform stays centred on 0). */
export const BOX_LENGTH = 400;
export const BOX_WIDTH = 20;
export const BOX_CENTRE_X = -56.8;

/** Axis-aligned floor rectangle, x0..x1 / z0..z1. */
export interface Rect {
  x: [number, number];
  z: [number, number];
}

const rect = (x0: number, x1: number, z0: number, z1: number): Rect => ({ x: [x0, x1], z: [z0, z1] });

/** shell.yaml concourse.public (S-corridor, S-stub, hall): the public concourse inside the box; assumption. */
export const CONCOURSE_PUBLIC: readonly Rect[] = [
  rect(-140.32, -49.7, -9.7, -2.5),
  rect(-140.32, -131.2, -2.5, -1.25),
  rect(-49.7, 52, -9.7, 9.7),
];

export type EntranceLetter = 'A' | 'B' | 'C' | 'D' | 'E' | 'F';

/** shell.yaml entrances[].passage: concourse-level passages out of the box to each entrance; assumption. */
export const PASSAGES: Record<EntranceLetter, readonly Rect[]> = {
  A: [rect(-140.32, -130.12, -24.86, -9.7), rect(-168.8, -140.32, -24.86, -19.86)],
  B: [
    rect(31, 43.44, -17.85, -9.7),
    rect(26, 43.44, -25.83, -17.85),
    rect(26, 28.65, -46.9, -25.83),
    rect(29.35, 31.45, -34.7, -25.83),
    rect(32.5, 35.7, -46.9, -25.83),
  ],
  C: [rect(-131.2, -117.92, -2.5, 9.7), rect(-152.8, -131.2, -0.65, 1.75)],
  D: [rect(-89, -46.9, 19.24, 24.6), rect(-46.9, -36.9, 9.7, 24.6)],
  E: [rect(-36.9, 0.7, 19.86, 24.6), rect(-36.9, -31, 16.5, 19.86), rect(-42.8, -34.8, 24.6, 26.1)],
  F: [rect(35, 43.48, 9.7, 18.68), rect(35, 68.1, 18.68, 22.01)],
};

/** The gates of the bus station: from the wall with Entrance C's stair to three cabinets, between two fences, 0.1 m wider than the stair on both sides; `assumption`. */
export const BUS_GATES = rect(-131.2, -127.2, -0.75, 1.85);
/** One of their cabinets: how wide, long and high, and from its middle to that of the next. */
export const BUS_CABINET = { wide: 0.28, long: 1.3, high: 1.04, pitch: 0.87 } as const;
/** The arms of its turnstile: how far behind its front they turn, how far they reach to both sides, and from … to over the floor. */
export const BUS_ARMS = { behind: 0.85, reach: 0.26, low: 0.55, high: 0.9 } as const;
/** Half the width of the rail on the fences beside them. */
export const BUS_RAIL = 0.045;

export function inRect(r: Rect, x: number, z: number, margin = 0): boolean {
  return x > r.x[0] + margin && x < r.x[1] - margin && z > r.z[0] + margin && z < r.z[1] - margin;
}
/** shell.yaml platform.length / platform.edge_offset. */
export const PLATFORM_LENGTH = 125;
export const PLATFORM_EDGE = 5;

/** ±shell.yaml track.centre_offset; track 1 = PSD-1 side (west, −Z), constraints "Track sides". */
export const TRACK_Z: Record<Track, number> = { 1: -6.6, 2: 6.6 };
/** −shell.yaml track.bed_depth: rail top, car base (assets README "Vertical datum"). */
export const RAIL_Y = -1.15;
/** Trackbed span beside the platform: platform edge 5 to the box inner face 9.7 (shell.yaml concourse.public). */
export const TRACKBED_Z: Record<Track, [number, number]> = { 1: [-9.7, -5], 2: [5, 9.7] };

/** Centre of SHELL-psd-rail-n (edge 5 + psd_rail_width 0.25 / 2 inward); tools/preview/placements.json. */
export const PSD_Z: Record<Track, number> = { 1: -4.875, 2: 4.875 };
/** psd-panel front +Z is the platform side: track 2 panels turn to face −Z. */
export const PSD_YAW: Record<Track, number> = { 1: 0, 2: Math.PI };
/** shell.yaml psd.door_pitch and psd.door_count_per_side; bays run −60…60 (README "Stopping datum"). */
export const PSD_PITCH = 5;
export const PSD_BAYS = 24;
/** shell.yaml psd.height. */
export const PSD_HEIGHT = 2.4;

export function psdBayCentres(): number[] {
  const first = -((PSD_BAYS - 1) * PSD_PITCH) / 2;
  return Array.from({ length: PSD_BAYS }, (_, i) => first + i * PSD_PITCH);
}

/** placements.json ticket-gate: 0.3 m cabinet + 0.6 m lane; assumption. */
export const GATE_PITCH = 0.9;

export type GateId = 'GATE-1' | 'GATE-2';

/** A prop root on the floor and its turn about +Y. */
export interface Pose {
  position: Vec3;
  yaw: number;
}

/**
 * placements.json ticket-gate rows, west and east of the ticket office: the first cabinet and how many, one more than there
 * are lanes. Passengers walk +X through GATE-1 (yaw 0) and −X through GATE-2 (yaw 180). Assumption, pending the owner's count.
 */
const GATE_ROWS: Record<GateId, { rows: readonly { z: number; cabinets: number }[]; yaw: number }> = {
  'GATE-1': { rows: [{ z: -6.71, cabinets: 5 }, { z: 3.15, cabinets: 5 }], yaw: 0 },
  'GATE-2': { rows: [{ z: -6.75, cabinets: 5 }, { z: 3.11, cabinets: 5 }], yaw: Math.PI },
};

export function gateCabinets(gate: GateId): { position: Vector3; yaw: number }[] {
  const [x] = FACILITY_LAYOUT[gate].position;
  const { rows, yaw } = GATE_ROWS[gate];
  return rows.flatMap(({ z, cabinets }) =>
    Array.from({ length: cabinets }, (_, i) => ({ position: new Vector3(x, CONCOURSE_Y, z + i * GATE_PITCH), yaw })),
  );
}

/** placements.json ticket-gate-wide: one per gate line at the +Z end, or none; assumption. */
export const WIDE_GATES: Partial<Record<GateId, Pose>> = {
  'GATE-1': { position: [-34.8, CONCOURSE_Y, 8.25], yaw: 0 },
  'GATE-2': { position: [27.2, CONCOURSE_Y, 8.25], yaw: Math.PI },
};

/** The escalator prop fits only the 8 m platform rise (assets README "Prop placement convention"). */
export const ESCALATOR_PROP_IDS = ['ESC-P1', 'ESC-P2'] as const satisfies readonly FacilityId[];
/** Concourse-to-street escalators (10 m rise): the escalator-concourse prop. */
export const ESCALATOR_CONCOURSE_IDS = ['ESC-C1', 'ESC-C2', 'ESC-C3', 'ESC-C4'] as const satisfies readonly FacilityId[];

type FacilityKind = 'escalator' | 'stair' | 'lift' | 'gate' | 'psd';

interface FacilityLayout {
  kind: FacilityKind;
  /** Anchor position = footprint centre; y = level floor. */
  position: Vec3;
  /** Along X before rotation. */
  length: number;
  /** Along Z before rotation. */
  width: number;
  /** About +Y: 0 rises +X, 180 −X, −90 +Z, 90 −Z. */
  rotationDeg: number;
}

function fac(kind: FacilityKind, level: 'platform' | 'concourse', x: number, z: number, length: number, width: number, rotationDeg = 0): FacilityLayout {
  return { kind, position: [x, level === 'platform' ? PLATFORM_Y : CONCOURSE_Y, z], length, width, rotationDeg };
}

/** shell.yaml `facilities` (layout v2 trace, positions `assumption` there); PSD-n from the shell anchors. */
export const FACILITY_LAYOUT: Record<FacilityId, FacilityLayout> = {
  'ESC-C1': fac('escalator', 'concourse', -153.8, -23.66, 21, 1.6, 180),
  'ESC-C2': fac('escalator', 'concourse', 27.8, -36, 21, 1.6, 90),
  'ESC-C3': fac('escalator', 'concourse', -74.4, 21.46, 21, 1.6, 180),
  'ESC-C4': fac('escalator', 'concourse', -14.6, 23.44, 21, 1.6),
  'ESC-P1': fac('escalator', 'platform', -26.85, -1, 17.5, 1.6),
  'ESC-P2': fac('escalator', 'platform', -5.35, -1, 17.5, 1.6),
  'STR-C1': fac('stair', 'concourse', -153.5, -21.46, 21.6, 2.4, 180),
  'STR-C2': fac('stair', 'concourse', 34.1, -35.7, 21.6, 2.4, 90),
  'STR-C3': fac('stair', 'concourse', -14.9, 21.4, 21.6, 2.4),
  'STR-C4': fac('stair', 'concourse', 54.3, 20.35, 21.6, 2.4),
  'STR-P1': fac('stair', 'platform', -26.65, 0.8, 17.1, 2),
  'STR-P2': fac('stair', 'platform', -5.15, 0.8, 17.1, 2),
  'STR-P3': fac('stair', 'platform', 18.95, 0, 17.1, 3.6, 180),
  'LFT-1': fac('lift', 'platform', 6.9, 0, 2, 2, -90),
  'LFT-2': fac('lift', 'concourse', -38.8, 21.6, 2, 2, 90),
  'LFT-3': fac('lift', 'concourse', 30.4, -33.5, 2, 2),
  'GATE-1': fac('gate', 'concourse', -34.8, 1.05, 16.5, 3, -90),
  'GATE-2': fac('gate', 'concourse', 27.2, 1.05, 16.5, 3, -90),
  'PSD-1': fac('psd', 'platform', 0, -PLATFORM_EDGE, 120, 0.3),
  'PSD-2': fac('psd', 'platform', 0, PLATFORM_EDGE, 120, 0.3),
};

/** A street anchor (not a facility): position and turn about +Y in degrees. */
export interface StreetAnchor {
  position: Vec3;
  rotationDeg: number;
}

/** shell.yaml entrances (ENT-A..F street ends, y = street datum); assumption (layout v2 trace). */
export const ENTRANCES: Record<`ENT-${EntranceLetter}`, StreetAnchor> = {
  'ENT-A': { position: [-165.8, STREET_Y, -22.36], rotationDeg: 180 },
  'ENT-B': { position: [31.2, STREET_Y, -28.3], rotationDeg: -90 },
  'ENT-C': { position: [-154.2, STREET_Y, 0.55], rotationDeg: 180 },
  'ENT-D': { position: [-86.4, STREET_Y, 21.46], rotationDeg: 180 },
  'ENT-E': { position: [-2.3, STREET_Y, 22.2], rotationDeg: 0 },
  'ENT-F': { position: [65.5, STREET_Y, 20.35], rotationDeg: 0 },
};

/** Gate cabinet hit height (assumption: cabinet 1.0 m plus top overhang). */
export const GATE_HIT_HEIGHT = 1.2;

/** Lift shafts stand this far above the upper floor they serve (the lift props: 11 m and 13 m). */
const LIFT_HEAD_M = 3;

export interface HitBox {
  size: Vec3;
  centre: Vec3;
}

/** Rise of an escalator, stair or lift car from its floor: platform to concourse, concourse to street. */
export function facilityRise(id: FacilityId): number {
  return FACILITY_LAYOUT[id].position[1] === PLATFORM_Y ? CONCOURSE_Y - PLATFORM_Y : STREET_Y - CONCOURSE_Y;
}

function hitBox(id: FacilityId): HitBox {
  const f = FACILITY_LAYOUT[id];
  const [x, y, z] = f.position;
  const height = (() => {
    switch (f.kind) {
      case 'escalator':
      case 'stair':
        return facilityRise(id);
      case 'lift':
        return facilityRise(id) + LIFT_HEAD_M;
      case 'gate':
        return GATE_HIT_HEIGHT;
      case 'psd':
        return PSD_HEIGHT;
    }
  })();
  const turned = Math.abs(f.rotationDeg) === 90;
  const size: Vec3 = turned ? [f.width, height, f.length] : [f.length, height, f.width];
  if (f.kind === 'psd') return { size, centre: [x, y + height / 2, PSD_Z[z < 0 ? 1 : 2]] };
  return { size, centre: [x, y + height / 2, z] };
}

export const FACILITY_BOXES = Object.fromEntries(
  (Object.keys(FACILITY_LAYOUT) as FacilityId[]).map((id) => [id, hitBox(id)]),
) as Record<FacilityId, HitBox>;

/** From the middle of the hit box of an escalator or a stair to its lower end; it rises (cos θ, 0, −sin θ). */
export function flightFoot(id: FacilityId): Vec3 | undefined {
  const { kind, length, rotationDeg } = FACILITY_LAYOUT[id];
  if (kind !== 'escalator' && kind !== 'stair') return undefined;
  const a = (rotationDeg * Math.PI) / 180;
  return [(-Math.cos(a) * length) / 2, -facilityRise(id) / 2, (Math.sin(a) * length) / 2];
}

/** Platform halves for platform picking: platform.length, z 0…±edge, thin slab at the floor. */
export const PLATFORM_HALVES: Record<Track, HitBox> = {
  1: { size: [PLATFORM_LENGTH, 0.05, PLATFORM_EDGE], centre: [0, 0.025, -PLATFORM_EDGE / 2] },
  2: { size: [PLATFORM_LENGTH, 0.05, PLATFORM_EDGE], centre: [0, 0.025, PLATFORM_EDGE / 2] },
};

/** Cutaway only: each platform half up to the top of its screen-door rail (dist/shell.glb: y 2.704, z ±5.003). */
export const PLATFORM_REACH: Record<Track, HitBox> = {
  1: { size: [PLATFORM_LENGTH, 2.75, 5.05], centre: [0, 1.375, -2.525] },
  2: { size: [PLATFORM_LENGTH, 2.75, 5.05], centre: [0, 1.375, 2.525] },
};

export type AmbientPropId =
  | 'tvm'
  | 'service-booth'
  | 'waste-bin'
  | 'planter'
  | 'extinguisher-cabinet'
  | 'platform-bench'
  | 'crowd-wheelchair';

const DEG = Math.PI / 180;
const at = (x: number, y: number, z: number, yawDeg: number): Pose => ({ position: [x, y, z], yaw: yawDeg * DEG });
/** placements.json `repeat`: `count` copies `dx` apart along X. */
const row = (x: number, y: number, z: number, yawDeg: number, count: number, dx: number): Pose[] =>
  Array.from({ length: count }, (_, i) => at(x + i * dx, y, z, yawDeg));

/**
 * placements.json: three gates and a wide one in the opening of the side fence (shell.yaml paid_area.side_exit), for leaving only, so one walks −Z through them.
 * No facility: no ID, no status, nothing to pick. Place chosen by the owner, by eye; assumption.
 */
export const SIDE_EXIT: { cabinets: readonly Pose[]; wide: Pose } = {
  cabinets: row(-5.7, CONCOURSE_Y, -6.425, 90, 3, GATE_PITCH),
  wide: at(-2.4, CONCOURSE_Y, -6.225, 90),
};
/** Their floor. The ends lie flush with the rail of the fence, so the passage behind it keeps its width. */
export const SIDE_EXIT_RECT = rect(-5.85, -1.65, -7.225, -5.225);

/** Along X from the lift of the platform to its door: −1 when its anchor turns the door +Z to −X (−90). */
const LIFT_DOOR_SIDE = Math.sin(FACILITY_LAYOUT['LFT-1'].rotationDeg * DEG);
/**
 * Wheelchair users (assumption, layout v2 phase 1): two beside LFT-1's door, one at each street-lift door (LFT-3 door +Z,
 * LFT-2 door +X) and one on the unpaid side of each wide gate, each facing the door or gate.
 */
export const WHEELCHAIRS: readonly Pose[] = [
  ...[0.9, -0.9].map((z) => at(FACILITY_LAYOUT['LFT-1'].position[0] + LIFT_DOOR_SIDE * 2.06, PLATFORM_Y, z, LIFT_DOOR_SIDE * -90)),
  at(30.4, CONCOURSE_Y, -31.4, 180),
  at(-36.2, CONCOURSE_Y, 21.6, -90),
  ...Object.values(WIDE_GATES).map(({ position: [x, y, z], yaw }) => at(x - Math.cos(yaw) * 2.2, y, z, Math.cos(yaw) * 90)),
];

/** shell.yaml entrance_style: pavement 0.45 m under the street datum, two treads of 0.35 m up to the threshold at x −168.8. */
const PAVEMENT_Y = STREET_Y - 0.45;

/**
 * People at Entrance A in the first view (assumption): coming, leaving and two talking, on the pavement, the steps and under the canopy. Nobody stands where one
 * steps on or off: 1.5 m before the escalator and the stair stay free (owner, platform batch A8).
 */
export const ENTRANCE_PEOPLE: readonly Pose[] = [
  at(-172.4, PAVEMENT_Y, -21.2, 85),
  at(-172.8, PAVEMENT_Y, -22.1, 95),
  at(-177.4, PAVEMENT_Y, -19.8, 100),
  at(-170.8, PAVEMENT_Y, -24.2, -80),
  at(-173.6, PAVEMENT_Y, -25.6, -120),
  at(-175.8, PAVEMENT_Y, -23.4, -90),
  at(-170.4, PAVEMENT_Y, -18.9, 0),
  at(-165.8, PAVEMENT_Y, -19.1, 90),
  at(-161.3, PAVEMENT_Y, -19.0, -90),
  at(-155.8, PAVEMENT_Y, -19.1, -90),
  at(-176.4, PAVEMENT_Y, -26.2, 53),
  at(-175.6, PAVEMENT_Y, -25.6, -127),
  at(-169.33, PAVEMENT_Y + 0.15, -21.5, 90),
  at(-168.98, PAVEMENT_Y + 0.3, -23.5, -90),
  at(-167.4, STREET_Y, -21.3, 90),
  at(-172.1, PAVEMENT_Y, -25.2, -85),
  at(-174.9, PAVEMENT_Y, -20.6, -90),
];

/**
 * The security check before a gate line: people walk through a detector while their bag goes through a machine beside it. `x`: the middle of the machine; `way`: 1 where
 * they walk +X. Everything keeps its Z and turns on its own place, +X to the gates. Place and form are an `assumption`, looked at in the viewer (docs/notes.md).
 */
function securityCheck(x: number, way: 1 | -1) {
  const put = (along: number, z: number, yawDeg = way === 1 ? 0 : 180): Pose => at(x + way * along, CONCOURSE_Y, z, yawDeg);
  const stand = (figure: CrowdId | 'guard', along: number, z: number, yawDeg: number) => ({ ...put(along, z, way * yawDeg), figure });
  return {
    machine: put(0, -3.72),
    detector: put(0.3, -4.86),
    /** Its front is +Z: to the guard, over the machine. */
    screen: put(0.35, -2.95, way * 160),
    /** First posts of the two lines before it, the one along the guide strip and the short one beside the belt. */
    lines: [put(-3.6, -5.2), put(-3.6, -4.1)],
    /** One waits between the posts, one comes through the detector, one waits for a bag at the end of the belt, and the guard looks at who comes. */
    people: [
      stand(way === 1 ? 'crowd-casual' : 'crowd-elder', -2.6, -4.68, 86),
      stand(way === 1 ? 'crowd-woman-casual' : 'crowd-hijab', 0.5, -4.86, 90),
      stand(way === 1 ? 'crowd-hijab' : 'crowd-woman-casual', 2.15, -3.5, -107),
      stand('guard', 1.25, -5.45, -52),
    ],
  };
}
export const SECURITY_CHECKS = [securityCheck(-42.9, 1), securityCheck(34.9, -1)];
/** Of what they are made, in metres, each thing round its own middle on the floor: +X is the way people walk. */
export const SECURITY = {
  /** Half of the cabinet, along the belt and across it, and its top. */
  cabinet: { long: 0.72, wide: 0.46, high: 1.36 },
  /** Both ends of the belt, how high it runs and half its width. */
  belt: { near: -1.55, far: 1.75, y: 0.72, wide: 0.3 },
  /** Half the way through it, half the thickness of its sides, half their depth, its height and that of its beam. */
  detector: { way: 0.36, edge: 0.045, deep: 0.24, high: 2.24, beam: 0.2 },
  /** The posts of a line: from one to the next, and how many the two lines have. */
  posts: { pitch: 1.1, high: 0.96, many: [4, 2] },
  /** Half the width of the screen on its post, and from … to over the floor. */
  screen: { wide: 0.25, low: 1.46, high: 1.79 },
} as const;

/** Four bins in one body, for sorted waste: at the wall before the ticket machines, and at the wall on the way from Entrance B. Places by eye; assumption. */
export const SORTED_BINS: readonly Pose[] = [at(-51.4, CONCOURSE_Y, -9.45, 0), at(43.19, CONCOURSE_Y, -12.6, -90)];
/** Width, depth and height of the body, and the height of the sign on it. */
export const SORTED_BIN = [1.8, 0.46, 1.02, 0.24] as const;

/**
 * Static ambient props, copied from ../assets/tools/preview/placements.json (layout v2, repeats expanded). Every
 * position is `assumption` (platform decision 84; not from a site survey). Yaw turns the +Z front.
 * crowd-wheelchair: WHEELCHAIRS below (not in placements.json).
 */
export const AMBIENT_PROPS: Record<AmbientPropId, readonly Pose[]> = {
  tvm: [...row(-41, 8, -9.2, 0, 2, 1.2), ...row(-45, 8, -9.2, 0, 2, 1.2), ...row(45.5, 8, 9.2, 180, 2, 1.2)],
  'service-booth': [at(50.6, 8, 8.85, 180)],
  // Entrance B forecourt. In the hall stand the SORTED_BINS.
  'waste-bin': [at(42.4, 8, -25.53, 0)],
  planter: [
    ...row(-20, 8, 9.15, 180, 2, 40),
    ...row(-15, 8, -6.45, 0, 2, 30),
    // Entrance B forecourt.
    ...row(37.4, 8, -25.28, 0, 2, 2.4),
    ...row(27.2, 8, -18.4, 180, 2, 2.4),
  ],
  'extinguisher-cabinet': [
    at(-35.9, 8.9, 9.515, 180),
    at(-62, 8.9, -9.515, 0),
    at(25, 8.9, 9.515, 180),
    at(48.4, 8.9, 9.515, 180),
  ],
  // On the centreline, along the platform: without a backrest a bench serves both sides. Four in the south, and in the north one where
  // a photo of 30 March 2019 shows it: in the third bay from the foot of STR-P3, 3.2 m past its columns
  // (../assets/params/props.yaml platform-bench has the page).
  'platform-bench': [...row(-56.5, 0, 0, 0, 4, 5), at(51.1, 0, 0, 0)],
  'crowd-wheelchair': WHEELCHAIRS,
};

/** How high each is. */
export const AMBIENT_HEIGHT: Record<AmbientPropId, number> = {
  tvm: 1.9,
  'service-booth': 2.5,
  'waste-bin': 0.95,
  planter: 1.4,
  'extinguisher-cabinet': 0.9,
  'platform-bench': 0.5,
  'crowd-wheelchair': 1.35,
};

/** Floor footprint [x, z] before yaw: ../assets/config/budget.yaml sizes; the wheelchair as measured on its glb. */
export const AMBIENT_FOOTPRINT: Record<AmbientPropId, [number, number]> = {
  tvm: [1.0, 0.9],
  'service-booth': [1.95, 1.6],
  'waste-bin': [0.6, 0.5],
  planter: [1.0, 1.0],
  'extinguisher-cabinet': [0.6, 0.35],
  'platform-bench': [1.57, 0.47],
  'crowd-wheelchair': [0.73, 1.15],
};

/** Footprint rect of a prop of `size` [x, z] centred at (x, z), turned by a multiple of 90°. */
export function footprint(x: number, z: number, size: [number, number], yaw = 0): Rect {
  const turned = Math.abs(Math.round(Math.sin(yaw))) === 1;
  const [hx, hz] = turned ? [size[1] / 2, size[0] / 2] : [size[0] / 2, size[1] / 2];
  return rect(x - hx, x + hx, z - hz, z + hz);
}

export function grow(r: Rect, m: number): Rect {
  return rect(r.x[0] - m, r.x[1] + m, r.z[0] - m, r.z[1] + m);
}

export function overlaps(a: Rect, b: Rect): boolean {
  return a.x[0] < b.x[1] && b.x[0] < a.x[1] && a.z[0] < b.z[1] && b.z[0] < a.z[1];
}

export function containsRect(outer: Rect, inner: Rect): boolean {
  return inner.x[0] >= outer.x[0] && inner.x[1] <= outer.x[1] && inner.z[0] >= outer.z[0] && inner.z[1] <= outer.z[1];
}

/** What an eye in the hall does not go through. */
export const DETECTORS: readonly Rect[] = SECURITY_CHECKS.map(({ detector: { position: [x, , z] } }) => footprint(x, z, [0.66, 0.9]));
/** The floor of each security check with its posts and the people at it: nobody else stands there. */
export const SECURITY_RECTS: readonly Rect[] = SECURITY_CHECKS.map(({ machine: { position: [x], yaw } }) => footprint(x - Math.cos(yaw) * 0.6, -4.3, [6.5, 3.2]));

/** Each of the SORTED_BINS, 1.8 x 0.46 m, with the metre of floor before it that people leave free. */
export const SORTED_BIN_RECTS: readonly Rect[] = SORTED_BINS.map(({ position: [x, , z], yaw }) => footprint(x + Math.sin(yaw) / 2, z + Math.cos(yaw) / 2, [SORTED_BIN[0], SORTED_BIN[1] + 1], yaw));

export function facilityRect(id: FacilityId): Rect {
  const { size, centre } = FACILITY_BOXES[id];
  return footprint(centre[0], centre[2], [size[0], size[2]]);
}

const GATE_X = [FACILITY_LAYOUT['GATE-1'].position[0], FACILITY_LAYOUT['GATE-2'].position[0]] as const;
/** shell.yaml columns.pairs_between_gates and pairs_beyond_gates; `assumption`, pending the owner's count. */
const PAIRS_BETWEEN_GATES = 5;
const PAIRS_BEYOND_GATES = 1;
const COLUMN_PITCH = (GATE_X[1] - GATE_X[0]) / (PAIRS_BETWEEN_GATES + 1);
const COLUMN_X = Array.from({ length: 41 }, (_, i) => GATE_X[0] + (i - 20) * COLUMN_PITCH);
const inPairs = (xs: number[]): Rect[] => xs.flatMap((x) => [-2.5, 2.5].map((z) => footprint(x, z, [1.15, 1.15])));
/** From the first to the last pair of the hall, half a pitch more. */
const HALL_REACH = (PAIRS_BEYOND_GATES + 0.5) * COLUMN_PITCH;
/** shell.yaml columns: none in a gate line, where its ticket office stands; on the platform up to 2 m before its end walls. */
export const HALL_COLUMNS = inPairs(COLUMN_X.filter((x) => GATE_X.every((gate) => Math.abs(x - gate) > 1) && x > GATE_X[0] - HALL_REACH && x < GATE_X[1] + HALL_REACH));
export const PLATFORM_COLUMNS = inPairs(COLUMN_X.filter((x) => Math.abs(x) < PLATFORM_LENGTH / 2 - 2));

/** shell.py platform_walls: a wall across each end of the platform, and its sides from end to end: screen doors and, beyond the last ones, solid pieces. */
export const PLATFORM_ENDS: readonly Rect[] = [-1, 1].map((side) => footprint(side * (PLATFORM_LENGTH / 2 - 0.15), 0, [0.3, 2 * PLATFORM_EDGE]));
export const PLATFORM_SIDES: readonly Rect[] = Object.values(PSD_Z).map((z) => footprint(0, z, [PLATFORM_LENGTH, 0.3]));

/** shell.py stair_walls: as thick as the gap between the stairs and the columns. */
export const STAIR_WALL_M = 0.125;
/**
 * The stairs and escalators of the platform by group, each inside a wall from the floor to the ceiling, along both sides and across the
 * end under the head: only the front is open. So far the sides go on past the foot: past the line where the column beside it touches them, or to the end of the handrails.
 */
export const STAIR_GROUPS: readonly Rect[] = ([[['ESC-P1', 'STR-P1'], 0], [['ESC-P2', 'STR-P2'], 0.0958], [['STR-P3'], 0.3]] as const).map(([ids, past]) => {
  const units = ids.map(facilityRect);
  const [south, north] = FACILITY_LAYOUT[ids[0]].rotationDeg === 180 ? [STAIR_WALL_M, past] : [past, STAIR_WALL_M];
  const across = Math.max(...units.flatMap(({ z }) => z.map(Math.abs))) + STAIR_WALL_M;
  return rect(Math.min(...units.map(({ x }) => x[0])) - south, Math.max(...units.map(({ x }) => x[1])) + north, -across, across);
});
/** The floor before their open fronts that people leave free. */
export const STAIR_FRONTS: readonly Rect[] = STAIR_GROUPS.map(({ x: [south, north], z }, i) => ({ x: i < 2 ? [south - 4.5, south] : [north, north + 4.5], z }));
/** What stands on the platform from its floor up, besides the columns: the walled stairs and the lift. */
export const PLATFORM_FACILITIES: readonly Rect[] = [...STAIR_GROUPS, facilityRect('LFT-1')];
const CONCOURSE_FACILITY_IDS = (Object.keys(FACILITY_LAYOUT) as FacilityId[]).filter(
  (id) => FACILITY_LAYOUT[id].position[1] === CONCOURSE_Y,
);

function ambientRects(level: (y: number) => boolean): Rect[] {
  const ids = (Object.keys(AMBIENT_PROPS) as AmbientPropId[]).filter((id) => id !== 'crowd-wheelchair');
  return ids.flatMap((id) =>
    AMBIENT_PROPS[id].filter((p) => level(p.position[1])).map((p) => footprint(p.position[0], p.position[2], AMBIENT_FOOTPRINT[id], p.yaw)),
  );
}

/** WHEELCHAIRS footprints; crowd slots keep clear of them as of the obstacles. */
export const WHEELCHAIR_RECTS: readonly Rect[] = WHEELCHAIRS.map((p) =>
  footprint(p.position[0], p.position[2], AMBIENT_FOOTPRINT['crowd-wheelchair'], p.yaw),
);

const EXIT_CLEAR = 2.5;

/** Stairs and escalators (ESC/STR, either level): 2.5 m of floor beyond both long ends, where people step off. */
const EXIT_CLEAR_RECTS: Rect[] = (Object.keys(FACILITY_LAYOUT) as FacilityId[])
  .filter((id) => /^(ESC|STR)-[CP]/.test(id))
  .map((id) => {
    const r = facilityRect(id);
    return r.x[1] - r.x[0] >= r.z[1] - r.z[0]
      ? rect(r.x[0] - EXIT_CLEAR, r.x[1] + EXIT_CLEAR, r.z[0], r.z[1])
      : rect(r.x[0], r.x[1], r.z[0] - EXIT_CLEAR, r.z[1] + EXIT_CLEAR);
  });

/** Where no platform figure may stand (assumption, layout v2 phase 1). */
export const PLATFORM_OBSTACLES: readonly Rect[] = [
  // The walled stairs and the lift plus 0.4 m approach.
  ...PLATFORM_FACILITIES.map((r) => grow(r, 0.4)),
  ...PLATFORM_COLUMNS,
  ...PLATFORM_ENDS,
  ...PLATFORM_SIDES,
  // placements.json platform-bench (y 0); WHEELCHAIRS are kept apart (WHEELCHAIR_RECTS).
  ...ambientRects((y) => y === PLATFORM_Y),
];

/** shell.yaml entrances[].wells: openings of the street plinth over the street escalators and stairs; assumption. */
export const WELLS: readonly Rect[] = [
  rect(-164.3, -142.7, -24.46, -20.26),
  rect(27, 28.6, -46.5, -25.5),
  rect(32.9, 35.3, -46.5, -24.9),
  rect(-152.8, -131.2, -0.65, 1.75),
  rect(-84.9, -63.9, 20.66, 22.26),
  rect(-25.7, -4.1, 20.2, 24.24),
  rect(43.5, 65.1, 19.15, 21.55),
];
/**
 * shell.py voids: the openings in the concourse floor. A stair and the escalator beside it share one: it ends at their
 * heads and begins where the platform's ceiling would leave too little headroom on the stair, 1.8 m behind its foot.
 */
const openingOver = (stair: 'STR-P1' | 'STR-P2' | 'STR-P3'): Rect => {
  const [x0, x1] = facilityRect(stair).x;
  return FACILITY_LAYOUT[stair].rotationDeg === 180 ? rect(x0, x1 - 1.8, -1.8, 1.8) : rect(x0 + 1.8, x1, -1.8, 1.8);
};
export const VOIDS: readonly Rect[] = [openingOver('STR-P1'), openingOver('STR-P2'), openingOver('STR-P3'), facilityRect('LFT-1')];

/** shell.yaml platform.ceiling: how far from the middle of the platform its blades end, and how deep they hang under it. Over the openings there are none (shell.py). */
const [BLADES_REACH, BLADES_DEPTH] = [3.3, 0.1];
/**
 * The plate in the ceiling round the head of each column of the platform, 1.56 m square, and the height of its underside: 1 cm, a thin joint, under what
 * is round it, the blades or the bare ceiling. Read off two public photos (docs/notes.md "Column heads"). On the outside it covers the ends of the
 * blades, or 2 cm of them would show; beside the stairs it ends at the wall round them.
 */
export const COLUMN_HEADS: readonly (Rect & { y: number })[] = PLATFORM_COLUMNS.map((column) => {
  const { x, z: [z0, z1] } = grow(column, 0.205);
  const [west, east] = STAIR_GROUPS.find((group) => overlaps(group, { x, z: [z0, z1] }))?.z ?? [0, 0];
  const bare = VOIDS.some((opening) => opening.x[0] < x[1] && opening.x[1] > x[0]);
  const outer = BLADES_REACH + 0.005;
  return { x, z: z0 < 0 ? [-outer, Math.min(z1, west)] : [Math.max(z0, east), outer], y: PLATFORM_HEIGHT - (bare ? 0 : BLADES_DEPTH) - 0.01 };
});

/** shell.yaml railings.setback 0.1 + rail_width 0.05: railing outer face beyond a floor opening. */
export const RAILING_OUT = 0.15;
/** shell.yaml railings.height. */
export const RAILING_HEIGHT = 1.1;
/** dist/shell.glb positions are quantized to about 6 mm. */
const QUANTIZED = 0.02;

/**
 * Whether a point of SHELL-steel or SHELL-glass belongs to the railing round a void (on the concourse floor) or a
 * well (on the street): beside the opening, where a stair's own handrails and balustrades are inside it.
 */
export function onOpeningRailing(x: number, y: number, z: number): boolean {
  const over = (floor: number) => y > floor - QUANTIZED && y < floor + RAILING_HEIGHT + QUANTIZED;
  const openings = over(STREET_Y) ? WELLS : over(CONCOURSE_Y) ? VOIDS : [];
  return openings.some((r) => inRect(r, x, z, -RAILING_OUT - QUANTIZED)) && !openings.some((r) => inRect(r, x, z));
}

export const PAID_FENCE_Z = -7.2;
const FENCE_HALF = 0.3;

/** shell.yaml ticket_offices (4.0 × 2.4 m + 0.35 m counter), retail_units and amenities on the walls of the hall, and the ticket offices in the gate lines (gate_line). */
export const HALL_ROOMS: readonly Rect[] = [
  rect(-49.7, -46.95, -2.2, 1.8),
  rect(49.25, 52, -7, -3),
  rect(-49.7, -47.2, 2.2, 8.2),
  rect(49.5, 52, -1.5, 4.5),
  rect(-12, -6, 6, 9.7),
  rect(-6, 12, 6, 9.7),
  rect(-37.8, -33.8, -2.7, 2.7),
  rect(26.2, 30.2, -2.7, 2.7),
];
/** The two shops among them: one walks into them by an open door in the middle of the glass front (shell.yaml retail_units, room). */
export const SHOPS: readonly Rect[] = HALL_ROOMS.slice(2, 4);
export const SHOP = { door: 0.9, wall: 0.15 } as const;

/** The counters of the ticket offices in the gate lines, on their unpaid side. */
export const OFFICE_COUNTERS: readonly Rect[] = [rect(-38.15, -37.8, -2.4, 2.4), rect(30.2, 30.55, -2.4, 2.4)];

/** shell.yaml kiosks (vending 1.0 × 0.8, atm 0.8 × 0.8, topup 0.6 × 0.5) and info_points (1.6 × 0.6), 0.05 m off the wall, and how high each is. */
export const KIOSKS: readonly (Rect & { high: number })[] = [
  ...[rect(-126.5, -125.5, -9.65, -8.85), rect(-125.3, -124.3, -9.65, -8.85), rect(44.5, 45.5, -9.65, -8.85)].map((r) => ({ ...r, high: 1.9 })),
  ...[rect(-116.4, -115.6, -9.65, -8.85), rect(-115.4, -114.6, -9.65, -8.85), rect(45.8, 46.6, -9.65, -8.85)].map((r) => ({ ...r, high: 1.7 })),
  { ...rect(-108.3, -107.7, -9.65, -9.15), high: 1.5 },
  ...[rect(-31.3, -29.7, 9.05, 9.65), rect(30.7, 32.3, 9.05, 9.65)].map((r) => ({ ...r, high: 1.1 })),
];

/** Where no concourse figure may stand (assumption, layout v2 phase 1; `shell.yaml` = ../assets/params/shell.yaml). */
export const CONCOURSE_OBSTACLES: readonly Rect[] = [
  // The voids and the glass railings round them.
  ...VOIDS.map((r) => grow(r, RAILING_OUT)),
  ...EXIT_CLEAR_RECTS,
  // shell.yaml facilities: GATE-1/2 footprints (z −7.2..9.3 × 3 m), ESC-C / STR-C / LFT-2..3 plus 0.4 m approach.
  ...CONCOURSE_FACILITY_IDS.map((id) => (FACILITY_LAYOUT[id].kind === 'gate' ? facilityRect(id) : grow(facilityRect(id), 0.4))),
  // The wells (street escalators and stairs) plus 0.4 m, and the gates before Entrance C's stair, which has no ID.
  ...WELLS.map((r) => grow(r, 0.4)),
  grow(BUS_GATES, 0.6),
  ...SECURITY_RECTS,
  ...SORTED_BIN_RECTS,
  ...HALL_ROOMS,
  ...HALL_COLUMNS,
  ...KIOSKS,
  // placements.json concourse props (y 8, extinguisher cabinets at 8.9).
  ...ambientRects((y) => y >= CONCOURSE_Y),
  // The gates of the side exit and 1.5 m round them: who walks out needs the floor behind the lanes.
  grow(SIDE_EXIT_RECT, 1.5),
  // shell.yaml paid_area: side fence between the gate lines, and a piece from each of them to the +Z wall.
  rect(GATE_X[0], GATE_X[1], PAID_FENCE_Z - FENCE_HALF, PAID_FENCE_Z + FENCE_HALF),
  ...GATE_X.map((x) => rect(x - FENCE_HALF, x + FENCE_HALF, 9.3, 9.7)),
];
