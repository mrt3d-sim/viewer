import type { Snapshot } from '../contracts/types';

const DAY_S = 86_400;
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

export const WIB_S = 7 * 3600;

/** The clock of the HUD in Unix seconds. It has no date: the day is the one nearest to when the message was made. */
export function unixTime({ sim_time, emitted_at }: Pick<Snapshot, 'sim_time' | 'emitted_at'>): number {
  return near(sim_time, Date.parse(emitted_at) / 1000 + WIB_S) - WIB_S;
}

/** The clock left the old run (a jump either way, the recording looping, the return to real time); midnight is no jump. */
export function rebuilt(prev: Pick<Snapshot, 'sim_time' | 'clock'>, next: Pick<Snapshot, 'sim_time' | 'clock'>): boolean {
  const step = (seconds(next.sim_time) - seconds(prev.sim_time) + DAY_S) % DAY_S;
  return step > JUMP_S || (next.clock.mode === 'realtime' && prev.clock.mode !== 'realtime');
}

/** Outside operating hours: no trains and no next departure on any platform (contracts README "Clock modes"). */
export function isClosed(s: Snapshot): boolean {
  return s.trains.length === 0 && s.platforms.length > 0 && s.platforms.every((p) => !p.next_departure);
}

const GONE: readonly string[] = ['departing', 'departed'];

/** When the next train leaves; null while one stands at the platform or comes in (the simulator shows it 160 s before its doors open), and when the station is closed. */
export function nextLeaves(s: Pick<Snapshot, 'sim_time' | 'trains' | 'platforms'>): string | null {
  if (s.trains.some((t) => !GONE.includes(t.state))) return null;
  const now = seconds(s.sim_time);
  const times = s.platforms.flatMap((p) => p.next_departure ?? []);
  return times.sort((a, b) => near(a, now) - near(b, now))[0] ?? null;
}

/** Worth seeing as it is: the morning peak of a weekday, or an incident. Everything else is quiet; the simulated evening most of all. */
export function isBusy(s: Pick<Snapshot, 'sim_time' | 'clock' | 'incidents'>): boolean {
  return (s.clock.day_type === 'weekday' && s.sim_time >= '07:00:00' && s.sim_time < '09:00:00') || s.incidents.some((i) => !i.cleared_at);
}
