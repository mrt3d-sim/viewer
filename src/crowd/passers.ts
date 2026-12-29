import { MathUtils } from 'three';
import type { FacilityId } from '../contracts/types';
import { shareAt, type RoadNow } from '../world/carFree';
import { Turns } from '../world/traffic';
import type { Journey } from './journeys';
import type { Walk } from './walk';

/** Minutes of the day. The last train leaves at 23:31:30, and a minute later the station is closed (timetable of the simulator): by then everybody is where nobody sees him. */
const HOURS = { from: 5 * 60, until: 23 * 60 + 32 } as const;
/** Minute of the day, and the share of the places in the timetable that are taken (`assumption`): all of them in the two rush hours. */
const SHARE = [[HOURS.from, 0.25], [6 * 60, 0.6], [7 * 60, 1], [9 * 60, 1], [10 * 60, 0.6], [16 * 60, 0.7], [17 * 60, 1], [19 * 60 + 30, 1], [21 * 60, 0.5], [HOURS.until, 0.2]] as const;
/** A phone takes so many of them. */
const LIGHT = 0.5;
/** Of all who could set out at a minute of the day to walk for so many seconds so many do, 0 to 1. `light`: on a phone. */
export const shareOf = (minute: number, takes: number, light: boolean): number =>
  minute >= HOURS.from && minute + takes / 60 < HOURS.until ? shareAt(SHARE, minute) * (light ? LIGHT : 1) : 0;
/** Who comes or goes before one's eyes does so in this time: when the clock runs faster than people walk, and when the station closes early. */
const GROW_S = 0.6;
/** A moment for people who ask for less motion. */
const STILL_S = 1000;

export interface Timed extends Walk, Pick<Journey, 'every' | 'first' | 'needs'> {}

export interface Passer {
  /** Which way, and the how manyth on it. */
  way: number;
  n: number;
  /** The same for everybody of one place in the timetable, one after the other. */
  slot: number;
  /** Seconds since one set out. */
  since: number;
  /** 0 to 1. */
  there: number;
}

/**
 * Who of the timetable is under way. Where somebody is follows from the time alone; whether he is there is decided when he sets out, and then he walks to the end of his way.
 * `seconds`: of the page; null for people who ask for less motion.
 */
export class Passers {
  readonly now: Passer[] = [];
  private readonly ways: readonly Timed[];
  private readonly light: boolean;
  /** Of each way: so many are on it at once, and the first of their slots. */
  private readonly rooms: { many: number; first: number }[] = [];
  private readonly turns: Turns;
  /** One for each slot, used again and again. */
  private readonly all: Passer[] = [];
  private last = NaN;

  constructor(ways: readonly Timed[], light: boolean) {
    this.ways = ways;
    this.light = light;
    ways.forEach(({ takes, every }, way) => {
      const many = Math.ceil(takes / every) + 1;
      this.rooms.push({ many, first: this.all.length });
      for (let i = 0; i < many; i++) this.all.push({ way, n: 0, slot: this.all.length, since: 0, there: 0 });
    });
    this.turns = new Turns(this.all.length);
  }

  get slots(): number {
    return this.all.length;
  }

  update(seconds: number | null, { minute, fast, jump }: RoadNow, shut: boolean, out: ReadonlySet<FacilityId>): void {
    const now = seconds ?? STILL_S;
    const atOnce = jump || seconds === null || Number.isNaN(this.last);
    const placed = atOnce || fast;
    const step = atOnce ? 1 : MathUtils.clamp((now - this.last) / GROW_S, 0, 1);
    this.last = now;
    this.now.length = 0;
    this.ways.forEach(({ takes, every, first, needs }, way) => {
      const { many, first: room } = this.rooms[way]!;
      const latest = Math.floor((now - first) / every);
      for (let n = latest; n > latest - many; n--) {
        const slot = room + MathUtils.euclideanModulo(n, many);
        const one = this.all[slot]!;
        const since = now - first - n * every;
        if (since >= takes) {
          one.there = 0;
          continue;
        }
        const from = fast ? minute : minute - since / 60;
        // Neighbours have very different numbers, so that a few of them are everywhere and not all in one place.
        const rank = MathUtils.euclideanModulo(n * 0.618034 + way * 0.37, 1);
        const there = this.turns.there(slot, n, rank < shareOf(from, fast ? 0 : takes, this.light) && !needs.some((id) => out.has(id)), placed) && !shut;
        one.there = MathUtils.clamp(one.there + (there ? (fast ? step : 1) : -step), 0, 1);
        one.n = n;
        one.since = since;
        if (one.there) this.now.push(one);
      }
    });
  }
}
