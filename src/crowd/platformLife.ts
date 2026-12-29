import type { StationFacilityId } from '../assets/facilityIds';
import { CROWD_IDS } from '../assets/manifest';
import { presetPose, PRESETS, type PresetId } from '../camera/presets';
import type { FacilityId } from '../contracts/types';
import { Obstacles, type Spot } from '../obstacles/obstacles';
import { Paths, type Round } from '../obstacles/route';
import { stationObstacles } from '../obstacles/stationObstacles';
import { trainObstacles } from '../obstacles/trainObstacles';
import { PLATFORM_EDGE, PLATFORM_HEIGHT, PLATFORM_Y, PSD_BAYS, psdBayCentres, STAIR_GROUPS, TRACK_Z, VOIDS, WHEELCHAIRS, type Track } from '../scene/layout';
import type { P3 } from '../world/solid';
import { eyeBlocks, type CrowdLook } from './crowdMath';
import { mulberry32 } from './mulberry32';
import { flightOf, PACE, ROW, ROW_S, STRAIGHT, walkOf, type Flight, type Leg, type Walk } from './walk';

/** Middle to middle, two who walk keep so far from each other, and one who walks from one who stands. */
const [APART_M, PAST_M] = [0.6, 0.48];
/** Between two of its places a way from `Paths` may come so much nearer to somebody than it was told. */
const SLACK_M = 0.05;
/** So near nobody comes to the eye of a view on the platform. */
const EYE_M = 1;
/** In rows of the common clock (`ROW_S`): so long somebody waits at most until nobody is in his way; so long he takes to put his phone away before he goes, and to raise it once he stands there; and to come or go where he stands. */
const WAIT = 40;
export const PHONE = 4;
export const FADE = 3;
/** One of the first so many free places it is, in turn. */
const CHOICE = 24;
/** One who walks through a narrow place may be in the way of all others for a while. After so many looks for a way in vain one look in each row is enough, and after so many somebody comes or goes where he stands. */
const [QUICK, TRIES] = [32, 72];
/** One turns to a screen door here, right before it. */
const DOOR_Z = 4.48;
/** The steps of an escalator are where they were after so many rows (0.8 s). */
const STEP = 4;
/** Nobody gets farther from one row to the next. */
const ROW_M = 0.3;

interface Lanes {
  id: StationFacilityId;
  /** Of `STAIR_GROUPS`. */
  group: 0 | 1 | 2;
  /** Metres left of the middle: everybody keeps left where both ways share a stair. */
  lanes: readonly [number, number];
}
/** All escalators run up, so who comes takes the stairs. */
const DOWN: readonly Lanes[] = [
  { id: 'STR-P1', group: 0, lanes: [-0.45, 0.45] },
  { id: 'STR-P2', group: 1, lanes: [-0.45, 0.45] },
  { id: 'STR-P3', group: 2, lanes: [1.25, 0.55] },
];
const UP: readonly Lanes[] = [
  { id: 'ESC-P1', group: 0, lanes: [0.22, 0.22] },
  { id: 'ESC-P2', group: 1, lanes: [0.25, 0.25] },
  { id: 'STR-P3', group: 2, lanes: [0.55, 1.25] },
];
/** Who goes up is gone at this height, and nobody begins higher: that is the floor of the hall, as good as. */
export const TOP = 7.6;

/** Where one stands in a train, from the middle of a door: along the train, and across it, away from the platform. The deepest places first, so that nobody stands in the way of the next one. */
const INSIDE: readonly Spot[] = [[1.95, 0.42], [-1.95, 0.42], [1.95, -0.42], [-1.95, -0.42], [1.25, 0.42], [-1.25, 0.42], [1.25, -0.42], [-1.25, -0.42], [0.35, 1], [-0.35, 1]];
/** So many come with a train and get out, and each finds an escalator no farther off than this. */
const [OUT_LEAST, OUT_MOST, OUT_M] = [3, 8, 17];

