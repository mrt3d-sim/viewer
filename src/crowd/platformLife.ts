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
import { CROWD_FULL, eyeBlocks, type CrowdLook } from './crowdMath';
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
/** Of a full train more get off than these take: they also climb the stairs beside the escalators, on the left. */
const UP_FROM_TRAIN: readonly Lanes[] = [...UP, { id: 'STR-P1', group: 0, lanes: [0.45, 0.45] }, { id: 'STR-P2', group: 1, lanes: [0.45, 0.45] }];
/** Who goes up is gone at this height, and nobody begins higher: that is the floor of the hall, as good as. */
export const TOP = 7.6;

/** Where one stands in a train, from the middle of a door: along the train, and across it, away from the platform. The deepest places first, so that nobody stands in the way of the next one. */
const INSIDE: readonly Spot[] = [[1.95, 0.42], [-1.95, 0.42], [1.95, -0.42], [-1.95, -0.42], [1.25, 0.42], [-1.25, 0.42], [1.25, -0.42], [-1.25, -0.42], [0.35, 1], [-0.35, 1]];
/** Figures for each of the people of the messages, and for a full train (`assumption`, as the simulator has it): 100 people fill a platform, and 1,950 a train. */
export const PER_HEAD = CROWD_FULL / 100;
const TRAIN_FULL = 1950 * PER_HEAD;
/** So many of them stand at each door when it opens, at most. Any others come from farther inside, not at the doors that are so near to the eye that one looks in there. */
const [AT_DOOR, LOOK_IN_M] = [6, 14];
/** So many metres before the foot of a stair is the middle of those who stand there until it is their turn on it; and so many seconds more than the straight way his own takes at most: farther round nobody goes. */
const [QUEUE_M, ROUND_S] = [3, 8];

/** Whose looks somebody has. His habits come from a place, as in `living.ts`. */
export interface Who {
  figure: number;
  tall: number;
  home: Spot;
  /** He has looks of his own, not those of a place: he only walks along, or has come with a train. */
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
  /** At the end he waits at a place, or rides with the train on a track, where `place` is his in it; else he is gone. Who has both is about to get off. */
  waits?: { track: Track; place: number };
  rides?: { track: Track; place: number };
  /** He has come with a train, and goes to a place before a stair, where he stands until it is his turn to go up. Until then he is one of the published number. */
  off?: 'goes' | 'stands';
  /** He has found no way: he comes (1) or goes (−1) where he stands. */
  fades?: 1 | -1;
  /** His escalator has stopped: how far he has begun to climb it, 0 to 1 (`walking.ts`). */
  climbs?: number;
}

interface Side {
  track: Track;
  /** The places of `crowdSlots` where somebody stands and waits for a train; `version` counts up whenever somebody comes to stand on the platform or leaves. */
  stands: number[];
  version: number;
  /** So many of those who are on the way to a place count no longer: they go on as soon as they are there. */
  early: number;
  /** So many of `stands` have come with the train: after a jump in time nobody knows who. */
  off: number;
  train: string | null;
  /** Looks for a way in vain, one after the other, and the row of the last one; and all looks for a place. */
  tries: number;
  looked: number;
  turn: number;
  /** Places to which nobody finds a way: others close them in, until somebody goes. */
  shut: Set<number>;
}

export interface TrainNow {
  id: string;
  /** Its doors stand open. */
  open: boolean;
  /** People get off, and it takes nobody yet. */
  off: boolean;
  /** How full it is of those who have come with it, 0 to 1 in whole hundredths. */
  load: number;
}

export interface PlatformNow {
  /** So many are there. */
  counts: Record<Track, number>;
  /** The train at each platform. */
  trains: Record<Track, TrainNow | null>;
  out: ReadonlySet<FacilityId>;
  /** Somebody walks along after so many seconds, unless people get off just now; Infinity: nobody does. */
  every: number;
  eye: P3;
  /** Seen from over the open station people on the stairs fade at this height. */
  top: number;
}

