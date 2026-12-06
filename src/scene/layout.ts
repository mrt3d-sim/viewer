import { Vector3 } from 'three';
import type { StationFacilityId as FacilityId } from '../assets/facilityIds';

/** Contract Track is a number; the station has tracks 1 and 2. */
export type Track = 1 | 2;

// All values in metres, glTF frame of ../assets (origin = box centre on the B2 platform floor,
// +X north, +Y up, +Z east). `shell.yaml` = ../assets/params/shell.yaml.

export type Vec3 = [number, number, number];

/** shell.yaml levels.platform_ffl. */
export const PLATFORM_Y = 0;
/** shell.yaml levels.concourse_ffl. */
export const CONCOURSE_Y = 6.0;
/** concourse_ffl 6.0 + concourse_height 4.5 + slab 1.0 (shell.yaml levels); ESC-C/STR-C top. */
export const STREET_Y = 11.5;
/** shell.yaml levels.platform_height (B2 clear height). */
export const PLATFORM_HEIGHT = 5.0;
/** shell.yaml box.length / box.width. */
export const BOX_LENGTH = 300;
export const BOX_WIDTH = 33.8;
/** shell.yaml concourse.length. */
export const CONCOURSE_LENGTH = 200;
/** shell.yaml platform.length / platform.edge_offset. */
export const PLATFORM_LENGTH = 140;
export const PLATFORM_EDGE = 5;

/** ±shell.yaml track.centre_offset; track 1 = PSD-1 side (west, −Z), constraints "Track sides". */
export const TRACK_Z: Record<Track, number> = { 1: -6.6, 2: 6.6 };
/** −shell.yaml track.bed_depth: rail top, car base (assets README "Vertical datum"). */
export const RAIL_Y = -1.15;
/** Trackbed span beside the platform: SHELL-trackbed-n node centre |z| 8.3 in dist/shell.glb, edge 5 to 11.6. */
export const TRACKBED_Z: Record<Track, [number, number]> = { 1: [-11.6, -5], 2: [5, 11.6] };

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

/** Cabinet roots (yaw 0, passenger walks +X) centred on the GATE-n anchor z (shell.yaml facilities). */
export function gateCabinets(gate: 'GATE-1' | 'GATE-2'): Vector3[] {
  const [x, , z] = FACILITY_LAYOUT[gate].position;
  const first = z - ((GATE_CABINETS - 1) * GATE_PITCH) / 2;
  return Array.from({ length: GATE_CABINETS }, (_, i) => new Vector3(x, CONCOURSE_Y, first + i * GATE_PITCH));
}

/** The escalator prop fits only the 6.0 m platform rise (assets README "Prop placement convention"). */
export const ESCALATOR_PROP_IDS = ['ESC-P1', 'ESC-P2', 'ESC-P3', 'ESC-P4'] as const satisfies readonly FacilityId[];
/** Concourse-to-street escalators (5.5 m rise): the escalator-concourse prop. */
export const ESCALATOR_CONCOURSE_IDS = ['ESC-C1', 'ESC-C2', 'ESC-C3', 'ESC-C4'] as const satisfies readonly FacilityId[];

type FacilityKind = 'escalator' | 'stair' | 'lift' | 'gate' | 'psd';

interface FacilityLayout {
  kind: FacilityKind;
  /** Anchor position; y = level floor. */
  position: Vec3;
  /** Along X before rotation. */
  length: number;
  /** Along Z before rotation. */
  width: number;
  rotationDeg: number;
}

function fac(kind: FacilityKind, level: 'platform' | 'concourse', x: number, z: number, length: number, width: number, rotationDeg = 0): FacilityLayout {
  return { kind, position: [x, level === 'platform' ? PLATFORM_Y : CONCOURSE_Y, z], length, width, rotationDeg };
}

