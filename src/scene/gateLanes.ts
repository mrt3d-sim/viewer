import { MathUtils } from 'three';
import { FACILITY_LAYOUT, gateCabinets, type GateId } from './layout';

/** The lanes between the cabinets of both gate lines, named as in `stationObstacles.ts`: `GATE-1 0` is the one with the lowest z. `line`: the x at which the flaps close it; `z`: its middle. */
export const GATE_LANES: readonly { gate: GateId; name: string; line: number; z: number }[] = (['GATE-1', 'GATE-2'] as const).flatMap((gate) => {
  const row = gateCabinets(gate).map(({ position }) => position.z);
  const pitch = row[1]! - row[0]!;
  return row.slice(1).flatMap((z, i) => (z - row[i]! < 1.5 * pitch ? [z - pitch / 2] : [])).map((z, n) => ({ gate, name: `${gate} ${n}`, line: FACILITY_LAYOUT[gate].position[0], z }));
});

/** How far each lane stands open, 0 to 1. Those who walk open them, in each frame anew (`Walkers.tsx`), and `Gates.tsx` draws it. */
export const openLanes = new Map<string, number>();

/** So many metres before the flaps one is when they begin to open, and when they are open; so many behind them when they begin to close, and when they are closed. */
const [BEGIN, OPEN, PAST, CLOSED] = [1.6, 1, 0.5, 1.1];

/** Somebody is at a place in the hall and looks along +X (1), along −X (−1), or more to the side: the gate he goes to opens for him. */
export function openFor(x: number, z: number, way: number, lanes = openLanes): void {
  if (Math.abs(way) < 0.5) return;
  for (const { name, line, z: middle } of GATE_LANES) {
    const before = (line - x) * Math.sign(way);
    if (Math.abs(z - middle) > 0.3 || before > BEGIN || before < -CLOSED) continue;
    const open = MathUtils.clamp(Math.min((BEGIN - before) / (BEGIN - OPEN), (before + CLOSED) / (CLOSED - PAST)), 0, 1);
    lanes.set(name, Math.max(open, lanes.get(name) ?? 0));
  }
}
