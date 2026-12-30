import { Box3, CustomBlending, Float32BufferAttribute, MathUtils, Mesh, MeshBasicMaterial, OneFactor, PlaneGeometry, RingGeometry, Vector3, type BufferGeometry, type Material, type MeshStandardMaterial, type Object3D, type Plane } from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { Train } from '../contracts/types';
import { comesIn } from '../reference/stations';
import type { Track } from '../scene/layout';
import { CAR_OFFSETS, CONSIST_HALF_M } from './trackMath';

type Color = readonly [number, number, number];

/**
 * The lenses of the model by the name of their material: white where the train leads, red at its other end. Colour and radius (m) of their light, how much of it lies on the
 * track and how far (m), by eye (`assumption`).
 */
const LAMPS: Readonly<Record<string, { leads: boolean; color: Color; radius: number; onTrack: number; reach: number }>> = {
  'livery.headlight': { leads: true, color: [1, 0.95, 0.85], radius: 0.34, onTrack: 0.28, reach: 17.6 },
  'livery.taillight': { leads: false, color: [1, 0.1, 0.06], radius: 0.34, onTrack: 0.1, reach: 7 },
};
/** Metres before the lens, or the slant of the nose hides the lower half of its light. */
const BEFORE_M = 0.2;

const nameOf = (o: Object3D): string => ((o as Mesh).material as Material | undefined)?.name ?? '';

/** The end of a train that leads: that of its first car (1) or that of its last one. */
export type End = 1 | -1;

/** Both tracks end here, so a train leaves the way it came: its driver changes ends before people get on. The train on track 2 is turned round. */
export function leadingEnd(state: Train['state'], track: Track): End {
  return comesIn(state) === (track === 1) ? 1 : -1;
}

/** By the name of the lens. */
export type LampLooks = Record<string, { lit: Material; dark: Material }>;

export function lampLooks(materials: readonly Material[]): LampLooks {
  const looks: LampLooks = {};
  for (const m of materials as MeshStandardMaterial[]) {
    const lamp = LAMPS[m.name];
    if (!lamp) continue;
    const [lit, dark] = [m.clone(), m.clone()];
    lit.emissive.setRGB(...lamp.color);
    lit.emissiveIntensity = 1.3;
    dark.emissive.set(0);
    dark.color.multiplyScalar(0.35);
    looks[m.name] = { lit, dark };
  }
  return looks;
}

export function setLamps(cars: readonly Object3D[], looks: LampLooks, ahead: End): void {
  for (const [car, end] of [[cars[0], 1], [cars.at(-1), -1]] as const) {
    car?.traverse((o) => {
      const name = nameOf(o);
      const look = looks[name];
      if (look) (o as Mesh).material = LAMPS[name]!.leads === (end === ahead) ? look.lit : look.dark;
    });
  }
}

/** Light that is added at each corner of a shape, and how much of what lies behind it is taken away. */
function painted<T extends BufferGeometry>(shape: T, at: (i: number) => readonly [...Color, number]): T {
  const { count } = shape.getAttribute('position');
  shape.setAttribute('color', new Float32BufferAttribute(Array.from({ length: count }, (_, i) => at(i)).flat(), 4));
  return shape;
}
const light = ([r, g, b]: Color, strength: number) => [r * strength, g * strength, b * strength, 0] as const;

/** Painted flat on the track, metres along the train and across it. */
function onTrack(y: number, xs: readonly number[], zs: readonly number[], paint: (x: number, z: number) => readonly [...Color, number]): BufferGeometry {
  const flat = new PlaneGeometry(1, 1, xs.length - 1, zs.length - 1).rotateX(-Math.PI / 2);
  const at = flat.getAttribute('position');
  for (let i = 0; i < at.count; i++) at.setXYZ(i, xs[i % xs.length]!, y, zs[Math.floor(i / xs.length)]!);
  return painted(flat, (i) => paint(at.getX(i), at.getZ(i)));
}

