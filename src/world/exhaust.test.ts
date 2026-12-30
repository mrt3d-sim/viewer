import type { InstancedBufferAttribute } from 'three';
import { describe, expect, it } from 'vitest';
import { thrownBy } from '../scene/thrown';
import { Exhaust, PUFFS, type Smoke } from './exhaust';
import type { Spot } from './people';
import type { P3 } from './solid';
import { trail as puffsOf } from './testSmoke';

const LIFE_S = 1.7;
const PIPE: P3 = [-2, 0.3, 0.5];
const SMOKE: Smoke = { share: 1, thick: 0.5, pale: 0.6, life: LIFE_S };
/** Along x at 10 m/s, with its lane at z = 5 times its number. */
const drives = (i: number, speed = 10) => (seconds: number): { spot: Spot; size: number } => ({ spot: { x: seconds * speed, y: 0.2, z: i * 5, dx: 1, dz: 0 }, size: 1 });
const trail = ({ mesh }: Exhaust, i: number, seconds: number): ReturnType<typeof puffsOf> => puffsOf(mesh, i, seconds);

describe('the smoke behind the traffic', () => {
  it('is blown out where the pipe is, stays there, and reaches to where the next puff comes', () => {
    const smoke = new Exhaust('smoke', [PIPE], SMOKE);
    smoke.follow(0, 100, drives(0));
    const first = trail(smoke, 0, 100);
    expect(first).toHaveLength(PUFFS);
    for (const { x, y, z, age, step } of first) {
      expect(x).toBeCloseTo((100 - age) * 10 - 2, 2);
      expect([y, z]).toEqual([expect.closeTo(0.5, 4), expect.closeTo(0.5, 4)]);
      expect(step).toBeCloseTo((LIFE_S / PUFFS) * 10, 2);
    }
    // No gap: from each to the one that was born after it.
    first.slice(1).forEach(({ x, step }, i) => expect(x + step).toBeCloseTo(first[i]!.x, 2));
    // One picture after the other, as the page asks.
    for (let s = 100; s <= 100.5; s += 1 / 60) smoke.follow(0, s, drives(0));
    const later = trail(smoke, 0, 100.5);
    expect(later).toHaveLength(PUFFS);
    const kept = later.filter(({ age }) => age > 0.5);
    expect(kept.length).toBeGreaterThan(PUFFS / 2);
    for (const { x } of kept) expect(first.some((puff) => Math.abs(puff.x - x) < 1e-3)).toBe(true);
  });

  it('has no gap either behind who speeds up or brakes', () => {
    const smoke = new Exhaust('smoke', [PIPE], SMOKE);
    smoke.follow(0, 100, (seconds) => ({ spot: { x: (seconds - 92) ** 2, y: 0.2, z: 0, dx: 1, dz: 0 }, size: 1 }));
    const puffs = trail(smoke, 0, 100);
    puffs.slice(1).forEach(({ x, step }, i) => expect(x + step).toBeCloseTo(puffs[i]!.x, 2));
  });

  it('is whole at once after a jump of the clock, forwards and back', () => {
    const smoke = new Exhaust('smoke', [PIPE], SMOKE);
    // The shader's clock begins anew after an hour.
    for (const seconds of [50, 2000, 10, 3601, 7300]) {
      smoke.follow(0, seconds, drives(0, 1));
      const puffs = trail(smoke, 0, seconds);
      expect(puffs, `at ${seconds} s`).toHaveLength(PUFFS);
      for (const { x, age } of puffs) expect(x).toBeCloseTo(seconds - age - 2, 2);
      for (let k = 0; k < PUFFS; k++) expect(smoke.mesh.geometry.attributes['born']!.getW(k), 'seconds of one hour: more of them are too coarse for the shader').toBeLessThan(3600);
    }
  });

  it('goes to the graphics chip when there is a new puff, and only then', () => {
    const smoke = new Exhaust('smoke', [PIPE], SMOKE);
    const sent = (seconds: number): number => {
      smoke.follow(0, seconds, drives(0));
      const { born, way } = smoke.mesh.geometry.attributes;
      return (born as InstancedBufferAttribute).version + (way as InstancedBufferAttribute).version;
    };
    const first = sent(100);
    expect(first).toBeGreaterThan(0);
    expect(sent(100.0001)).toBe(first);
    expect(sent(100.2)).toBeGreaterThan(first);
  });

  it('is born at the pipe of a bus that stands, one puff where the other was', () => {
    const smoke = new Exhaust('smoke', [PIPE], SMOKE);
    smoke.follow(0, 60, () => ({ spot: { x: 7, y: 0.2, z: 1, dx: 0, dz: 1 }, size: 1 }));
    // It looks to +z, so its right is −x.
    for (const { x, z, step } of trail(smoke, 0, 60)) expect([x, z, step]).toEqual([expect.closeTo(6.5, 4), expect.closeTo(-1, 4), 0]);
  });

  it('belongs to its own vehicle, whoever leaves the view', () => {
    const smoke = new Exhaust('smoke', [PIPE, PIPE, PIPE], SMOKE);
    for (let i = 0; i < 3; i++) smoke.follow(i, 20, drives(i));
    const before = [trail(smoke, 0, 20.3), trail(smoke, 1, 20.3)];
    smoke.follow(2, 20.3, drives(2));
    expect([trail(smoke, 0, 20.3), trail(smoke, 1, 20.3)]).toEqual(before);
    expect(trail(smoke, 2, 20.3).every(({ z }) => Math.abs(z - 10.5) < 1e-3)).toBe(true);
  });

  it('comes out where the pipe of its own vehicle is', () => {
    const smoke = new Exhaust('smoke', [PIPE, [-6, 0.4, -0.8]], SMOKE);
    for (const i of [0, 1]) smoke.follow(i, 20, drives(i));
    expect([0, 1].map((i) => trail(smoke, i, 20)[0]!).map(({ x, y, z, age }) => [x - (20 - age) * 10, y, z].map((v) => +v.toFixed(2)))).toEqual([[-2, 0.5, 0.5], [-6, 0.6, 4.2]]);
  });

  it('is no line across the town when its vehicle comes in again at the other end', () => {
    const smoke = new Exhaust('smoke', [PIPE], SMOKE);
    smoke.follow(0, 100, (seconds) => drives(0)(seconds > 99.2 ? seconds - 90 : seconds));
    for (const { step } of trail(smoke, 0, 100)) expect(step).toBeLessThan(2);
  });

  it('comes from as many of them as it should, spread evenly', () => {
    for (const [share, many, low, high] of [[0.5, 32, 15, 17], [0.8, 32, 25, 27], [0.8, 6, 4, 5]] as const) {
      const smoke = new Exhaust('smoke', Array.from({ length: many }, () => PIPE), { ...SMOKE, share });
      for (let i = 0; i < many; i++) smoke.follow(i, 30, drives(i));
      const smoking = Array.from({ length: many }, (_, i) => trail(smoke, i, 30).length > 0).filter(Boolean).length;
      expect(smoking).toBeGreaterThanOrEqual(low);
      expect(smoking).toBeLessThanOrEqual(high);
    }
  });

  it('has the light of the road under it, so it is no paler in the shade of a house', () => {
    const { lights, uniforms, vertexShader, fragmentShader } = new Exhaust('smoke', [PIPE], SMOKE).mesh.material;
    expect([lights, uniforms['sun'], uniforms['around']]).toEqual([true, thrownBy.sun, thrownBy.around]);
    expect(uniforms, 'three.js fills in the maps of the sun').toHaveProperty('directionalShadowMatrix');
    expect(vertexShader, 'where it is in those maps').toContain('#include <shadowmap_vertex>');
    expect(fragmentShader).toContain('around + sun * sunShadow()');
  });

  it('is drawn while somebody drives and a moment longer, and never for people who ask for less motion', () => {
    const smoke = new Exhaust('smoke', [PIPE], SMOKE);
    const shown = (seconds: number | null): boolean => {
      smoke.show(seconds);
      return smoke.mesh.visible;
    };
    expect(shown(3600)).toBe(false);
    smoke.follow(0, 3605, drives(0));
    expect([shown(3605), shown(3606), shown(3607)]).toEqual([true, true, false]);
    expect(smoke.mesh.material.uniforms['now']!.value, 'seconds of one hour, for the shader').toBe(7);
    // Whoever was there is gone with a jump of the clock, and so is what they left.
    expect([shown(3605.1), shown(null), shown(3605.2)]).toEqual([true, false, false]);
  });
});