/** Whose looks somebody has. His habits come from a place, as in `living.ts`. */
export interface Who {
  figure: number;
  tall: number;
  home: Spot;
  /** He only walks along, or gets out: he is never one of the published number. */
  other?: boolean;
}

/** Somebody who is on his way over a platform, or in a train. */
export interface Goer {
  who: Who;
  walk: Walk;
  /** The row of the common clock with which he sets out. */
  start: number;
  /** He stands there before that. */
  stood?: boolean;
  /** At the end he waits at a place, or rides with the train on a track, where `place` is his in it; else he is gone. */
  waits?: { track: Track; place: number };
  rides?: { track: Track; place: number };
  /** So often he has looked for a way out of the train in vain; undefined for whoever stays in it. */
  leaving?: number;
  /** He has found no way: he comes (1) or goes (−1) where he stands. */
  fades?: 1 | -1;
  /** His escalator has stopped: how far he has begun to climb it, 0 to 1 (`walking.ts`). */
  climbs?: number;
}

interface Side {
  track: Track;
  /** The places of `crowdSlots` where somebody stands and waits; `version` counts up whenever somebody comes to stand there or leaves. */
  stands: number[];
  version: number;
  /** So many of those who are on the way to a place count no longer: they go on as soon as they are there. */
  early: number;
  train: string | null;
  /** Looks for a way in vain, one after the other, and the row of the last one; and all looks for a place. */
  tries: number;
  looked: number;
  turn: number;
  /** Places to which nobody finds a way: others close them in, until somebody goes. */
  shut: Set<number>;
}

export interface PlatformNow {
  /** So many wait. */
  counts: Record<Track, number>;
  /** The train at each platform, and whether its doors stand open. */
  trains: Record<Track, { id: string; open: boolean } | null>;
  out: ReadonlySet<FacilityId>;
  /** Somebody walks along after so many seconds; Infinity: nobody does. */
  every: number;
  eye: P3;
  /** Seen from over the open station people on the stairs fade at this height. */
  top: number;
}

const TRACKS: readonly Track[] = [1, 2];
const sideOf = (track: Track, stands: number[] = [], version = 0): Side => ({ track, stands, version, early: 0, train: null, tries: 0, looked: NaN, turn: 0, shut: new Set() });
const DOORS = psdBayCentres();
const rowsIn = ({ rows }: Walk): number => rows.length / ROW - 1;
const nearestOf = <T>(list: readonly T[], far: (one: T) => number): T[] => list.map((one) => ({ one, far: far(one) })).sort((a, b) => a.far - b.far).map(({ one }) => one);

/** Of the views on the platform, each once; and who sits there in a wheelchair. */
const ALWAYS: readonly Round[] = [
  ...new Map(
    (Object.keys(PRESETS) as PresetId[])
      .flatMap((id) => [presetPose(id, false).eye, presetPose(id, true).eye])
      .filter(([, y, z]) => y < PLATFORM_HEIGHT && Math.abs(z) < DOOR_Z)
      .map(([x, , z]) => [`${x} ${z}`, { x, z, r: EYE_M + SLACK_M }]),
  ).values(),
  ...WHEELCHAIRS.filter(({ position: [, y] }) => y === PLATFORM_Y).map(({ position: [x, , z] }) => ({ x, z, r: 0.85 })),
];

/** The places at each door of a train that stands at a track, without those where there is no room or where somebody would stand before an eye; none at a door right beside one. */
function placesIn(track: Track): Spot[][] {
  const solid = new Obstacles(trainObstacles(track));
  const [middle, views] = [TRACK_Z[track], [PRESETS['train-1'], PRESETS['train-2']]];
  return DOORS.map((door) =>
    INSIDE.map(([along, across]): Spot => [door + along, middle + Math.sign(middle) * across]).filter(
      ([x, z]) => ALWAYS.every((eye) => Math.hypot(eye.x - door, eye.z - Math.sign(middle) * DOOR_Z) > eye.r) && !solid.inTheWay(x, PLATFORM_Y, z) && views.every(({ eye, target }) => !eyeBlocks(eye, target, x, z)),
    ),
  );
}

