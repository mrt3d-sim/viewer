import type { Vector3 } from 'three';
import type { FacilityId, Platform } from '../contracts/types';
import { cutawayActive, cutPlane, drawnOn } from '../scene/cutaway';
import { PLATFORM_HEIGHT, type Track } from '../scene/layout';
import { asTrack } from '../trains/trackMath';
import { trainDoorsOpen } from '../trains/doors';
import { trainsNow } from '../trains/Trains';
import type { RoadNow } from '../world/carFree';
import { CHANGE_MS, crowdMarkerCount, platformCrowd } from './crowdMath';
import { CUT_M } from './journeys';
import { shareOf } from './passers';
import { PER_HEAD, PlatformLife, TOP, type TrainNow } from './platformLife';
import { IN_ROW, standing } from './standing';

const TRACKS: readonly Track[] = [1, 2];
/** Every so many seconds somebody walks along behind those who wait, in the rush hours (`assumption`), and he takes no longer than this. */
const [ALONG_S, TAKES_S] = [12, 120];
/** So long without a picture, and nobody saw what happened meanwhile. */
const GAP_S = 2;
/** So many minutes of the simulation from one picture to the next are more than people can walk after: messages were missing, or the clock was set on a little. */
const SKIP_MIN = 0.25;
/** So many looks for a way in a second at least, however seldom a picture comes: nobody may be missing for long. */
const LOOKS = 10;
/** Whoever is under way when the clock begins to run faster than people walk is gone in this time. */
const GO_S = 0.6;
/** Before a height on the stairs whoever goes there fades over so many metres. It moves so many metres a second when the eye comes to another floor. */
export const FADE_M = 0.9;
const TOP_MPS = 6;
/** Seen from the platform nobody fades on a stair: the ceiling hides where they come from. */
const WHOLE = TOP + FADE_M;
/** So tall somebody is at most: a flat cut slices nobody. */
export const TALL_M = 1.9;

/** When those of the platforms come and go on foot, and what of the stairs belongs to them: over that walk those of the hall (`journeys.ts`). */
export class Platforms {
  readonly life: PlatformLife;
  /** How much of those who are under way one sees, 0 to 1; and from this height on nothing. */
  there = 0;
  top = WHOLE;
  private live = false;
  private last = NaN;
  private minute = NaN;
  private counts: Record<Track, number> = { 1: 0, 2: 0 };
  /** So many of them wait for a train. */
  private wait: Record<Track, number> = { 1: 0, 2: 0 };
  /** The second of the last change of these. */
  private since = NaN;
  private seen: Record<Track, number> = { 1: NaN, 2: NaN };

  /** `light`: for a phone. */
  constructor(private readonly light: boolean) {
    const [one, two] = TRACKS.map(platformCrowd) as [ReturnType<typeof platformCrowd>, ReturnType<typeof platformCrowd>];
    this.life = new PlatformLife({ 1: one.slots, 2: two.slots }, { 1: one.look, 2: two.look });
  }

  /** `seconds`: of the page, null for people who ask for less motion: then, and while the clock runs fast, people come and go where they stand. */
  update(seconds: number | null, { minute, fast, jump }: RoadNow, shut: boolean, out: ReadonlySet<FacilityId>, platforms: readonly Platform[], eye: Vector3): void {
    const now = seconds ?? NaN;
    const passed = now - this.last;
    this.last = now;
    const skips = jump || Math.abs(minute - this.minute) > SKIP_MIN;
    this.minute = minute;
    const counts = { 1: 0, 2: 0 };
    for (const platform of platforms) {
      const track = asTrack(platform.track);
      if (!track) continue;
      counts[track] = crowdMarkerCount(platform);
      this.wait[track] = Math.round(platform.waiting * PER_HEAD);
    }
    if (Number.isNaN(this.since) || TRACKS.some((track) => counts[track] !== this.counts[track])) this.since = now;
    this.counts = counts;

    const open = cutawayActive();
    const goal = eye.y > PLATFORM_HEIGHT || open ? Math.min(CUT_M - 0.65, cutPlane.constant - TALL_M) : WHOLE;
    const step = passed < GAP_S ? TOP_MPS * passed : Infinity;
    this.top += Math.min(step, Math.max(-step, goal - this.top));

    const drawn = seconds !== null && drawnOn(['platform']);
    const may = drawn && !fast && !shut;
    if (!may) {
      if (this.live) for (const track of TRACKS) standing[track] = { order: standing[track].order, many: null };
      this.live = false;
      this.there = drawn ? Math.max(0, this.there - passed / GO_S) || 0 : 0;
      if (!this.there) this.life.going = [];
      return;
    }
    // Nobody is under way any more, and nobody comes or goes softly just now.
    if (!this.live) {
      if (this.there || now - this.since < CHANGE_MS / 1000) {
        this.there = Math.max(0, this.there - passed / GO_S) || 0;
        return;
      }
      this.live = true;
      this.there = 1;
      this.place(standing);
    } else if (skips || !(passed < GAP_S)) this.place({ 1: IN_ROW, 2: IN_ROW });
    const [trains, every] = [{ 1: trainAt(1), 2: trainAt(2) }, ALONG_S / shareOf(minute, TAKES_S, this.light)];
    for (let i = 0; i < (passed < GAP_S ? Math.max(1, passed * LOOKS) : 1); i++) this.life.update(now, { counts, trains, out, every, eye: [eye.x, eye.y, eye.z], top: this.top });
    this.tell();
  }

  /** Everybody stands there at once. Who does not wait for the train whose doors are open has come with it. */
  private place(places: typeof standing): void {
    const off = (track: Track): number => (trainDoorsOpen(trainsNow[track]?.state ?? 'departed') ? Math.max(0, this.counts[track] - this.wait[track]) : 0);
    this.life.reset({ 1: places[1].order.slice(0, this.counts[1]), 2: places[2].order.slice(0, this.counts[2]) }, { 1: off(1), 2: off(2) });
    this.tell();
  }

  private tell(): void {
    for (const track of TRACKS) {
      const { version, stands } = this.life.sides[track];
      if (version === this.seen[track]) continue;
      this.seen[track] = version;
      const taken = new Set([...stands, ...this.life.going.flatMap(({ waits, off }) => (off === 'stands' && waits!.track === track ? [waits!.place] : []))]);
      standing[track] = { order: [...taken, ...IN_ROW.order.filter((place) => !taken.has(place))], many: stands.length, others: taken.size - stands.length };
    }
  }

  dispose(): void {
    for (const track of TRACKS) standing[track] = IN_ROW;
  }
}

const trainAt = (track: Track): TrainNow | null => {
  const train = trainsNow[track];
  // Once it takes people, those have come from here.
  return train && { id: train.id, open: train.open === 1, off: train.state === 'doors_open', load: train.state === 'boarding' ? 0 : train.load };
};
