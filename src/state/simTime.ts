import type { Snapshot, Track } from '../contracts/types';

export const DAY_S = 86_400;
/** Before 05:00 the station is closed (simulator `internal/simtime` `DayStart`). */
export const OPENS_S = 5 * 3600;
/** Dwell between arrival and departure: `assumption`, simulator `internal/config/assumptions.json` `dwell_s`. */
export const DWELL_S = 420;
/** So near a train is worth waiting for. */
const SOON_S = 120;
/** A bigger step than this between two messages is a jump, not a running clock (or a short connection gap). */
const JUMP_S = 15 * 60;

export function seconds(t: string): number {
  const [h = 0, m = 0, s = 0] = t.split(':').map(Number);
  return h * 3600 + m * 60 + s;
}

/** `t` on the running time line of `now`, which counts on past midnight: the occurrence closest to it. */
export function near(t: string, now: number): number {
  const s = seconds(t);
  return s + DAY_S * Math.round((now - s) / DAY_S);
}

/** `t` on that line as a time that has been: its last occurrence up to `now`, also when that is more than twelve hours ago. */
export function ago(t: string, now: number): number {
  const at = near(t, now);
  return at > now ? at - DAY_S : at;
}

export const WIB_S = 7 * 3600;

/** The clock of the HUD in Unix seconds. It has no date: the day is the one nearest to when the message was made. */
export function unixTime({ sim_time, emitted_at }: Pick<Snapshot, 'sim_time' | 'emitted_at'>): number {
  return near(sim_time, Date.parse(emitted_at) / 1000 + WIB_S) - WIB_S;
}

/** The day of the year of that clock, 1 January is 1: what a recording or a demo shows has the day on which it was made. */
export function dayOfYear(s: Pick<Snapshot, 'sim_time' | 'emitted_at'>): number {
  const at = new Date((unixTime(s) + WIB_S) * 1000);
  return Math.floor(at.getTime() / 1000 / DAY_S) - Date.UTC(at.getUTCFullYear(), 0, 0) / 1000 / DAY_S;
}

/**
 * The simulator built the day anew: a jump either way, the recording looping, another day type, the return to real time.
 * Midnight is none of these, even when it changes the day type.
 */
export function rebuilt(prev: Pick<Snapshot, 'sim_time' | 'clock'>, next: Pick<Snapshot, 'sim_time' | 'clock'>): boolean {
  const diff = seconds(next.sim_time) - seconds(prev.sim_time);
  const step = (diff + DAY_S) % DAY_S;
  return step > JUMP_S || (diff >= 0 && next.clock.day_type !== prev.clock.day_type) || (next.clock.mode === 'realtime' && prev.clock.mode !== 'realtime');
}

/** Outside operating hours: no trains and no next departure on any platform (contracts README "Clock modes"). */
export function isClosed(s: Snapshot): boolean {
  return s.trains.length === 0 && s.platforms.length > 0 && s.platforms.every((p) => !p.next_departure);
}

/** The next train and when it opens its doors, `DWELL_S` before it leaves; null while one stands at a platform or comes within two minutes, and when the station is closed. */
export function nextTrain(s: Pick<Snapshot, 'sim_time' | 'platforms'>): { track: Track; at: number } | null {
  const now = seconds(s.sim_time);
  const [first] = s.platforms
    .flatMap(({ track, next_departure: leaves }) => (leaves ? { track, at: near(leaves, now) - DWELL_S } : []))
    .sort((a, b) => a.at - b.at);
  return first && first.at > now + SOON_S ? first : null;
}

/** Worth seeing as it is: the morning peak of a weekday, or an incident. Everything else is quiet; the simulated evening most of all. */
export function isBusy(s: Pick<Snapshot, 'sim_time' | 'clock' | 'incidents'>): boolean {
  return (s.clock.day_type === 'weekday' && s.sim_time >= '07:00:00' && s.sim_time < '09:00:00') || s.incidents.some((i) => !i.cleared_at);
}
