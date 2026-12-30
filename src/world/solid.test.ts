import { Matrix4, Quaternion, Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import { askew, SHINE, Solid, tone } from './solid';

/** Of each corner: how far it lies from the beginning of its flat side, how wide and high that is. */
function sides(s: Solid): { at: Vector3; normal: Vector3; wide: number; high: number }[] {
  const { position, normal, side } = s.geometry().attributes;
  return Array.from({ length: position!.count }, (_, i) => ({
    at: new Vector3().fromBufferAttribute(position!, i),
    normal: new Vector3().fromBufferAttribute(normal!, i),
    wide: side!.getX(i),
    high: side!.getY(i),
  }));
}

describe('the parts of a street', () => {
  it('a corner knows how wide and how high its flat side is, and at which end of it it lies', () => {
    const size = new Vector3(3, 0.5, 1);
    const box = sides(new Solid().box([0, 0, 0], [size.x, size.y, size.z], '#888'));
    expect(box).toHaveLength(24);
    for (let i = 0; i < 24; i += 4) {
      const four = box.slice(i, i + 4);
      const across = (much: 'wide' | 'high'): number => {
        const mean = (sign: number): Vector3 => four.filter((c) => Math.sign(c[much]) === sign).reduce((sum, c) => sum.add(c.at), new Vector3()).divideScalar(2);
        return mean(1).distanceTo(mean(-1));
      };
      for (const much of ['wide', 'high'] as const) expect(across(much), `${much} of the side to ${four[0]!.normal.toArray()}`).toBeCloseTo(Math.abs(four[0]![much]), 3);
    }
  });

  it('a piece of a curve has edges only on its long sides', () => {
    const [a, b, c, d] = [[0, 0, 0], [2, 0, 0], [2, 1, 0], [0, 1, 0]] as const;
    expect(sides(new Solid().piece(a, b, c, d, '#888')).map(({ wide, high }) => [wide, Math.abs(high)])).toEqual(Array(4).fill([0, 1]));
    expect(sides(new Solid().quad(a, b, c, d, '#888')).map(({ wide, high }) => [Math.abs(wide), Math.abs(high)])).toEqual(Array(4).fill([2, 1]));
  });

  it('a wall of a block measures its height upwards, as that of a box does, so that rain runs down from its upper edge', () => {
    const walls = sides(new Solid().block([[0, 2, 1], [5, 2, 1], [5, 2, 0], [0, 2, 0]], 0, '#888')).slice(4);
    expect(walls).toHaveLength(16);
    for (const { at, high } of walls) expect(high).toBe(at.y > 1 ? 2 : -2);
  });

  it('no two of a row stand alike, and none is more than 1.5 cm, 0.7 degrees and 6 % off', () => {
    const [at, turn, size] = [new Vector3(), new Quaternion(), new Vector3()];
    const off = Array.from({ length: 400 }, (_, n) => {
      askew(new Matrix4().makeTranslation(7, 0, -3), n).decompose(at, turn, size);
      return [Math.hypot(at.x - 7, at.z + 3), at.y, (2 * Math.acos(Math.min(1, Math.abs(turn.w))) * 180) / Math.PI, tone(n) - 1] as const;
    });
    const most = (k: 0 | 1 | 2 | 3): number => Math.max(...off.map((o) => Math.abs(o[k])));
    expect([most(0) <= 0.015, most(1) <= 0.015, most(2) <= 0.7, most(3) <= 0.06]).toEqual([true, true, true, true]);
    expect([most(0) > 0.01, most(1) > 0.01, most(2) > 0.4, most(3) > 0.05]).toEqual([true, true, true, true]);
    expect(Math.max(...off.map((o) => o[1])), 'none floats').toBeLessThanOrEqual(0);
    expect(new Set(off.map((o) => o.join())).size).toBe(400);
  });

  it('what is put in its place as the n-th has a tint of its own, and still shines as it did', () => {
    const colors = (n?: number): number[] => {
      const { color } = new Solid().put(new Solid().box([0, 0, 0], [1, 1, 1], '#808080', SHINE.steel), [0, 0, 0], 0, n).geometry().attributes;
      return [color!.getX(0), color!.getW(0)];
    };
    const [plain, shine] = colors() as [number, number];
    expect(shine).toBe(1 + SHINE.steel);
    for (const n of [3, 10, 17]) {
      expect(colors(n)[0]! / plain).toBeCloseTo(tone(n), 4);
      expect(colors(n)[1]).toBe(shine);
    }
  });
});