const { smoothstep } = MathUtils;
const bothWays = (half: readonly number[]): number[] => [...half.map((v) => -v).reverse(), ...half];
/** Under the train it is dark, or it seems to hover: no lamp of the tunnel throws a shadow. It ends with the nose, whose wheels one sees then. On the slab, 17 cm under the top of the rails, which stay bright under the wheels. */
const shade = (): BufferGeometry =>
  onTrack(-0.13, bothWays([58.8, 59.2, 59.6, 60, 60.3]), bothWays([1.2, 1.5, 1.7, 1.9, 2.1]), (x, z) => [0, 0, 0, 0.8 * (1 - smoothstep(Math.abs(x), 58.8, 60.3)) * (1 - smoothstep(Math.abs(z), 1.2, 2.1))]);

/** The light of a lamp on each side on the track before them: it gets wider and weaker, and ends after `reach`. */
function beams(color: Color, strength: number, reach: number, side: number): BufferGeometry {
  const xs = Array.from({ length: 13 }, (_, i) => CONSIST_HALF_M + 0.6 + (reach - 0.6) * (i / 12) ** 1.4);
  const zs = Array.from({ length: 13 }, (_, i) => 0.4 * (i - 6));
  return onTrack(0.02, xs, zs, (x, z) => {
    const far = x - CONSIST_HALF_M;
    const width = 0.35 + 0.09 * far;
    const both = Math.exp(-((z - side) ** 2) / (2 * width ** 2)) + Math.exp(-((z + side) ** 2) / (2 * width ** 2));
    return light(color, strength * both * smoothstep(far, 0.6, 4) * Math.min(1, (1 - far / reach) / 0.716) ** 2 * (1 - smoothstep(Math.abs(z), 1.6, 2.4)));
  });
}

/**
 * What is painted round a train that leads with its first car, as one mesh: soft light before its lamps and on the track, as round those of the street and no real one, and the dark
 * under it. The light before the lamps lies across the train, so that nobody sees it from the side. All of it ends where the train does. null: this model has no lamps.
 */
export function lampGlow(head: Object3D, clippingPlanes: Plane[]): Mesh | null {
  const lights: BufferGeometry[] = [];
  const at = new Vector3();
  head.updateMatrixWorld(true);
  head.traverse((o) => {
    const lamp = LAMPS[nameOf(o)];
    if (!lamp) return;
    // One mesh holds the lenses of both sides.
    const right = new Box3();
    const corners = (o as Mesh).geometry.getAttribute('position');
    for (let i = 0; i < corners.count; i++) if (at.fromBufferAttribute(corners, i).applyMatrix4(o.matrixWorld).z > 0) right.expandByPoint(at);
    const { y, z } = right.getCenter(at);
    const discs = [z, -z].map((side) => {
      const disc = new RingGeometry(0, lamp.radius, 24, 6);
      const uv = disc.getAttribute('uv');
      // More than white in the middle, or nobody sees from 40 m that they are lit.
      painted(disc, (i) => light(lamp.color, 2 * (1 - Math.min(1, Math.hypot(2 * uv.getX(i) - 1, 2 * uv.getY(i) - 1))) ** 3));
      return disc.rotateY(Math.PI / 2).translate(CAR_OFFSETS[0] + right.max.x + BEFORE_M, y, side);
    });
    lights.push(...[...discs, beams(lamp.color, lamp.onTrack, lamp.reach, z)].map((shape) => (lamp.leads ? shape : shape.rotateY(Math.PI))));
  });
  if (lights.length === 0) return null;
  const mesh = new Mesh(mergeGeometries([shade(), ...lights]), new MeshBasicMaterial({ vertexColors: true, transparent: true, depthWrite: false, blending: CustomBlending, blendSrc: OneFactor, clippingPlanes }));
  // Before the thin walls of the overview, or it darkens them.
  mesh.renderOrder = -1;
  return mesh;
}