/** Between a door and a place inside: straight through the door, then along the train. */
const through = (door: number, [x, z]: Spot): Spot[] => [[door, Math.sign(z) * Math.min(Math.abs(z), 6.9)], [x, z]];

const still = ([x, z]: Spot, yaw: number, rows = 1): Walk => ({
  rows: Float32Array.from({ length: (rows + 1) * ROW }, (_, i) => [x, PLATFORM_Y, z, Math.sin(yaw), Math.cos(yaw), 0, 0, 0, 0][i % ROW]!),
  takes: rows * ROW_S,
});

/** Where a way over a platform begins or ends at a flight, right before it. */
const before = ({ foot: [x, , z], way: [ux, uz] }: Flight, up: boolean, left: number): Spot => [x - ux * STRAIGHT + uz * (up ? left : -left), z - uz * STRAIGHT - ux * (up ? left : -left)];

/** From this height of a stair on one is hidden from an eye on the platform: by the walls beside it, or by the ceiling before its opening. */
export function hiddenFrom([ex, ey, ez]: P3, group: 0 | 1 | 2, { foot: [foot], way: [ux], long, rise }: Flight): number {
  const [front, edge, half] = [STAIR_GROUPS[group]!.x[ux > 0 ? 0 : 1], VOIDS[group]!.x[ux > 0 ? 0 : 1], STAIR_GROUPS[group]!.z[1]];
  // From beside the stair one does not look in; from its opening one sees all of it.
  if ((front - ex) * ux <= 0) return Math.abs(ez) > half ? 0.9 : TOP;
  for (let far = 2; far < long; far += 0.5) {
    const [x, y] = [foot + ux * far, (rise * far) / long];
    const at = (from: number, to: number, plane: number): number => from + ((to - from) * (plane - ex)) / (x - ex);
    const beside = [-1.5, 1.5].every((z) => Math.abs(at(ez, z, front)) > half);
    if (beside || ((x - edge) * ux > 0 && at(ey, y, edge) > PLATFORM_HEIGHT)) return Math.min(y, TOP);
  }
  return TOP;
}

/**
 * Those who come to a platform, wait there and get on the train, and a few who walk along behind them. So many wait as the messages say, at every moment: who comes and who goes
 * follows from that number. The ways are found when somebody sets out, round everything solid and round everybody else, those who are under way too. Nothing in here draws.
 */
export class PlatformLife {
  readonly sides: Readonly<Record<Track, Side>> = { 1: sideOf(1), 2: sideOf(2) };
  going: Goer[] = [];
  /** So many have come or gone where they stood. */
  faded = 0;
  private readonly solid = new Obstacles([...stationObstacles(), ...TRACKS.flatMap(trainObstacles)]);
  private readonly paths: Paths;
  private readonly inside = { 1: placesIn(1), 2: placesIn(2) };
  private readonly rand = mulberry32(934);
  /** The second at which the next one walks along. */
  private next = NaN;

  constructor(
    private readonly places: Record<Track, Float32Array>,
    private readonly looks: Record<Track, CrowdLook>,
  ) {
    for (const track of TRACKS) for (const name of [`TRAIN-${track}`, ...Array.from({ length: PSD_BAYS }, (_, n) => `PSD-${track} ${n}`)]) this.solid.open.add(name);
    // So far that nobody stands in a screen door that shuts.
    this.paths = new Paths(this.solid, { x: [-61, 61], z: [-DOOR_Z, DOOR_Z] }, PLATFORM_Y);
  }

  /** Looks at the platform for so many milliseconds; true once it knows all of it. */
  prepare(ms: number): boolean {
    return this.paths.prepare(ms);
  }

  /** Everybody stands at his place at once, as after a jump in time. */
  reset(stands: Record<Track, number[]>): void {
    this.going = [];
    this.next = NaN;
    for (const track of TRACKS) Object.assign(this.sides[track], sideOf(track, stands[track], this.sides[track].version + 1));
  }

