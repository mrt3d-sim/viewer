import { Vector3 } from 'three';
import type { StationFacilityId as FacilityId } from '../assets/facilityIds';

/** Contract Track is a number; the station has tracks 1 and 2. */
export type Track = 1 | 2;

// All values in metres, glTF frame of ../assets (origin = platform centre on the B2 platform floor,
// +X north, +Y up, +Z east). `shell.yaml` = ../assets/params/shell.yaml.

export type Vec3 = [number, number, number];

/** shell.yaml levels.platform_ffl. */
export const PLATFORM_Y = 0;
/** shell.yaml levels.concourse_ffl. */
export const CONCOURSE_Y = 8.0;
/** shell.yaml levels.street_datum; ESC-C/STR-C top. */
export const STREET_Y = 18.0;
/** shell.yaml levels.platform_height (B2 clear height). */
export const PLATFORM_HEIGHT = 5.0;
/** shell.yaml box.length / box.width / box.centre_x (box x −256.8…143.2; the platform stays centred on 0). */
export const BOX_LENGTH = 400;
export const BOX_WIDTH = 20;
export const BOX_CENTRE_X = -56.8;

/** Axis-aligned floor rectangle, x0..x1 / z0..z1 as in shell.yaml. */
export interface Rect {
  x: [number, number];
  z: [number, number];
}

const rect = (x0: number, x1: number, z0: number, z1: number): Rect => ({ x: [x0, x1], z: [z0, z1] });

/** shell.yaml concourse.public (S-corridor, S-stub, hall): the public concourse inside the box; assumption. */
export const CONCOURSE_PUBLIC: readonly Rect[] = [
  rect(-207.52, -69.0, 2.5, 9.7),
  rect(-207.52, -192.32, 1.25, 2.5),
  rect(-69.0, 68.96, -9.7, 9.7),
];

export type EntranceLetter = 'A' | 'B' | 'C' | 'D' | 'E' | 'F';

/** shell.yaml entrances[].passage: concourse-level passages out of the box to each entrance; assumption. */
export const PASSAGES: Record<EntranceLetter, readonly Rect[]> = {
  A: [rect(-207.52, -197.32, 9.7, 24.86), rect(-236, -207.52, 19.86, 24.86)],
  B: [
    rect(51.2, 63.64, 9.7, 17.85),
    rect(29.44, 68.96, 17.85, 25.83),
    rect(29.44, 37.84, 25.83, 44.5),
    rect(59.08, 67.36, 25.83, 44.5),
    rect(44.52, 52.8, 25.83, 28.47),
  ],
  C: [rect(-186.8, -173.52, -9.7, 2.5), rect(-186.8, -173.52, -36, -9.7)],
  D: [rect(-111.6, -64.56, -23.06, -19.86), rect(-64.56, -50.76, -24.24, -9.7)],
  E: [rect(-50.76, -24.0, -24.6, -19.86)],
  F: [rect(55.04, 63.52, -18.68, -9.7), rect(55.04, 87.6, -22.01, -18.68)],
};

export function inRect(r: Rect, x: number, z: number, margin = 0): boolean {
  return x > r.x[0] + margin && x < r.x[1] - margin && z > r.z[0] + margin && z < r.z[1] - margin;
}
/** shell.yaml platform.length / platform.edge_offset. */
export const PLATFORM_LENGTH = 140;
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

/** Gate cabinets per array (assumption, placements.json: 0.3 m cabinet + 0.6 m lane). */
export const GATE_CABINETS = 9;
export const GATE_PITCH = 0.9;

export type GateId = 'GATE-1' | 'GATE-2';

/** A prop root on the floor and its turn about +Y. */
export interface Pose {
  position: Vec3;
  yaw: number;
}

/**
 * placements.json ticket-gate rows: GATE-1 (yaw 0, passenger walks +X) from z −3.56, GATE-2 (yaw 180, walks −X)
 * from z −3.6, 0.9 m pitch; not centred on the anchor z. Assumption (layout v2 phase 1).
 */
const GATE_FIRST: Record<GateId, { z: number; yaw: number }> = {
  'GATE-1': { z: -3.56, yaw: 0 },
  'GATE-2': { z: -3.6, yaw: Math.PI },
};

export function gateCabinets(gate: GateId): { position: Vector3; yaw: number }[] {
  const [x] = FACILITY_LAYOUT[gate].position;
  const { z, yaw } = GATE_FIRST[gate];
  return Array.from({ length: GATE_CABINETS }, (_, i) => ({
    position: new Vector3(x, CONCOURSE_Y, z + i * GATE_PITCH),
    yaw,
  }));
}

/** placements.json ticket-gate-wide: one per array at the −Z end (z −5.1); assumption (layout v2 phase 1). */
export const WIDE_GATES: Record<GateId, Pose> = {
  'GATE-1': { position: [-44.3, CONCOURSE_Y, -5.1], yaw: 0 },
  'GATE-2': { position: [45.6, CONCOURSE_Y, -5.1], yaw: Math.PI },
};

