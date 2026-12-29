import { CROWD_IDS } from '../assets/manifest';
import type { CrowdLevel, Platform } from '../contracts/types';
import {
  CONCOURSE_OBSTACLES,
  CONCOURSE_Y,
  CONCOURSE_PUBLIC,
  inRect,
  PASSAGES,
  PLATFORM_OBSTACLES,
  PLATFORM_Y,
  STAIR_FRONTS,
  WHEELCHAIR_RECTS,
  WHEELCHAIRS,
  type Rect,
  type Track,
} from '../scene/layout';
import { presetPose, PRESETS, type PresetId } from '../camera/presets';
import { TOKENS } from '../styles/tokens';
import { mulberry32 } from './mulberry32';

export const CROWD_MAX = 600;
/** Markers shown at occupancy 1.0 (`assumption`). */
export const CROWD_FULL = 150;

/** Light-theme signals (DESIGN "Crowd"): the scene does not follow the UI theme. */
export const CROWD_COLOR: Record<CrowdLevel, string> = {
  normal: TOKENS.light['ok-signal'],
  busy: TOKENS.light['warn-signal'],
  crowded: TOKENS.light['crit-signal'],
};
/** Ink rim round each crowd marker: no crowd colour reaches 3:1 on the light platform floor, the rim does (9.09). */
export const CROWD_RIM = TOKENS.light.text;

/** Platform slot band per side (assumption): x −60..60, |z| 0.95..4 (0.7 m beside the benches on the centreline, FIGURE_RADIUS behind the yellow line at 4.35). */
const SLOT_X_HALF = 60;
const SLOT_Z: readonly [number, number] = [0.95, 4];
/** Clearance of a figure from any obstacle (assumption). */
export const FIGURE_RADIUS = 0.35;
/** Least distance between two slots of a platform: 0.45 m between the middles of two people (owner, batch A7.10), and the coarse models are up to 1 cm off theirs. */
const APART_M = 0.47;
/** Static concourse figures (assumption): no crowd level in the contract. */
export const CONCOURSE_CROWD = 120;
/** Concourse figures keep this far from every public / passage rect edge, i.e. the walls (assumption). */
const WALL_CLEAR = 0.5;
const TRIES = 10_000;

export function crowdMarkerCount(p: Platform): number {
  return Math.min(CROWD_MAX, Math.max(p.waiting, Math.round(p.occupancy * CROWD_FULL)));
}

/** How long somebody takes to come to a platform or to leave it (`assumption`, by eye): done before the next message, a second later, brings others. */
export const CHANGE_MS = 400;

/** A platform between two counts: `from` people stood there, `to` will, and some of them come or go since `since` (ms). */
export interface Change {
  from: number;
  to: number;
  since: number;
}

/** What follows `last` when `count` people are to be there. Softly, a new count waits until the last change is over; otherwise all of them stand there now. */
export function nextChange(last: Change, count: number, now: number, softly: boolean): Change {
  const rest = last.from === last.to;
  if (softly && !rest && now < last.since + CHANGE_MS) return last;
  if (count !== last.to) return { from: softly ? last.to : count, to: count, since: now };
  return rest ? last : { ...last, from: last.to };
}

/** The first `stay` places belong to people who stand there, those up to `drawn` to people who come or go, and of these one sees `there` (0 to 1). */
export function duringChange({ from, to, since }: Change, now: number): { stay: number; drawn: number; there: number } {
  const done = Math.min(1, (now - since) / CHANGE_MS);
  return { stay: Math.min(from, to), drawn: Math.max(from, to), there: to > from ? done : 1 - done };
}

/** True when a figure at (x, z) keeps FIGURE_RADIUS clear of every rect. */
function clearOf(rects: readonly Rect[], x: number, z: number): boolean {
  return rects.every((r) => !inRect(r, x, z, -FIGURE_RADIUS));
}

function sample(pick: (tries: number) => [number, number], ok: (x: number, z: number) => boolean): [number, number] {
  for (let t = 0; t < TRIES; t++) {
    const [x, z] = pick(t);
    if (ok(x, z)) return [x, z];
  }
  throw new Error('no clear crowd slot');
}

/**
 * Figure keep-clear around a camera eye: within EYE_CLEAR_M horizontally, within EYE_NEAR_M in view (a cropped giant),
 * or in the EYE_AHEAD_M strip toward the target.
 */