  /** So many wait: who stands there and who is on the way to his place. */
  waiting(track: Track): number {
    const { stands, early } = this.sides[track];
    return stands.length + this.going.filter(({ waits }) => waits?.track === track).length - early;
  }

  /** `seconds`: of the page. In each call at most one way is looked for: that takes a few milliseconds. */
  update(seconds: number, now: PlatformNow): void {
    const n = Math.ceil(seconds / ROW_S);
    this.settle(n);
    for (const track of TRACKS) this.trainAt(this.sides[track], now.trains[track], n);
    const leaving = this.going.find(({ leaving: tries, rides }) => tries !== undefined && now.trains[rides!.track]?.open);
    const uneven = TRACKS.map((track) => ({ side: this.sides[track], more: now.counts[track] - this.waiting(track) })).filter(({ more }) => more);
    if (leaving) this.getOut(leaving, n, now);
    else if (uneven.length) {
      const [first] = nearestOf(uneven.filter(({ side: { tries, looked } }) => tries < QUICK || looked !== n), ({ more }) => -Math.abs(more));
      if (!first) return;
      first.side.looked = n;
      if (first.more > 0) this.come(first.side, n, now);
      else this.go(first.side, n, now);
    } else if (now.every < Infinity) {
      this.next ||= seconds + this.rand() * now.every;
      if (seconds > this.next && this.along(n, now)) this.next = seconds + now.every * (0.6 + 0.8 * this.rand());
    }
  }

  /** Whose way is over waits, rides along or is gone. */
  private settle(n: number): void {
    this.going = this.going.filter(({ walk, start, waits, rides }) => {
      if (rides || n <= start + rowsIn(walk) + (waits ? PHONE : 0)) return true;
      if (!waits) return false;
      const side = this.sides[waits.track];
      side.stands.push(waits.place);
      side.early = Math.max(0, side.early - 1);
      side.version++;
      return false;
    });
  }

  /** With a train come a few who get out here; whoever has got on leaves with it; and nobody goes through doors that are not open. */
  private trainAt(side: Side, train: PlatformNow['trains'][Track], n: number): void {
    const { track } = side;
    if (!train?.open) {
      this.going = this.going.flatMap((goer) => {
        const { walk, start, fades } = goer;
        const [k, last] = [n - start, rowsIn(walk)];
        const z = (row: number): number => walk.rows[Math.min(last, Math.max(0, row)) * ROW + 2]! * Math.sign(TRACK_Z[track]);
        if (fades || k >= last || z(k) > PLATFORM_EDGE === z(last) > PLATFORM_EDGE) return [goer];
        const at = Math.max(0, k) * ROW;
        const [x, , here, dx, dz] = walk.rows.subarray(at, at + ROW) as unknown as [number, number, number, number, number];
        this.faded++;
        return [{ who: goer.who, walk: still([x, here], Math.atan2(dx, dz), FADE), start: n, fades: -1 }];
      });
    }
    const id = train?.id ?? null;
    if (id === side.train) return;
    side.train = id;
    this.going = this.going.filter(({ rides }) => rides?.track !== track);
    // Nobody saw a train come whose doors are open already.
    if (!train || train.open) return;
    const doors = this.inside[track].flatMap((places, door) => (places.length > 5 && UP.some(({ id: up }) => Math.abs(flightOf(up).foot[0] - DOORS[door]!) < OUT_M) ? [{ door, places }] : []));
    for (let many = OUT_LEAST + Math.floor(this.rand() * (OUT_MOST - OUT_LEAST + 1)); many > 0 && doors.length; many--) {
      const [{ door, places }] = doors.splice(Math.floor(this.rand() * doors.length), 1) as [(typeof doors)[number]];
      const place = places.length - 1 - Math.floor(this.rand() * 4);
      const at = places[place]!;
      this.going.push({ who: this.somebody(), walk: still(at, at[1] > 0 ? Math.PI : 0), start: 0, stood: true, rides: { track, place: door * INSIDE.length + place }, leaving: 0 });
    }
  }

