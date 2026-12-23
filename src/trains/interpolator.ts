import type { Train } from '../contracts/types';
import type { Track } from '../scene/layout';
import { asTrack, trainCentreX } from './trackMath';

const ALPHA = 0.3;
const MIN_WINDOW_MS = 16;
const MAX_WINDOW_MS = 1500;
const INITIAL_WINDOW_MS = 1000;
const SNAP_DISTANCE_M = 50;

interface Segment {
  track: Track;
  fromX: number;
  toX: number;
  start: number;
  duration: number;
}

export interface TrainSample {
  x: number;
  /** Where the last message has it: there it stands still. */
  toX: number;
  track: Track;
}

const warnedTracks = new Set<number>();

function xAt(s: Segment, nowMs: number): number {
  if (nowMs >= s.start + s.duration) return s.toX;
  const f = Math.max(0, (nowMs - s.start) / s.duration);
  return s.fromX + (s.toX - s.fromX) * f;
}

/** Linear segments from the displayed x to each new target over an adaptive window (VIEW-03). */
export class TrainInterpolator {
  private segments = new Map<string, Segment>();
  private lastChangeAt: number | null = null;
  private window = INITIAL_WINDOW_MS;

  /** EMA (α 0.3) of the gaps between updates that move or add/remove a train, clamped [16, 1500] ms. */
  get windowMs(): number {
    return this.window;
  }

  update(trains: readonly Train[], nowMs: number, paused: boolean): void {
    const targets = new Map<string, { x: number; track: Track }>();
    for (const t of trains) {
      const track = asTrack(t.track);
      if (track === null) {
        if (!warnedTracks.has(t.track)) {
          warnedTracks.add(t.track);
          console.warn(`[viewer] ignoring train ${t.id} on unknown track ${t.track}`);
        }
        continue;
      }
      targets.set(t.id, { x: trainCentreX(t.position_m), track });
    }

    let changed = targets.size !== this.segments.size;
    for (const [id, target] of targets) {
      const s = this.segments.get(id);
      if (!s || s.toX !== target.x || s.track !== target.track) changed = true;
    }
    if (changed) {
      if (this.lastChangeAt !== null) {
        const gap = Math.min(MAX_WINDOW_MS, Math.max(MIN_WINDOW_MS, nowMs - this.lastChangeAt));
        this.window = ALPHA * gap + (1 - ALPHA) * this.window;
      }
      this.lastChangeAt = nowMs;
    }

    const next = new Map<string, Segment>();
    for (const [id, target] of targets) {
      const s = this.segments.get(id);
      const snap = (): Segment => ({ track: target.track, fromX: target.x, toX: target.x, start: nowMs, duration: 0 });
      if (!s || paused || s.track !== target.track) {
        next.set(id, snap());
        continue;
      }
      if (s.toX === target.x) {
        next.set(id, s);
        continue;
      }
      const displayed = xAt(s, nowMs);
      next.set(
        id,
        Math.abs(target.x - displayed) > SNAP_DISTANCE_M
          ? snap()
          : { track: target.track, fromX: displayed, toX: target.x, start: nowMs, duration: this.window },
      );
    }
    this.segments = next;
  }

  sample(nowMs: number): Map<string, TrainSample> {
    const out = new Map<string, TrainSample>();
    for (const [id, s] of this.segments) out.set(id, { x: xAt(s, nowMs), toX: s.toX, track: s.track });
    return out;
  }
}
