import { CylinderGeometry, LineCurve3, SphereGeometry, TorusGeometry, TubeGeometry, Vector3 } from 'three';
import { BICYCLE } from './gait';
import type { Caster } from '../scene/thrown';
import { SHINE, Solid, type P3 } from './solid';

/** Takes the tint of its instance. */
const PAINT = '#FFFFFF';
const TYRE = '#1C1D1F';
const METAL = '#8E9398';
/** Dark enough that the paint of its instance does not show on it. */
const STEEL = '#3A3D41';
const ORANGE = '#E2662B';
const BAND = '#F2F1EC';
const YELLOW = '#E9B824';

/** Half a length and half a width with its rider, in metres. */
export const CYCLIST = { long: 0.95, wide: 0.3 } as const;

/** What of them throws a shadow. */
export const CASTERS = {
  bicycle: { low: [0.09, 0.85, 0.03, 0.68], high: [0.1, 0.36, 0.03, 0.95], under: 0.02, dense: 0.5 },
  board: { low: [0, 0.4, 0.1, 0.1], under: 0.05 },
  cone: { low: [0, 0.13, 0.13, 0.4], high: [0, 0.06, 0.06, 0.72], under: 0 },
  barrier: { low: [0, 0.03, 1, 0.62], high: [0, 0.03, 1, 1], under: 0.48 },
} as const satisfies Record<string, Caster>;

/** All of these stand on the ground, of no brand, and their front looks to +x. */
export function bicycle(): Solid {
  const { crank: [, low], bars: [far, high], seat: [back, top] } = BICYCLE;
  const s = new Solid();
  for (const x of [-0.42, 0.6]) s.add(new TorusGeometry(0.32, 0.02, 3, 12).translate(x, 0.34, 0), TYRE);
  for (const [from, to] of [[[0, low], [-0.17, top - 0.09]], [[-0.14, top - 0.17], [0.36, 0.8]], [[0, low], [0.38, 0.72]], [[0.34, 0.88], [0.6, 0.34]], [[0, low], [-0.42, 0.34]], [[-0.14, top - 0.17], [-0.42, 0.34]]] as const) {
    s.tube([...from, 0], [...to, 0], 0.022, 0.022, 3, PAINT);
  }
  s.tube([0.34, 0.86, 0], [far, high - 0.03, 0], 0.018, 0.018, 3, METAL);
  s.tube([far, high - 0.03, -0.25], [far, high - 0.03, 0.25], 0.018, 0.018, 3, TYRE);
  return s.box([back - 0.13, top - 0.11, -0.06], [back + 0.12, top - 0.07, 0.06], TYRE);
}

/** How far the parked BMX leans over to its left. */
const LEAN = -(7 * Math.PI) / 180;

/**
 * A parked 20-inch BMX, its bottom bracket over 0 and the right crank to the front: small wheels with thick tyres, a low frame and saddle, high
 * bars with a crossbar. Its measures are in docs/notes.md.
 */