  private somebody(): Who {
    return { figure: Math.floor(this.rand() * CROWD_IDS.length), tall: 0.96 + 0.08 * this.rand(), home: [this.rand() * 90, this.rand() * 90], other: true };
  }

  private one(track: Track, place: number): Who {
    const { variant, scale } = this.looks[track];
    return { figure: variant[place]!, tall: scale[place]!, home: this.spot(track, place) };
  }

  private spot = (track: Track, place: number): Spot => [this.places[track][place * 2]!, this.places[track][place * 2 + 1]!];
  /** Not all are equally quick. */
  private pace = (): Leg => ({ pace: PACE * (0.92 + 0.2 * this.rand()) });

  /** The way over a platform from a place to another one. `alone`: the places of whoever goes there or comes from there himself. */
  private find(from: Spot, to: Spot): { way: Spot[]; free: (a: Spot, b: Spot) => boolean } | null {
    const others = [...ALWAYS];
    const add = (track: Track, place: number): void => {
      const [x, z] = this.spot(track, place);
      if ((x !== from[0] || z !== from[1]) && (x !== to[0] || z !== to[1])) others.push({ x, z, r: PAST_M + SLACK_M });
    };
    for (const track of TRACKS) for (const place of this.sides[track].stands) add(track, place);
    for (const { waits } of this.going) if (waits) add(waits.track, waits.place);
    const way = this.paths.find([from[0], PLATFORM_Y, from[1]], [to[0], PLATFORM_Y, to[1]], others);
    return (
      way && {
        way: way.map(([x, , z]): Spot => [x, z]),
        free: (_, [x, z]) => !this.solid.inTheWay(x, PLATFORM_Y, z) && others.every((one) => (one.x - x) ** 2 + (one.z - z) ** 2 >= (one.r - SLACK_M) ** 2),
      }
    );
  }

  /** The first row with which he can set out without coming too near to anybody who is under way or stands in a train; NaN when he would have to wait too long. */
  private clear({ walk: { rows: mine }, waits, rides }: Goer, first: number, step = 1, most = WAIT): number {
    const last = mine.length / ROW - 1;
    const shut = new Uint8Array(most + 1);
    let open = Math.floor(most / step) + 1;
    for (const other of this.going) {
      const { walk: { rows }, start, stood } = other;
      const stays = other.waits ?? other.rides;
      const theirs = rows.length / ROW - 1;
      for (let k = 0; k <= last + (waits || rides ? theirs : 0); k++) {
        const at = Math.min(k, last) * ROW;
        const [x, z] = [mine[at]!, mine[at + 2]!];
        // The row of the other one while he himself has not waited at all.
        const same = first + k - start;
        if ((!stood && same + most < 0) || (!stays && same > theirs)) continue;
        const walks = k > 0 && k < last;
        // Metres that are left between them, whatever he waits.
        let left = Infinity;
        for (let wait = 0; wait <= most; ) {
          const n = same + wait;
          const j = Math.min(theirs, Math.max(0, n));
          const far = Math.sqrt((rows[j * ROW]! - x) ** 2 + (rows[j * ROW + 2]! - z) ** 2);
          if (far < (walks && j > 0 && j < theirs ? APART_M : PAST_M - 0.01) && !shut[wait] && (n >= 0 || stood) && (n <= theirs || stays)) {
            shut[wait] = 1;
            if (!--open) return NaN;
          }
          // In so many rows the other one covers half of what is between them at most; and both together all that is left in so many.
          const rest = Math.max(0, far - APART_M) / 2;
          left = Math.min(left, rest);
          wait += step * Math.max(1, Math.floor(rest / (ROW_M * step)));
        }
        k += Math.floor(left / (2 * ROW_M));
      }
    }
    return first + shut.findIndex((one, wait) => !one && wait % step === 0);
  }

  /** He sets out as soon as he can. False when that is too late. */
  private start(goer: Goer, first: number, step = 1): boolean {
    const start = this.clear(goer, first, step);
    if (!Number.isNaN(start)) this.going.push({ ...goer, start });
    return !Number.isNaN(start);
  }