/** The escalator prop fits only the 8 m platform rise (assets README "Prop placement convention"). */
export const ESCALATOR_PROP_IDS = ['ESC-P1', 'ESC-P2', 'ESC-P3', 'ESC-P4'] as const satisfies readonly FacilityId[];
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
  'ESC-C1': fac('escalator', 'concourse', -221.0, 21.06, 21, 1.6, 180),
  'ESC-C2': fac('escalator', 'concourse', 63.22, 30.0, 21, 1.6, -90),
  'ESC-C3': fac('escalator', 'concourse', -97.0, -21.46, 21, 1.6, 180),
  'ESC-C4': fac('escalator', 'concourse', -39.3, -21.0, 21, 1.6, 0),
  'ESC-P1': fac('escalator', 'platform', -31.16, -2.4, 17.5, 1.6),
  'ESC-P2': fac('escalator', 'platform', -3.38, -2.4, 17.5, 1.6),
  'ESC-P3': fac('escalator', 'platform', -31.16, -0.4, 17.5, 1.6),
  'ESC-P4': fac('escalator', 'platform', -3.38, -0.4, 17.5, 1.6),
  'STR-C1': fac('stair', 'concourse', -220.5, 23.46, 20, 2.4, 180),
  'STR-C2': fac('stair', 'concourse', 33.64, 29.5, 20, 2.4, -90),
  'STR-P1': fac('stair', 'platform', -31.16, 2.0, 16, 2.4),
  'STR-P2': fac('stair', 'platform', -3.38, 2.0, 16, 2.4),
  'STR-P3': fac('stair', 'platform', 33.22, 0, 16, 2.0),
  'STR-P4': fac('stair', 'platform', 33.22, -2.4, 16, 2.0),
  'STR-P5': fac('stair', 'platform', 33.22, 2.4, 16, 2.0),
  'LFT-1': fac('lift', 'platform', 19.36, 0, 2, 2, -90),
  'GATE-1': fac('gate', 'concourse', -44.3, -1.05, 10.2, 3, 90),
  'GATE-2': fac('gate', 'concourse', 45.6, -1.05, 10.2, 3, 90),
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
  'ENT-A': { position: [-233, STREET_Y, 22.36], rotationDeg: 180 },
  'ENT-B': { position: [63.22, STREET_Y, 42.0], rotationDeg: -90 },
  'ENT-C': { position: [-180.16, STREET_Y, -33.5], rotationDeg: 90 },
  'ENT-D': { position: [-109, STREET_Y, -21.46], rotationDeg: 180 },
  'ENT-E': { position: [-27, STREET_Y, -22.2], rotationDeg: 0 },
  'ENT-F': { position: [85, STREET_Y, -20.35], rotationDeg: 0 },
};

/** shell.yaml street_lifts (LIFT-STREET-* on the concourse floor, lift-street prop); assumption (layout v2 trace). */
export const STREET_LIFTS: Record<'LIFT-STREET-B' | 'LIFT-STREET-DE', StreetAnchor> = {
  'LIFT-STREET-B': { position: [48.66, CONCOURSE_Y, 27.15], rotationDeg: -90 },
  'LIFT-STREET-DE': { position: [-59.24, CONCOURSE_Y, -22.16], rotationDeg: 0 },
};

/** Lift shaft height: platform to concourse floor. */
export const LIFT_HEIGHT = CONCOURSE_Y - PLATFORM_Y;
/** Gate cabinet hit height (assumption: cabinet 1.0 m plus top overhang). */
export const GATE_HIT_HEIGHT = 1.2;

export interface HitBox {
  size: Vec3;
  centre: Vec3;
}

/** Rise of an escalator or stair from its floor: platform to concourse, concourse to street. */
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
        return LIFT_HEIGHT;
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

/** Platform halves for platform picking: x −70…70 (platform.length), z 0…±edge, thin slab at the floor. */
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
/** A platform-bench row on both partition faces: +Z face yaw 0, −Z face yaw 180. */
const benches = (x: number, count: number): Pose[] => [...row(x, 0, 0.56, 0, count, 3), ...row(x, 0, -0.56, 180, count, 3)];

/**
 * Static ambient props, copied from ../assets/tools/preview/placements.json (layout v2, repeats expanded). Every
 * position is `assumption` (platform decision 84; not from a site survey). Yaw turns the +Z front.
 * crowd-wheelchair: slots arrive with the crowd work (Group 2).
 */
export const AMBIENT_PROPS: Record<AmbientPropId, readonly Pose[]> = {
  tvm: [...row(-49, 8, -9.2, 0, 2, 1.2), ...row(-60, 8, 9.2, 180, 2, 1.2), ...row(64.5, 8, -9.2, 0, 2, 1.2)],
  'service-booth': [at(-67, 8, -8.85, 0)],
  'waste-bin': [
    at(-47.5, 8, 5.2, -90),
    at(48.5, 8, 5.2, 90),
    at(-61, 0, 0.5, 0),
    at(-61, 0, -0.5, 180),
    at(61, 0, 0.5, 0),
    at(61, 0, -0.5, 180),
  ],
  planter: [...row(-30, 8, -9.15, 0, 2, 50), ...row(-15, 8, 6, 180, 2, 30)],
  'extinguisher-cabinet': [
    at(-46, 8.9, -9.515, 0),
    at(-62, 8.9, 9.515, 180),
    at(25, 8.9, -9.515, 0),
    at(67, 8.9, -9.515, 0),
  ],
  'platform-bench': [...benches(-58.955, 6), ...benches(-17.27, 1), ...benches(10.365, 2), ...benches(46.11, 5)],
  'crowd-wheelchair': [],
};