const TRACKS: readonly Track[] = [1, 2];
const sideOf = (track: Track, stands: number[] = [], version = 0, off = 0): Side => ({ track, stands, version, early: 0, off, train: null, tries: 0, looked: NaN, turn: 0, shut: new Set() });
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

/** The way up that is nearest to a place along the platform: of those in service, if there are any. */
const upFrom = (x: number, out: ReadonlySet<FacilityId>): Flight => {
  const inService = UP.filter(({ id }) => !out.has(id));
  return nearestOf((inService.length ? inService : UP).map(({ id }) => flightOf(id)), ({ foot }) => Math.abs(foot[0] - x))[0]!;
};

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
 * Those who come to a platform, wait there and get on the train; those who come with one and go up; and a few who walk along behind them. So many are there as the messages say, at every
 * moment: who comes and who goes follows from that number. While a train lets people off the new ones come out of its doors, else down the stairs. When it falls, those who have waited get on
 * first; everybody else goes up. The ways are found when somebody sets out, round everything solid and round everybody else, those who are under way too. Nothing in here draws.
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
  /** Those in a train and all others look for their ways in turn. */
  private odd = false;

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
  reset(stands: Record<Track, number[]>, off: Record<Track, number> = { 1: 0, 2: 0 }): void {
    this.going = [];
    this.next = NaN;
    for (const track of TRACKS) Object.assign(this.sides[track], sideOf(track, stands[track], this.sides[track].version + 1, off[track]));
  }

  /** So many are there: who stands there, and who is on the way to his place, be it down a stair or out of a train. */
  waiting(track: Track): number {
    const { stands, early } = this.sides[track];
    return stands.length + this.going.filter(({ waits }) => waits?.track === track).length - early;
  }

  /** `seconds`: of the page. In each call at most one way is looked for: that takes a few milliseconds. */
  update(seconds: number, now: PlatformNow): void {
    const n = Math.ceil(seconds / ROW_S);
    this.settle(n);
    for (const track of TRACKS) {
      const side = this.sides[track];
      this.trainAt(side, now.trains[track], n);
      for (let more = now.counts[track] - this.waiting(track); more > 0; more--) {
        if (side.early) side.early--;
        else if (!now.trains[track]?.off || !this.getOff(track, now)) break;
      }
    }
    const leaving = this.going.find(({ waits, rides }) => waits && rides && now.trains[rides.track]?.open);
    const uneven = TRACKS.map((track) => ({ side: this.sides[track], more: now.counts[track] - this.waiting(track) })).filter(({ more }) => more);
    this.odd = !this.odd;
    if (leaving && (this.odd || !uneven.length)) this.getOut(leaving, n, now);
    else if (uneven.length) {
      const [first] = nearestOf(uneven.filter(({ side: { tries, looked } }) => tries < QUICK || looked !== n), ({ more }) => -Math.abs(more));
      if (!first) return;
      first.side.looked = n;
      if (first.more > 0) this.come(first.side, n, now);
      else this.go(first.side, n, now);
    } else if (now.every < Infinity && !TRACKS.some((track) => now.trains[track]?.off)) {
      this.next ||= seconds + this.rand() * now.every;
      if (seconds > this.next && this.along(n, now)) this.next = seconds + now.every * (0.6 + 0.8 * this.rand());
    }
  }

  /** Whose way is over waits, rides along, stands before a stair or is gone. */
  private settle(n: number): void {
    this.going = this.going.filter((goer) => {
      const { walk, start, waits, rides, off } = goer;
      if (rides || off === 'stands' || n <= start + rowsIn(walk) + (waits ? PHONE : 0)) return true;
      if (!waits) return false;
      const side = this.sides[waits.track];
      side.early = Math.max(0, side.early - 1);
      side.version++;
      if (off) {
        goer.off = 'stands';
        return true;
      }
      side.stands.push(waits.place);
      return false;
    });
  }

  /** With a train come those who get off here; whoever has got on leaves with it; and nobody goes through doors that are not open. */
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
    if (!train) return;
    const doors = this.inside[track].flatMap((places, door) => (places.length === INSIDE.length ? [{ door, turn: this.rand() }] : [])).sort((a, b) => a.turn - b.turn);
    // Rather one too few by a load of whole hundredths than one who stays in.
    const many = Math.min(Math.floor((train.load - 0.005) * TRAIN_FULL), AT_DOOR * doors.length);
    for (let i = 0; i < many; i++) {
      const nth = Math.floor(i / doors.length);
      // First the two places right opposite the door, then the deepest ones: whoever stands at these is in nobody's way, be it out or in.
      this.aboard(track, doors[i % doors.length]!.door, nth < 2 ? INSIDE.length - 1 - nth : nth - 2, true);
    }
  }

  /** Somebody who has come with a train, at a place in it. Unless he is `seen` there, he comes in sight when he sets out. */
  private aboard(track: Track, door: number, place: number, seen: boolean): Goer {
    const at = this.inside[track][door]![place]!;
    const goer: Goer = { who: this.somebody(), walk: still(at, at[1] > 0 ? Math.PI : 0), start: seen ? 0 : Infinity, stood: seen, rides: { track, place: door * INSIDE.length + place } };
    this.going.push(goer);
    return goer;
  }

  /** At each door of a train the deepest place where nobody stands. */
  private room(track: Track): { x: number; door: number; place: number }[] {
    return DOORS.flatMap((x, door) => {
      const place = this.inside[track][door]!.findIndex((_, i) => !this.going.some(({ rides }) => rides?.track === track && rides.place === door * INSIDE.length + i));
      return place < 0 ? [] : [{ x, door, place }];
    });
  }

  /** The places of a platform where nobody stands and to which nobody is on the way. */
  private free(track: Track): number[] {
    const taken = new Set([...this.sides[track].stands, ...this.going.flatMap(({ waits }) => (waits?.track === track ? [waits.place] : []))]);
    return Array.from({ length: this.places[track].length / 2 }, (_, place) => place).filter((place) => !taken.has(place));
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
      // The way has been found round those who stand.
      if (other.off === 'stands') continue;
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

  /** One more is there: he comes down a stair and goes to one of the first free places. */
  private come(side: Side, n: number, now: PlatformNow): void {
    const { track, shut } = side;
    const all = this.free(track);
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

  /** One less is there: who has waited gets on the train by the nearest door while that takes people. Else somebody goes up, first of those who have come with it. */
  private go(side: Side, n: number, { trains, out }: PlatformNow): void {
    const { track, stands } = side;
    const train = trains[track];
    const boards = train?.open && !train.off && stands.length > side.off;
    const queue = boards ? [] : this.going.filter(({ waits, off }) => off === 'stands' && waits!.track === track);
    if (!stands.length && !queue.length) {
      side.early++;
      return;
    }
    const goals: { x: number; door?: number; place?: number; flight?: Lanes }[] = boards
      ? this.room(track)
      : (queue.length ? UP_FROM_TRAIN : UP).filter(({ id }) => !out.has(id)).map((flight) => ({ x: flightOf(flight.id).foot[0], flight }));
    const far = ([x, z]: Spot, goal: { x: number }): number => Math.hypot(x - goal.x, boards ? DOOR_Z - Math.abs(z) : z);
    const nearest = nearestOf(queue.length ? queue.map(({ waits }) => waits!.place) : stands, (place) => Math.min(...goals.map((goal) => far(this.spot(track, place), goal))));
    const tries = side.tries++;
    const place = nearest[tries >= TRIES || !goals.length ? 0 : Math.floor(tries / 2) % nearest.length]!;
    const goer = queue.find(({ waits }) => waits!.place === place);
    const [who, home] = [goer?.who ?? this.one(track, place), this.spot(track, place)];
    const from = goer ? Math.atan2(goer.walk.rows.at(3 - ROW)!, goer.walk.rows.at(4 - ROW)!) : this.looks[track].yaw[place]!;
    const all = this.going;
    // He is not in his own way.
    if (goer) this.going = all.filter((one) => one !== goer);
    const goal = nearestOf(goals, (one) => far(home, one))[tries % Math.min(2, goals.length)];
    if (tries >= TRIES || !goal) {
      this.faded++;
      this.going.push({ who, walk: still(home, from, FADE), start: n, fades: -1 });
    } else {
      const { x, door, flight } = goal;
      const up = flight && this.up(flight, tries >> 1 & 1);
      const step = flight && !flightOf(flight.id).treads ? STEP : 1;
      const found = this.find(home, up?.to ?? [x, Math.sign(TRACK_Z[track]) * DOOR_Z]);
      if (!found) {
        this.going = all;
        return;
      }
      const first = Math.ceil((n + PHONE) / step) * step;
      const inside = up ? [up.leg] : through(x, this.inside[track][door!]![goal.place!]!);
      const walk = walkOf({ y: PLATFORM_Y, legs: [this.pace(), ...found.way, ...inside], from, start: first * ROW_S, ...(up ? {} : { to: this.rand() * 6 }), free: found.free });
      if (!this.start({ who, walk, start: n, stood: true, ...(up ? {} : { rides: { track, place: door! * INSIDE.length + goal.place! } }) }, first, step)) {
        this.going = all;
        return;
      }
    }
    if (!goer) {
      stands.splice(stands.indexOf(place), 1);
      if (!boards) side.off = Math.max(0, side.off - 1);
    }
    side.version++;
    side.shut.clear();
    side.tries = 0;
  }

  /** One more gets off: first who stands at a door, then somebody from farther inside. False when there is nobody or no place. */
  private getOff(track: Track, { out, eye }: PlatformNow): boolean {
    const rooms = this.room(track).filter(({ x }) => Math.abs(x - eye[0]) > LOOK_IN_M);
    const far = rooms[Math.floor(this.rand() * rooms.length)];
    const goer = this.going.find(({ who, waits, rides }) => who.other && rides?.track === track && !waits) ?? (far && this.aboard(track, far.door, far.place, false));
    return !!goer && this.toStair(goer, out);
  }

  /** Who gets off goes to one of the free places near the stair that is nearest to his door, rather on his side of it. False when there is none. */
  private toStair(goer: Goer, out: ReadonlySet<FacilityId>): boolean {
    const { track, place: from } = goer.rides!;
    const door = DOORS[Math.floor(from / INSIDE.length)]!;
    const { foot: [x, , z], way: [ux] } = upFrom(door, out);
    const near = nearestOf(this.free(track), (one) => {
      const [ax, az] = this.spot(track, one);
      // Between these and their neighbours nobody comes through.
      return Math.hypot(ax - x + ux * QUEUE_M, az - z) + Math.abs(ax - door) / 2 + (one < CROWD_FULL ? 0 : 1000);
    });
    const place = near[Math.floor(this.rand() * Math.min(CHOICE, near.length))];
    if (place !== undefined) Object.assign(goer, { waits: { track, place }, off: 'goes' });
    return place !== undefined;
  }

  /** Who gets off sets out once he finds a way; until then he looks for one to another place each time. */
  private getOut(goer: Goer, n: number, { out }: PlatformNow): void {
    const { who, walk: { rows }, stood, rides, waits } = goer;
    this.going = this.going.filter((one) => one !== goer);
    const door = DOORS[Math.floor(rides!.place / INSIDE.length)]!;
    const home = this.spot(waits!.track, waits!.place);
    const found = this.find(home, [door, Math.sign(rows[2]!) * DOOR_Z]);
    const { foot: [x, , z] } = upFrom(home[0], out);
    const legs = found && [this.pace(), ...through(door, [rows[0]!, rows[2]!]).reverse(), ...found.way.reverse()];
    const walk = legs && walkOf({ y: PLATFORM_Y, legs, from: Math.atan2(rows[3]!, rows[4]!), to: Math.atan2(x - home[0], z - home[1]) + this.rand() - 0.5, free: found.free });
    const near = walk && walk.takes < Math.hypot(home[0] - rows[0]!, home[1] - rows[2]!) / PACE + ROUND_S;
    if (near && this.start({ who, walk, start: n, ...(stood ? { stood } : {}), waits: waits!, off: 'goes' }, n + 1 + Math.floor(6 * this.rand()))) return;
    this.going.push(goer);
    this.toStair(goer, out);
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