  /** From a stair to where a way over the platform begins. */
  private down({ id, group, lanes }: Lanes, lane: number, { eye, top }: PlatformNow): { leg: Leg; from: Spot } {
    const flight = flightOf(id);
    return { leg: { flight, up: false, left: lanes[lane]!, under: eye[1] > PLATFORM_HEIGHT ? Math.min(top, TOP) : hiddenFrom(eye, group, flight) }, from: before(flight, false, lanes[lane]!) };
  }

  private up({ id, lanes }: Lanes, lane: number): { leg: Leg; to: Spot } {
    const flight = flightOf(id);
    return { leg: { flight, up: true, left: lanes[lane]!, under: TOP }, to: before(flight, true, lanes[lane]!) };
  }

  /** One more waits: he comes down a stair and goes to one of the first free places. */
  private come(side: Side, n: number, now: PlatformNow): void {
    if (side.early) {
      side.early--;
      return;
    }
    const { track, stands, shut } = side;
    const taken = new Set([...stands, ...this.going.flatMap(({ waits }) => (waits?.track === track ? [waits.place] : []))]);
    const all = Array.from({ length: this.places[track].length / 2 }, (_, place) => place).filter((place) => !taken.has(place));
    const free = all.filter((place) => !shut.has(place));
    const open = DOWN.filter(({ id }) => !now.out.has(id));
    const yaw = (place: number): number => this.looks[track].yaw[place]!;
    if (side.tries >= TRIES || !free.length || !open.length) {
      side.tries = 0;
      this.faded++;
      const softly = all.slice(0, TRIES).map((place): Goer => ({ who: this.one(track, place), walk: still(this.spot(track, place), yaw(place), FADE), start: n, waits: { track, place }, fades: 1 }));
      const one = softly.find((goer) => !Number.isNaN(this.clear(goer, n, 1, 0))) ?? softly[0];
      if (one) this.going.push(one);
      return;
    }
    // In turn: those that could not be reached just now would be the first ones again.
    const place = free[side.turn++ % Math.min(CHOICE, free.length)]!;
    const home = this.spot(track, place);
    // First the nearest stair, and on it the lane on his side of it: long ways, and those that cross at a foot, are in everybody's way.
    const [round, stairs] = [Math.floor((4 * side.tries) / QUICK) % 4, nearestOf(open, ({ id }) => Math.abs(flightOf(id).foot[0] - home[0]))];
    const { leg, from } = nearestOf([0, 1].map((lane) => this.down(stairs[(round >> 1) % stairs.length]!, lane, now)), (one) => Math.abs(one.from[1] - home[1]))[round & 1]!;
    // Looked for from his place: if others close it in, that is soon known.
    const found = this.find(home, from);
    if (!found) {
      shut.add(place);
      return;
    }
    side.tries++;
    const walk = walkOf({ y: PLATFORM_Y, legs: [this.pace(), leg, ...found.way.reverse()], to: yaw(place), free: found.free });
    if (this.start({ who: this.one(track, place), walk, start: n, waits: { track, place } }, n)) side.tries = 0;
  }

