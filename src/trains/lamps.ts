import { AdditiveBlending, Box3, BufferAttribute, Mesh, MeshBasicMaterial, RingGeometry, Vector3, type Material, type MeshStandardMaterial, type Object3D, type Plane } from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { Train } from '../contracts/types';
import type { Track } from '../scene/layout';
import { CAR_OFFSETS } from './trackMath';

/** The lenses of the model by the name of their material: white where the train leads, red at its other end. Colour and radius (m) of their light by eye (`assumption`). */
const LAMPS: Readonly<Record<string, { leads: boolean; color: readonly [number, number, number]; radius: number }>> = {
  'livery.headlight': { leads: true, color: [1, 0.95, 0.85], radius: 0.45 },
  'livery.taillight': { leads: false, color: [1, 0.1, 0.06], radius: 0.4 },
};
/** Metres before the lens, or the slant of the nose hides the lower half of its light. */
const BEFORE_M = 0.2;

const nameOf = (o: Object3D): string => ((o as Mesh).material as Material | undefined)?.name ?? '';

/** The end of a train that leads: that of its first car (1) or that of its last one. */
export type End = 1 | -1;

/** Both tracks end here, so a train leaves the way it came: its driver changes ends before people get on. The train on track 2 is turned round. */
export function leadingEnd(state: Train['state'], track: Track): End {
  const comes = state === 'approaching' || state === 'arriving' || state === 'doors_open';
  return comes === (track === 1) ? 1 : -1;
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

/**
 * Soft light before the lamps of a train that leads with its first car, as round those of the street and no real one. It lies across the train, so that nobody sees it from the
 * side, and ends where the train does. null: this model has no lamps.
 */
export function lampGlow(head: Object3D, clippingPlanes: Plane[]): Mesh | null {
  const discs: RingGeometry[] = [];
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
    for (const side of [z, -z]) {
      const disc = new RingGeometry(0, lamp.radius, 24, 6);
      const uv = disc.getAttribute('uv');
      const colors = new BufferAttribute(new Float32Array(3 * uv.count), 3);
      for (let i = 0; i < uv.count; i++) {
        // More than white in the middle, or nobody sees from 40 m that they are lit.
        const strength = 2 * (1 - Math.min(1, Math.hypot(2 * uv.getX(i) - 1, 2 * uv.getY(i) - 1))) ** 3;
        colors.setXYZ(i, ...(lamp.color.map((c) => c * strength) as [number, number, number]));
      }
      disc.setAttribute('color', colors);
      disc.rotateY(Math.PI / 2).translate(CAR_OFFSETS[0] + right.max.x + BEFORE_M, y, side);
      discs.push(lamp.leads ? disc : disc.rotateY(Math.PI));
    }
  });
  if (discs.length === 0) return null;
  return new Mesh(mergeGeometries(discs), new MeshBasicMaterial({ vertexColors: true, transparent: true, depthWrite: false, blending: AdditiveBlending, clippingPlanes }));
}
