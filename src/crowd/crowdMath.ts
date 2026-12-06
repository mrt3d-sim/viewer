import type { CrowdLevel, Platform } from '../contracts/types';
import type { Track } from '../scene/layout';
import { TOKENS } from '../styles/tokens';

export const CROWD_MAX = 600;
/** Markers shown at occupancy 1.0 (`assumption`). */
export const CROWD_FULL = 150;

export const CROWD_COLOR: Record<CrowdLevel, string> = {
  normal: TOKENS['color-crowd-normal-signal'],
  busy: TOKENS['color-crowd-busy-signal'],
  crowded: TOKENS['color-crowd-crowded-signal'],
};

const X_HALF = 58;
const Z_MIN = 2.7;
const Z_MAX = 4.5;

export function crowdMarkerCount(p: Platform): number {
  return Math.min(CROWD_MAX, Math.max(p.waiting, Math.round(p.occupancy * CROWD_FULL)));
}

function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** CROWD_MAX (x, z) pairs; stratified by x then shuffled so any prefix covers the platform evenly. */
export function crowdSlots(track: Track, seed = 42 + track): Float32Array {
  const rand = mulberry32(seed);
  const side = track === 1 ? -1 : 1;
  const cells = Array.from({ length: CROWD_MAX }, (_, i) => {
    const x = -X_HALF + ((i + rand()) / CROWD_MAX) * 2 * X_HALF;
    const z = side * (Z_MIN + rand() * (Z_MAX - Z_MIN));
    return [x, z] as const;
  });
  for (let i = cells.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    [cells[i], cells[j]] = [cells[j]!, cells[i]!];
  }
  const out = new Float32Array(CROWD_MAX * 2);
  cells.forEach(([x, z], i) => {
    out[i * 2] = x;
    out[i * 2 + 1] = z;
  });
  return out;
}

/** Camera distance (m) where a figure drops to LOD 1 and to LOD 2 (`assumption`, tuned on the presets). */
export const CROWD_LOD_M = [20, 50] as const;

export function crowdLod(distance: number): 0 | 1 | 2 {
  return distance < CROWD_LOD_M[0] ? 0 : distance < CROWD_LOD_M[1] ? 1 : 2;
}

const YAW_JITTER = 0.4;
const SCALE_JITTER = 0.06;

export interface CrowdLook {
  variant: Uint8Array;
  yaw: Float32Array;
  scale: Float32Array;
}

/** Per slot: figure variant, yaw (facing the slot's track, ± jitter) and uniform scale; deterministic. */
export function crowdLook(track: Track, variants: number, seed = 7 + track): CrowdLook {
  const rand = mulberry32(seed);
  const facing = track === 1 ? Math.PI : 0;
  const look: CrowdLook = {
    variant: new Uint8Array(CROWD_MAX),
    yaw: new Float32Array(CROWD_MAX),
    scale: new Float32Array(CROWD_MAX),
  };
  for (let i = 0; i < CROWD_MAX; i++) {
    look.variant[i] = Math.floor(rand() * variants);
    look.yaw[i] = facing + (rand() * 2 - 1) * YAW_JITTER;
    look.scale[i] = 1 + (rand() * 2 - 1) * SCALE_JITTER;
  }
  return look;
}