export const EYE_CLEAR_M = 1.0;
export const EYE_NEAR_M = 3;
/** Cosine of 40°, just past half the 16:10 picture. */
const IN_VIEW = 0.77;
export const EYE_AHEAD_M = 8;
export const EYE_STRIP_HALF_M = 0.6;

export function eyeBlocks(eye: readonly number[], target: readonly number[], x: number, z: number): boolean {
  const dx = x - eye[0]!;
  const dz = z - eye[2]!;
  const away = Math.hypot(dx, dz);
  if (away < EYE_CLEAR_M) return true;
  const len = Math.hypot(target[0]! - eye[0]!, target[2]! - eye[2]!);
  if (len === 0) return false;
  const ahead = (dx * (target[0]! - eye[0]!) + dz * (target[2]! - eye[2]!)) / len;
  const side = Math.abs(dx * (target[2]! - eye[2]!) - dz * (target[0]! - eye[0]!)) / len;
  if (away < EYE_NEAR_M && ahead > Math.hypot(ahead, side - FIGURE_RADIUS) * IN_VIEW) return true;
  return ahead > 0 && ahead < EYE_AHEAD_M && side < EYE_STRIP_HALF_M;
}

/** Every view, on a wide window and on an upright phone. */
const POSES = (Object.keys(PRESETS) as PresetId[]).flatMap((id) => [presetPose(id, false), presetPose(id, true)]);

/** Eyes at or above the concourse floor concern concourse figures; lower ones concern platform figures. */
const clearOfEyes = (concourse: boolean) => (x: number, z: number): boolean =>
  POSES.every((p) => p.eye[1] >= CONCOURSE_Y !== concourse || !eyeBlocks(p.eye, p.target, x, z));
const clearOfPlatformEyes = clearOfEyes(false);
const clearOfConcourseEyes = clearOfEyes(true);

const wheelchairsOn = (floorY: number): Rect[] => WHEELCHAIR_RECTS.filter((_, i) => WHEELCHAIRS[i]!.position[1] === floorY);
const PLATFORM_BLOCKED = [...PLATFORM_OBSTACLES, ...STAIR_FRONTS, ...wheelchairsOn(PLATFORM_Y)];

/**
 * CROWD_MAX (x, z) pairs on the track's platform half, clear of PLATFORM_OBSTACLES, the wheelchairs there and each other: as many as fill it
 * (CROWD_FULL) two figure radii apart, so that no arm goes into anybody, the rest APART_M. Everybody wants a random place along the platform, so any
 * prefix covers it evenly; who finds no room there looks farther and farther along it, after 50 tries anywhere.
 * With this seed nobody stands or comes right before the eye in the named views and the films (scripts/capture.ts, and `film.ts` in platform).
 */
export function crowdSlots(track: Track, seed = 428248 + track): Float32Array {
  const rand = mulberry32(seed);
  const side = track === 1 ? -1 : 1;
  const along = () => (rand() * 2 - 1) * SLOT_X_HALF;
  // Who stands on which metre of the platform: only those on the same one and on the two beside it can be too near.
  const metres = Array.from({ length: 2 * SLOT_X_HALF + 3 }, (): [number, number][] => []);
  const around = (x: number) => metres.slice(Math.floor(x) + SLOT_X_HALF, Math.floor(x) + SLOT_X_HALF + 3);
  const out = new Float32Array(CROWD_MAX * 2);
  for (let i = 0; i < CROWD_MAX; i++) {
    const wanted = along();
    const apart = i < CROWD_FULL ? 2 * FIGURE_RADIUS : APART_M;
    const slot = sample(
      (tries) => [wanted + (along() - wanted) * Math.min(1, tries / 50), side * (SLOT_Z[0] + rand() * (SLOT_Z[1] - SLOT_Z[0]))],
      (x, z) =>
        around(x).every((metre) => metre.every((other) => (other[0] - x) ** 2 + (other[1] - z) ** 2 >= apart ** 2)) &&
        clearOf(PLATFORM_BLOCKED, x, z) &&
        clearOfPlatformEyes(x, z),
    );
    around(slot[0])[1]!.push(slot);
    out.set(slot, i * 2);
  }
  return out;
}

