import { Vector2 } from 'three';
import { ISLAND as ROUND } from './fountain';
import street from './street.json';
import { busLaneAt, DIVIDER, ISLAND, kerbAt, medianAt, ROAD } from './thamrin';
import { corners } from './worldGeometry';

const inside = (x: number, z: number, ring: readonly { x: number; y: number }[]): boolean =>
  ring.reduce((odd, a, i) => {
    const b = ring[(i + 1) % ring.length]!;
    return a.y > -z !== b.y > -z && x < ((b.x - a.x) * (-z - a.y)) / (b.y - a.y) + a.x ? !odd : odd;
  }, false);
const roads = [...street.road, ...street.busway].map((rings) => rings.map(corners));
const islands = [ISLAND, DIVIDER].map((line) => line.map(([x, z]) => new Vector2(x, -z)));

/** For tests: whether a point lies on the roads of the map and the model, of the street over the station in the right lanes. */
export function onRoad(x: number, z: number, bus: boolean): boolean {
  // The road of the map goes on under the edge of the round island, which is drawn over it.
  if (Math.hypot(x - ROUND.x, z - ROUND.z) < ROUND.r || islands.some((line) => inside(x, z, line))) return false;
  if (x < ROAD.x[0] || x > ROAD.x[1]) return roads.some(([outline, ...holes]) => inside(x, z, outline!) && !holes.some((hole) => inside(x, z, hole)));
  const side = z < 0 ? -1 : 1;
  const [median, lane, kerb] = [medianAt(side, x), busLaneAt(side, x), kerbAt(side, x)].map(Math.abs) as [number, number, number];
  return bus ? Math.abs(z) > median && Math.abs(z) < lane : Math.abs(z) > lane && Math.abs(z) < kerb;
}