export function bmx(): Solid {
  const s = new Solid();
  /** Without ends: they are in another part. */
  const pipe = (from: P3, to: P3, r: number, sides: number, color = YELLOW): Solid => s.add(new TubeGeometry(new LineCurve3(new Vector3(...from), new Vector3(...to)), 1, r, sides), color);
  const both = [-1, 1] as const;
  const [bracket, seat, head]: [P3, P3, P3] = [[0, 0.295, 0], [-0.07, 0.5, 0], [0.434, 0.668, 0]];
  const [back, front, crown]: [P3, P3, P3] = [[-0.337, 0.26, 0], [0.573, 0.26, 0], [0.466, 0.545, 0]];
  const beside = ([x, y]: P3, z: number): P3 => [x, y, z];

  for (const axle of [back, front]) {
    const [x, y] = axle;
    s.add(new TorusGeometry(0.23, 0.03, 6, 26).translate(x, y, 0), TYRE).add(new TorusGeometry(0.194, 0.013, 3, 26).translate(x, y, 0), METAL);
    s.tube(beside(axle, -0.065), beside(axle, 0.065), 0.019, 0.019, 6, METAL);
    for (let i = 0; i < 18; i++) {
      const at = (i / 18) * 2 * Math.PI;
      const from = at + (i % 4 < 2 ? 1.1 : -1.1);
      pipe([x + 0.024 * Math.cos(from), y + 0.024 * Math.sin(from), 0.03 * both[i % 2]!], [x + 0.19 * Math.cos(at), y + 0.19 * Math.sin(at), 0], 0.0018, 3, METAL);
    }
  }

  pipe(bracket, [0.458, 0.577, 0], 0.02, 7);
  pipe(seat, [0.441, 0.641, 0], 0.0175, 7);
  pipe(bracket, [-0.078, 0.521, 0], 0.016, 7);
  s.tube(crown, head, 0.022, 0.022, 8, YELLOW).tube(beside(crown, -0.055), beside(crown, 0.055), 0.018, 0.018, 6, YELLOW).tube([0.43, 0.685, 0], [0.482, 0.7, 0], 0.026, 0.026, 7, STEEL);
  for (const side of both) {
    const [clamp, bend, end]: [P3, P3, P3] = [[0.482, 0.7, side * 0.06], [0.434, 0.905, side * 0.2], [0.4, 0.93, side * 0.367]];
    pipe(beside(bracket, side * 0.03), beside(back, side * 0.058), 0.01, 5);
    pipe(beside(seat, side * 0.012), beside(back, side * 0.058), 0.008, 5);
    pipe(beside(crown, side * 0.045), beside(front, side * 0.055), 0.015, 6);
    // One half of the bars with its grip.
    pipe(beside(clamp, 0), clamp, 0.011, 6);
    pipe(clamp, bend, 0.011, 6);
    pipe(bend, end, 0.011, 6);
    pipe([0.448, 0.845, 0], [0.448, 0.845, side * 0.16], 0.009, 5);
    s.tube([0.424, 0.912, side * 0.245], end, 0.016, 0.016, 7, TYRE);
    s.tube(bracket, beside(bracket, side * 0.09), 0.017, 0.017, 6, STEEL);
    pipe(beside(bracket, side * 0.082), [side * 0.18, 0.295, side * 0.088], 0.012, 5, STEEL);
    s.box([side * 0.175 - 0.048, 0.286, Math.min(side * 0.1, side * 0.2)], [side * 0.175 + 0.048, 0.304, Math.max(side * 0.1, side * 0.2)], TYRE);
  }
  s.tube([0, 0.295, 0.044], [0, 0.295, 0.05], 0.052, 0.052, 14, STEEL);
  for (const up of both) pipe([0, 0.295 + up * 0.049, 0.047], [-0.337, 0.26 + up * 0.019, 0.047], 0.004, 3, STEEL);
  pipe([-0.078, 0.521, 0], [-0.107, 0.605, 0], 0.013, 6, STEEL);
  s.add(new CylinderGeometry(0.02, 0.062, 0.235, 10).rotateZ(-Math.PI / 2 + 0.12).scale(1, 0.4, 1).translate(-0.105, 0.62, 0), TYRE);

  const leaning = s.geometry().rotateX(LEAN);
  return new Solid().add(leaning, Array.from(leaning.attributes['color']!.array).filter((_, i) => i % 4 < 3));
}

/** With a tinted visor before the eyes, as most who ride a scooter wear one; its middle is that of the head, between the eyes and the ears. */
export function helmet(): Solid {
  /** Of a ball: from which angle to which, down from its top and round it; 0 is its front. */
  const part = (size: number, [top, low]: readonly [number, number], [from, to]: readonly [number, number], steps: number): SphereGeometry =>
    new SphereGeometry(1, steps, 4, Math.PI + from, to - from, top, low - top).scale(0.158 * size, 0.165 * size, 0.143 * size);
  return new Solid()
    .add(part(1, [0, 1.2], [0, 2 * Math.PI], 14), PAINT, SHINE.gloss)
    .add(part(1, [1.2, 2.15], [1, 2 * Math.PI - 1], 12), PAINT, SHINE.gloss)
    .add(part(1.035, [1.12, 1.95], [-1.08, 1.08], 8), '#14171A', SHINE.pane);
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
