import { inRect, type Rect } from '../scene/layout';
import { PER_M } from './drawnCells';
import { type Height, type Obstacle, type Obstacles, type Spot } from './obstacles';

const heightAt = (height: Height, [x, z]: Spot): number => (typeof height === 'number' ? height : height(x, z));

/** Along its outline, every 25 cm. */
function outline({ at, r }: Obstacle): Spot[] {
  if (r) return Array.from({ length: 12 }, (_, i) => [at[0]![0] + Math.cos((i * Math.PI) / 6) * r, at[0]![1] + Math.sin((i * Math.PI) / 6) * r]);
  return at.flatMap(([ax, az], i) => {
    const [bx, bz] = at[(i + 1) % at.length]!;
    const many = Math.max(1, Math.ceil(Math.hypot(bx - ax, bz - az) / 0.25));
    return Array.from({ length: many }, (_, n): Spot => [ax + ((bx - ax) * n) / many, az + ((bz - az) * n) / many]);
  });
}

/** Where something of `list` claims to be in the way of a body that can stand beside it, and nothing shows within 35 cm. `floorAt`: NaN where nobody comes; `drawnOver`: the fields in which something shows over a floor of that height, as "x z". */
export function unseen(all: Obstacles, list: readonly Obstacle[], floorAt: (x: number, z: number) => number, drawnOver: (y: number) => { has(field: string): boolean }, within?: Rect): string[] {
  const shows = ([x, z]: Spot, y: number): boolean => {
    const drawn = drawnOver(y);
    const [i, k] = [Math.floor(x * PER_M), Math.floor(z * PER_M)];
    for (let a = -3; a <= 3; a++) for (let b = -3; b <= 3; b++) if (drawn.has(`${i + a} ${k + b}`)) return true;
    return false;
  };
  const claimed = (one: Obstacle, at: Spot): boolean =>
    ([[0.3, 0], [-0.3, 0], [0, 0.3], [0, -0.3]] as const).some(([dx, dz]) => {
      const [x, z] = [at[0] + dx, at[1] + dz];
      const y = floorAt(x, z);
      return heightAt(one.high, at) > y + 0.3 && heightAt(one.low, at) < y + 1.8 && !all.inTheWay(x, y, z, { r: 0.05, tall: 1.8 }) && !shows(at, y);
    });
  return list.flatMap((one) =>
    outline(one)
      .filter((at) => (!within || inRect(within, ...at)) && claimed(one, at))
      .map(([x, z]) => `${one.name} ${x.toFixed(2)} ${z.toFixed(2)}`),
  );
}
