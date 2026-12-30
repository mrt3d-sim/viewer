import { PUFFS, type Exhaust } from './exhaust';

/** As the shader counts them. */
const HOUR_S = 3600;
const age = (seconds: number, birth: number): number => ((((seconds - birth + 1e-3) % HOUR_S) + HOUR_S) % HOUR_S) - 1e-3;

/** The puffs of a vehicle that are still there, the newest first: where and how long ago each was born, how far its vehicle goes until the next one, and how thick it is. */
export function trail({ geometry, material }: Exhaust['mesh'], i: number, seconds: number): { x: number; y: number; z: number; age: number; step: number; thick: number }[] {
  const { born, way } = geometry.attributes;
  return Array.from({ length: PUFFS }, (_, k) => i * PUFFS + k)
    .map((n) => ({ x: born!.getX(n), y: born!.getY(n), z: born!.getZ(n), age: age(seconds, born!.getW(n)), step: way!.getZ(n), thick: way!.getW(n) }))
    .filter((puff) => puff.thick > 0 && puff.age < material.uniforms['life']!.value)
    .sort((a, b) => a.age - b.age);
}