  /** One less waits: he gets on the train by the nearest door, or goes up while no door is open. */
  private go(side: Side, n: number, { trains, out }: PlatformNow): void {
    const { track, stands } = side;
    if (!stands.length) {
      side.early++;
      return;
    }
    const open = trains[track]?.open;
    const goals: { x: number; door?: number; place?: number; flight?: Lanes }[] = open
      ? DOORS.flatMap((x, door) => {
          const place = this.inside[track][door]!.findIndex((_, i) => !this.going.some(({ rides }) => rides?.track === track && rides.place === door * INSIDE.length + i));
          return place < 0 ? [] : [{ x, door, place }];
        })
      : UP.filter(({ id }) => !out.has(id)).map((flight) => ({ x: flightOf(flight.id).foot[0], flight }));
    const far = ([x, z]: Spot, goal: { x: number }): number => Math.hypot(x - goal.x, open ? DOOR_Z - Math.abs(z) : z);
    const nearest = nearestOf(stands, (place) => Math.min(...goals.map((goal) => far(this.spot(track, place), goal))));
    const tries = side.tries++;
    const place = nearest[tries >= TRIES || !goals.length ? 0 : Math.floor(tries / 2) % nearest.length]!;
    const [who, home, from] = [this.one(track, place), this.spot(track, place), this.looks[track].yaw[place]!];
    const goal = nearestOf(goals, (one) => far(home, one))[tries % Math.min(2, goals.length)];
    if (tries >= TRIES || !goal) {
      this.faded++;
      this.going.push({ who, walk: still(home, from, FADE), start: n, fades: -1 });
    } else {
      const { x, door, flight } = goal;
      const up = flight && this.up(flight, tries >> 1 & 1);
      const found = this.find(home, up?.to ?? [x, Math.sign(TRACK_Z[track]) * DOOR_Z]);
      if (!found) return;
      const first = up ? Math.ceil((n + PHONE) / STEP) * STEP : n + PHONE;
      const inside = up ? [up.leg] : through(x, this.inside[track][door!]![goal.place!]!);
      const walk = walkOf({ y: PLATFORM_Y, legs: [this.pace(), ...found.way, ...inside], from, start: first * ROW_S, ...(up ? {} : { to: this.rand() * 6 }), free: found.free });
      if (!this.start({ who, walk, start: n, stood: true, ...(up ? {} : { rides: { track, place: door! * INSIDE.length + goal.place! } }) }, first, up ? STEP : 1)) return;
    }
    stands.splice(stands.indexOf(place), 1);
    side.shut.clear();
    side.version++;
    side.tries = 0;
  }

  /** Who has come with a train gets out and walks to an escalator. After a few looks in vain he stays in. */
  private getOut(goer: Goer, n: number, { out }: PlatformNow): void {
    const { walk: { rows }, rides } = goer;
    const door = DOORS[Math.floor(rides!.place / INSIDE.length)]!;
    const tries = goer.leaving!++;
    const flight = nearestOf(UP.filter(({ id }) => !out.has(id)), ({ id }) => Math.abs(flightOf(id).foot[0] - door))[tries & 1];
    if (tries > 7 || !flight) {
      delete goer.leaving;
      return;
    }
    const up = this.up(flight, tries >> 1 & 1);
    const found = this.find([door, Math.sign(rows[2]!) * DOOR_Z], up.to);
    if (!found) return;
    const first = Math.ceil((n + PHONE + 6 * this.rand()) / STEP) * STEP;
    const walk = walkOf({ y: PLATFORM_Y, legs: [this.pace(), ...through(door, [rows[0]!, rows[2]!]).reverse(), ...found.way, up.leg], from: Math.atan2(rows[3]!, rows[4]!), start: first * ROW_S, free: found.free });
    this.going.splice(this.going.indexOf(goer), 1);
    if (!this.start({ who: goer.who, walk, start: n, stood: true }, first, STEP)) this.going.push(goer);
  }

  /** Somebody comes down one stair and goes up at another place. True when he has found a way. */
  private along(n: number, now: PlatformNow): boolean {
    const [a, b] = [Math.floor(this.rand() * 3), Math.floor(this.rand() * 3)];
    if (a === b || now.out.has(DOWN[a]!.id) || now.out.has(UP[b]!.id)) return false;
    const lane = Math.floor(this.rand() * 2);
    const [down, up] = [this.down(DOWN[a]!, lane, now), this.up(UP[b]!, lane)];
    const found = this.find(down.from, up.to);
    if (!found) return false;
    const first = Math.ceil(n / STEP) * STEP;
    const walk = walkOf({ y: PLATFORM_Y, legs: [this.pace(), down.leg, ...found.way, up.leg], start: first * ROW_S, free: found.free });
    return this.start({ who: this.somebody(), walk, start: n }, first, STEP);
  }
}
