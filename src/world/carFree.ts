import type { Snapshot } from '../contracts/types';
import { minuteOf } from '../scene/timeOfDay';
import { unixTime, WIB_S } from '../state/simTime';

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

/** Minute of the day, and the share of all people who are there (`assumption`). */
const CROWD = [[CAR_FREE.from, 0.2], [6 * 60 + 30, 1], [9 * 60, 1], [CAR_FREE.until, 0.2]] as const;

/** From 0 to 1; nobody walks on the road when it is open. */
export function crowdedness(minute: number): number {
  if (minute < CAR_FREE.from || minute >= CAR_FREE.until) return 0;
  const i = CROWD.findIndex(([to], n) => n > 0 && minute <= to);
  const [[a, from], [b, to]] = [CROWD[i - 1]!, CROWD[i]!];
  return from + ((minute - a) / (b - a)) * (to - from);
}