const worked: Partial<Record<Track, { slots: Float32Array; look: CrowdLook }>> = {};
/** The places of a platform and who stands there, worked out once for all who ask. */
export function platformCrowd(track: Track): { slots: Float32Array; look: CrowdLook } {
  const slots = worked[track]?.slots ?? crowdSlots(track);
  return (worked[track] ??= { slots, look: crowdLook(track, CROWD_IDS.length, slots) });
}

/** Public concourse and passages: where concourse figures may stand. */
export const CONCOURSE_WALKABLE: readonly Rect[] = [...CONCOURSE_PUBLIC, ...Object.values(PASSAGES).flat()];
const CONCOURSE_BLOCKED = [...CONCOURSE_OBSTACLES, ...wheelchairsOn(CONCOURSE_Y)];

/**
 * CONCOURSE_CROWD (x, z) pairs over CONCOURSE_WALKABLE (area-weighted), WALL_CLEAR from every rect edge, clear of
 * CONCOURSE_OBSTACLES and the wheelchairs, and two figure radii apart.
 */
export function concourseSlots(seed = 99): Float32Array {
  const rand = mulberry32(seed);
  const areas = CONCOURSE_WALKABLE.map((r) => (r.x[1] - r.x[0]) * (r.z[1] - r.z[0]));
  const total = areas.reduce((a, b) => a + b, 0);
  const out = new Float32Array(CONCOURSE_CROWD * 2);
  for (let i = 0; i < CONCOURSE_CROWD; i++) {
    const [x, z] = sample(
      () => {
        let u = rand() * total;
        let k = 0;
        while (k < areas.length - 1 && u >= areas[k]!) u -= areas[k++]!;
        const r = CONCOURSE_WALKABLE[k]!;
        return [r.x[0] + rand() * (r.x[1] - r.x[0]), r.z[0] + rand() * (r.z[1] - r.z[0])];
      },
      (x, z) =>
        CONCOURSE_WALKABLE.some((r) => inRect(r, x, z, WALL_CLEAR)) &&
        clearOf(CONCOURSE_BLOCKED, x, z) &&
        clearOfConcourseEyes(x, z) &&
        Array.from({ length: i }, (_, j) => Math.hypot(out[j * 2]! - x, out[j * 2 + 1]! - z)).every((d) => d >= 2 * FIGURE_RADIUS),
    );
    out[i * 2] = x;
    out[i * 2 + 1] = z;
  }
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

/**
 * Per slot: figure variant, yaw (facing the slot's track, ± jitter) and uniform scale; deterministic. Nobody stands beside his double: slot after slot gets the figure
 * whose nearest one among the slots before it, and among those who are there anyway (`given`), is farthest away, and chance decides a tie.
 */
export function crowdLook(track: Track, variants: number, slots: Float32Array, seed = 7 + track, given: readonly { x: number; z: number; variant: number }[] = []): CrowdLook {
  const rand = mulberry32(seed);
  const facing = track === 1 ? Math.PI : 0;
  const look: CrowdLook = {
    variant: new Uint8Array(CROWD_MAX),
    yaw: new Float32Array(CROWD_MAX),
    scale: new Float32Array(CROWD_MAX),
  };
  /** Where each figure stands already (x, z, x, z, …). The guard, one figure more, is the first one in other clothes. */
  const places = Array.from({ length: variants }, (_, figure) => given.filter(({ variant }) => variant % variants === figure).flatMap(({ x, z }) => [x, z]));
  for (let i = 0; i < slots.length / 2; i++) {
    const [x, z] = [slots[i * 2]!, slots[i * 2 + 1]!];
    const nearest = places.map((taken) => {
      let least = Infinity;
      for (let k = 0; k < taken.length; k += 2) least = Math.min(least, (taken[k]! - x) ** 2 + (taken[k + 1]! - z) ** 2);
      return least;
    });
    const farthest = Math.max(...nearest);
    const best = nearest.flatMap((d, variant) => (d === farthest ? [variant] : []));
    look.variant[i] = best[Math.floor(rand() * best.length)]!;
    places[look.variant[i]!]!.push(x, z);
    look.yaw[i] = facing + (rand() * 2 - 1) * YAW_JITTER;
    look.scale[i] = 1 + (rand() * 2 - 1) * SCALE_JITTER;
  }
  return look;
}
