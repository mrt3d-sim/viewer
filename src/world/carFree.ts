import type { Snapshot } from '../contracts/types';
import { minuteOf } from '../scene/timeOfDay';
import { rebuilt, seconds, unixTime, WIB_S } from '../state/simTime';

/**
 * Every Sunday Jalan Sudirman-Thamrin with the roundabout is closed to cars and motorcycles; the buses go on. In minutes of the day.
 * The hours since 7 June 2026: https://rri.co.id/nasional/2474707/jam-cfd-jakarta-berubah-catat-jadwal-terbaru-hbkb-per-7-juni-2026
 */
export const CAR_FREE = { from: 5 * 60 + 30, until: 10 * 60 } as const;

/** Whether the road is closed now. In real time the date tells: a Saturday has the same day type and no car-free day. A demo and a recording have no date, there a weekend counts as Sunday. */
export function carFreeAt(s: Pick<Snapshot, 'sim_time' | 'emitted_at' | 'clock'>): boolean {
  const minute = minuteOf(s.sim_time)!;
  if (minute < CAR_FREE.from || minute >= CAR_FREE.until) return false;
  return s.clock.mode === 'realtime' ? new Date((unixTime(s) + WIB_S) * 1000).getUTCDay() === 0 : s.clock.day_type === 'weekend_holiday';
}

/** What the clock says about the road. */
export interface RoadNow {
  closed: boolean;
  /** Minutes of the day. */
  minute: number;
  /** The clock runs faster than people walk. */
  fast: boolean;
  /** It has just gone to another hour or day, or this is the first look: nobody saw how things came to be as they are. */
  jump: boolean;
}

/** `before`: the snapshot of the last look. */
export function roadNow(s: Pick<Snapshot, 'sim_time' | 'emitted_at' | 'clock'> | undefined, before: typeof s): RoadNow {
  if (!s) return { closed: false, minute: 720, fast: false, jump: true };
  return {
    closed: carFreeAt(s),
    minute: seconds(s.sim_time) / 60,
    fast: s.clock.multiplier > 1,
    jump: !before || (before !== s && (rebuilt(before, s) || before.clock.mode !== s.clock.mode || before.clock.day_type !== s.clock.day_type)),
  };
}

/** Minute of the day, and the share of all people who are there (`assumption`). */
const CROWD = [[CAR_FREE.from, 0.2], [6 * 60 + 30, 1], [9 * 60, 1], [CAR_FREE.until, 0.2]] as const;

/** Between the entries of such a table, whose first minute has come; after the last one it stays as it is. */
export function shareAt(table: readonly (readonly [minute: number, share: number])[], minute: number): number {
  const i = table.findIndex(([to], n) => n > 0 && minute <= to);
  if (i < 0) return table.at(-1)![1];
  const [[a, from], [b, to]] = [table[i - 1]!, table[i]!];
  return from + ((minute - a) / (b - a)) * (to - from);
}

/** From 0 to 1; nobody walks on the road when it is open. */
export function crowdedness(minute: number): number {
  return minute < CAR_FREE.from || minute >= CAR_FREE.until ? 0 : shareAt(CROWD, minute);
}
