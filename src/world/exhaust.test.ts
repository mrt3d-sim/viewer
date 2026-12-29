import { describe, expect, it } from 'vitest';
import { Exhaust, PUFFS, type Pipe } from './exhaust';
import type { Spot } from './people';

const LIFE_S = 1.7;
const PIPE: Pipe = { at: [-2, 0.3, 0.5], share: 1, thick: 0.5, pale: 0.6, life: LIFE_S };
/** Along x at 10 m/s, with its lane at z = 5 times its number. */
const drives = (i: number, speed = 10) => (seconds: number): { spot: Spot; size: number } => ({ spot: { x: seconds * speed, y: 0.2, z: i * 5, dx: 1, dz: 0 }, size: 1 });
/** The puffs of a vehicle that are still there: where and when each was born, how far its vehicle goes until the next one, and how thick it is. */
const trail = (smoke: Exhaust, i: number, seconds: number): { x: number; y: number; z: number; age: number; step: number; thick: number }[] => {
  const { born, way } = smoke.mesh.geometry.attributes;
  return Array.from({ length: PUFFS }, (_, k) => i * PUFFS + k)
    .map((n) => ({ x: born!.getX(n), y: born!.getY(n), z: born!.getZ(n), age: seconds - born!.getW(n), step: way!.getZ(n), thick: way!.getW(n) }))
    .filter(({ age, thick }) => thick > 0 && age >= 0 && age < LIFE_S)
    .sort((a, b) => a.age - b.age);
};

describe('the smoke behind the traffic', () => {
  it('is blown out where the pipe is, and stays there', () => {
    const smoke = new Exhaust('smoke', 1, PIPE);
    smoke.follow(0, 100, drives(0));
    const first = trail(smoke, 0, 100);
    expect(first).toHaveLength(PUFFS);
    for (const { x, y, z, age, step } of first) {
      expect(x).toBeCloseTo((100 - age) * 10 - 2, 2);
      expect([y, z]).toEqual([expect.closeTo(0.5, 4), expect.closeTo(0.5, 4)]);
      expect(step).toBeCloseTo((LIFE_S / PUFFS) * 10, 2);
    }
    // One picture after the other, as the page asks.
    for (let s = 100; s <= 100.5; s += 1 / 60) smoke.follow(0, s, drives(0));
    const later = trail(smoke, 0, 100.5);
    expect(later).toHaveLength(PUFFS);
    const kept = later.filter(({ age }) => age > 0.5);
    expect(kept.length).toBeGreaterThan(PUFFS / 2);
    for (const { x } of kept) expect(first.some((puff) => Math.abs(puff.x - x) < 1e-3)).toBe(true);
  });

  it('is whole at once after a jump of the clock, forwards and back', () => {
    const smoke = new Exhaust('smoke', 1, PIPE);
    for (const seconds of [50, 2000, 10, 3601]) {
      smoke.follow(0, seconds, drives(0, 1));
      const { born } = smoke.mesh.geometry.attributes;
      const xs = Array.from({ length: PUFFS }, (_, k) => born!.getX(k)).sort((a, b) => a - b);
      expect(xs[0]).toBeGreaterThan(seconds - 2 - LIFE_S - 0.13);
      expect(xs.at(-1)).toBeLessThanOrEqual(seconds - 2);
    }
  });

  it('rises at the pipe of a bus that stands', () => {
    const smoke = new Exhaust('smoke', 1, PIPE);
    smoke.follow(0, 60, () => ({ spot: { x: 7, y: 0.2, z: 1, dx: 0, dz: 1 }, size: 1 }));
    // It looks to +z, so its right is −x.
    for (const { x, z, step } of trail(smoke, 0, 60)) expect([x, z, step]).toEqual([expect.closeTo(6.5, 4), expect.closeTo(-1, 4), 0]);
  });

  it('belongs to its own vehicle, whoever leaves the view', () => {
    const smoke = new Exhaust('smoke', 3, PIPE);
    for (let i = 0; i < 3; i++) smoke.follow(i, 20, drives(i));
    const before = [trail(smoke, 0, 20.3), trail(smoke, 1, 20.3)];
    smoke.follow(2, 20.3, drives(2));
    expect([trail(smoke, 0, 20.3), trail(smoke, 1, 20.3)]).toEqual(before);
    expect(trail(smoke, 2, 20.3).every(({ z }) => Math.abs(z - 10.5) < 1e-3)).toBe(true);
  });

  it('is no line across the town when its vehicle comes in again at the other end', () => {
    const smoke = new Exhaust('smoke', 1, PIPE);
    smoke.follow(0, 100, (seconds) => drives(0)(seconds > 99.2 ? seconds - 90 : seconds));
    for (const { step } of trail(smoke, 0, 100)) expect(step).toBeLessThan(2);
  });

  it('comes from as many of them as it should, spread evenly', () => {
    for (const [share, many, low, high] of [[0.5, 32, 15, 17], [0.8, 32, 25, 27], [0.8, 6, 4, 5]] as const) {
      const smoke = new Exhaust('smoke', many, { ...PIPE, share });
      for (let i = 0; i < many; i++) smoke.follow(i, 30, drives(i));
      const smoking = Array.from({ length: many }, (_, i) => trail(smoke, i, 30).length > 0).filter(Boolean).length;
      expect(smoking).toBeGreaterThanOrEqual(low);
      expect(smoking).toBeLessThanOrEqual(high);
    }
  });

  it('is drawn while somebody drives and a moment longer, and never for people who ask for less motion', () => {
    const smoke = new Exhaust('smoke', 1, PIPE);
    const shown = (seconds: number | null): boolean => {
      smoke.show(seconds);
      return smoke.mesh.visible;
    };
    expect(shown(3600)).toBe(false);
    smoke.follow(0, 3605, drives(0));
    expect([shown(3605), shown(3606), shown(3607), shown(null)]).toEqual([true, true, false, false]);
    expect(smoke.mesh.material.uniforms['now']!.value, 'seconds of one hour, for the shader').toBe(7);
  });
});