/** shell.yaml `facilities` (positions `assumption` there); PSD-n from the shell anchors (x 0, z ±edge_offset). */
export const FACILITY_LAYOUT: Record<FacilityId, FacilityLayout> = {
  'ESC-C1': fac('escalator', 'concourse', -60, -2.5, 12, 1.6),
  'ESC-C2': fac('escalator', 'concourse', -60, 2.5, 12, 1.6),
  'ESC-C3': fac('escalator', 'concourse', 60, -2.5, 12, 1.6),
  'ESC-C4': fac('escalator', 'concourse', 60, 2.5, 12, 1.6),
  'ESC-P1': fac('escalator', 'platform', -30, -1.6, 12, 1.6),
  'ESC-P2': fac('escalator', 'platform', -30, 1.6, 12, 1.6),
  'ESC-P3': fac('escalator', 'platform', 30, -1.6, 12, 1.6),
  'ESC-P4': fac('escalator', 'platform', 30, 1.6, 12, 1.6),
  'STR-C1': fac('stair', 'concourse', -45, -2.5, 8, 2.4),
  'STR-C2': fac('stair', 'concourse', 45, 2.5, 8, 2.4),
  'STR-P1': fac('stair', 'platform', -55, 0, 8, 2.4),
  'STR-P2': fac('stair', 'platform', -45, 0, 8, 2.4),
  'STR-P3': fac('stair', 'platform', 0, 0, 8, 2.4),
  'STR-P4': fac('stair', 'platform', 45, 0, 8, 2.4),
  'STR-P5': fac('stair', 'platform', 55, 0, 8, 2.4),
  'LFT-1': fac('lift', 'platform', 15, 0, 2, 2, -90),
  'GATE-1': fac('gate', 'concourse', -30, -8, 8, 3, 90),
  'GATE-2': fac('gate', 'concourse', -30, 8, 8, 3, 90),
  'PSD-1': fac('psd', 'platform', 0, -PLATFORM_EDGE, 120, 0.3),
  'PSD-2': fac('psd', 'platform', 0, PLATFORM_EDGE, 120, 0.3),
};

/** Lift shaft height: platform to concourse floor. */
export const LIFT_HEIGHT = CONCOURSE_Y - PLATFORM_Y;
/** Gate cabinet hit height (assumption: cabinet 1.0 m plus top overhang). */
export const GATE_HIT_HEIGHT = 1.2;

export interface HitBox {
  size: Vec3;
  centre: Vec3;
}

function hitBox(id: FacilityId): HitBox {
  const f = FACILITY_LAYOUT[id];
  const [x, y, z] = f.position;
  switch (f.kind) {
    case 'escalator':
    case 'stair': {
      const rise = y === PLATFORM_Y ? CONCOURSE_Y - PLATFORM_Y : STREET_Y - CONCOURSE_Y;
      return { size: [f.length, rise, f.width], centre: [x, y + rise / 2, z] };
    }
    case 'lift':
      return { size: [f.length, LIFT_HEIGHT, f.width], centre: [x, y + LIFT_HEIGHT / 2, z] };
    case 'gate':
      // rotation_deg 90: the 8 m length runs along Z, the 3 m passage along X.
      return { size: [f.width, GATE_HIT_HEIGHT, f.length], centre: [x, y + GATE_HIT_HEIGHT / 2, z] };
    case 'psd': {
      const track: Track = z < 0 ? 1 : 2;
      return { size: [f.length, PSD_HEIGHT, f.width], centre: [x, y + PSD_HEIGHT / 2, PSD_Z[track]] };
    }
  }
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

/** placements.json bench (x 8, z −2.5, yaw 180 facing the west track), mirrored for track 2; assumption. */
export const BENCHES: readonly { position: Vec3; yaw: number }[] = [
  { position: [8, 0, -2.5], yaw: Math.PI },
  { position: [8, 0, 2.5], yaw: 0 },
];

export type AmbientPropId = 'tvm' | 'service-booth' | 'waste-bin' | 'planter' | 'extinguisher-cabinet';

const DEG = Math.PI / 180;
const at = (x: number, y: number, z: number, yawDeg: number) => ({ position: [x, y, z] as Vec3, yaw: yawDeg * DEG });

/**
 * Static ambient props, copied from ../assets/tools/preview/placements.json (repeats expanded). Every position
 * is `assumption` (platform decision 84, owner 2026-12-06; not from a site survey). Yaw turns the +Z front.
 */
export const AMBIENT_PROPS: Record<AmbientPropId, readonly { position: Vec3; yaw: number }[]> = {
  tvm: [at(-36, 6, -16.1, 0), at(-34.8, 6, -16.1, 0), at(-36, 6, 16.1, 180), at(-34.8, 6, 16.1, 180)],
  'service-booth': [at(-40, 6, -15.66, 0)],
  'waste-bin': [
    at(-32.5, 6, -13, -90),
    at(-32.5, 6, 13, -90),
    at(9.8, 0, -2.5, 180),
    at(-9.8, 0, -2.5, 180),
    at(9.8, 0, 2.5, 0),
    at(-9.8, 0, 2.5, 0),
  ],
  planter: [at(-16, 6, -16.06, 0), at(8, 6, -16.06, 0), at(-16, 6, 16.06, 180), at(8, 6, 16.06, 180)],
  'extinguisher-cabinet': [
    at(-44, 6.9, -16.41, 0),
    at(-44, 6.9, 16.41, 180),
    at(20, 6.9, -16.41, 0),
    at(20, 6.9, 16.41, 180),
  ],
};
