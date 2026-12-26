import { CircleGeometry, TorusGeometry } from 'three';
import { BICYCLE, MOTORCYCLE } from './gait';
import { SHINE, Solid } from './solid';

/** Takes the tint of its instance. */
const PAINT = '#FFFFFF';
const TYRE = '#1C1D1F';
const METAL = '#8E9398';
/** Dark enough that the paint of its instance does not show on it. */
const STEEL = '#3A3D41';
const ORANGE = '#E2662B';
const BAND = '#F2F1EC';

/** Half a length and half a width with its rider, in metres. */
export const CYCLIST = { long: 0.95, wide: 0.3 } as const;
export const RIDER = { long: 1, wide: 0.38 } as const;

/** All of these stand on the road, of no brand, and their front looks to +x. */
export function bicycle(): Solid {
  const { crank: [, low], bars: [far, high], seat: [back, top] } = BICYCLE;
  const s = new Solid().shade(1.15, 0.45);
  for (const x of [-0.42, 0.6]) s.add(new TorusGeometry(0.32, 0.02, 3, 12).translate(x, 0.34, 0), TYRE);
  for (const [from, to] of [[[0, low], [-0.17, top - 0.09]], [[-0.14, top - 0.17], [0.36, 0.8]], [[0, low], [0.38, 0.72]], [[0.34, 0.88], [0.6, 0.34]], [[0, low], [-0.42, 0.34]], [[-0.14, top - 0.17], [-0.42, 0.34]]] as const) {
    s.tube([...from, 0], [...to, 0], 0.022, 0.022, 3, PAINT);
  }
  s.tube([0.34, 0.86, 0], [far, high - 0.03, 0], 0.018, 0.018, 3, METAL);
  s.tube([far, high - 0.03, -0.25], [far, high - 0.03, 0.25], 0.018, 0.018, 3, TYRE);
  return s.box([back - 0.13, top - 0.11, -0.06], [back + 0.12, top - 0.07, 0.06], TYRE);
}

/** A small one with a step through, as most are here. */
export function motorcycle(): Solid {
  const { seat, bars: [far, high] } = MOTORCYCLE;
  const s = new Solid().shade(1.25, 0.6);
  for (const x of [-0.56, 0.72]) {
    s.tube([x, 0.29, -0.05], [x, 0.29, 0.05], 0.29, 0.29, 10, TYRE);
    for (const side of [-1, 1]) s.add(new CircleGeometry(0.17, 6).rotateY(side > 0 ? 0 : Math.PI).translate(x, 0.29, side * 0.052), STEEL);
  }
  s.box([-0.5, 0.42, -0.11], [0.12, seat - 0.12, 0.11], PAINT);
  s.box([-0.92, 0.6, -0.09], [-0.5, 0.72, 0.09], PAINT);
  s.box([-0.1, 0.22, -0.1], [0.46, 0.42, 0.1], TYRE);
  s.tube([0.42, 0.32, 0], [0.56, 0.98, 0], 0.15, 0.11, 4, PAINT);
  s.box([-0.62, seat - 0.12, -0.13], [0.24, seat - 0.03, 0.13], TYRE);
  s.tube([0.58, 0.9, 0], [0.72, 0.29, 0], 0.035, 0.035, 3, STEEL);
  s.tube([far, high - 0.02, -0.34], [far, high - 0.02, 0.34], 0.02, 0.02, 3, TYRE);
  s.tube([-0.05, 0.27, 0.16], [-0.8, 0.38, 0.17], 0.03, 0.05, 5, STEEL);
  s.box([0.6, 0.84, -0.08], [0.69, 0.96, 0.08], '#FFF1D6', SHINE.night);
  return s.box([-0.95, 0.61, -0.06], [-0.91, 0.7, 0.06], '#D0261A', SHINE.night);
}

export const board = (): Solid =>
  new Solid().box([-0.4, 0.075, -0.1], [0.4, 0.1, 0.1], PAINT).box([-0.3, 0, -0.09], [-0.22, 0.075, 0.09], TYRE).box([0.22, 0, -0.09], [0.3, 0.075, 0.09], TYRE);

/** What an inline skate has under the shoe. */
export const skate = (): Solid => new Solid().box([-0.12, -0.075, -0.016], [0.17, 0, 0.016], TYRE);

/** Its middle is where it is held, its lens looks to the front. */
export const camera = (): Solid => new Solid().box([-0.035, -0.045, -0.07], [0.03, 0.045, 0.07], '#23252A').tube([0.03, 0, 0], [0.13, 0, 0], 0.035, 0.042, 7, '#3A3D43');

export const cone = (): Solid =>
  new Solid().box([-0.19, 0, -0.19], [0.19, 0.04, 0.19], TYRE).tube([0, 0.04, 0], [0, 0.72, 0], 0.145, 0.03, 8, ORANGE).tube([0, 0.34, 0], [0, 0.5, 0], 0.104, 0.077, 8, BAND);

/** Two metres wide, across +x. */
export function barrier(): Solid {
  const s = new Solid();
  for (const z of [-0.8, 0.8]) for (const x of [-0.22, 0.22]) s.tube([x, 0, z], [0, 1, z], 0.025, 0.025, 3, METAL);
  s.box([-0.02, 0.78, -1], [0.02, 1, 1], BAND);
  for (const z of [-0.8, 0, 0.8]) s.box([-0.025, 0.78, z - 0.2], [0.025, 1.001, z + 0.2], ORANGE);
  return s.box([-0.02, 0.48, -1], [0.02, 0.62, 1], BAND);
}
