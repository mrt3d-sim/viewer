import { AdditiveBlending, Color, InstancedBufferAttribute, InstancedBufferGeometry, Mesh, PlaneGeometry, ShaderMaterial } from 'three';
import { hazeUniforms, THROUGH_HAZE } from './haze';
import type { P3 } from './solid';

/** A pool lies so high over its ground. */
export const POOL_LIFT = 0.03;

/** Soft light at night: a pool on the ground, or a haze round a lamp that always faces the camera. No real light, which would cost every shader. */
export interface Glow {
  at: P3;
  radius: number;
  pool: boolean;
  color: string;
  /** How bright in its middle. */
  power: number;
  /** Only what lies between these two z. */
  cut?: readonly [from: number, to: number];
}

/** All of them in one draw. `night` (0 … 1) is its only uniform beside the fade. */
export function glows(list: readonly Glow[]): Mesh<InstancedBufferGeometry, ShaderMaterial> {
  const geometry = new InstancedBufferGeometry();
  const plane = new PlaneGeometry(2, 2);
  geometry.setAttribute('position', plane.attributes.position!);
  geometry.setIndex(plane.index);
  // A pool has a radius below zero.
  geometry.setAttribute('spot', new InstancedBufferAttribute(Float32Array.from(list.flatMap((g) => [...g.at, g.pool ? -g.radius : g.radius])), 4));
  geometry.setAttribute('tint', new InstancedBufferAttribute(Float32Array.from(list.flatMap((g) => new Color(g.color).multiplyScalar(g.power).toArray())), 3));
  geometry.setAttribute('cut', new InstancedBufferAttribute(Float32Array.from(list.flatMap(({ cut = [-1e5, 1e5] }) => [...cut])), 2));
  geometry.instanceCount = list.length;
  const material = new ShaderMaterial({
    uniforms: { ...hazeUniforms(), night: { value: 0 }, opacity: { value: 0 } },
    fog: true,
    transparent: true,
    depthWrite: false,
    blending: AdditiveBlending,
    side: 2,
    vertexShader: /* glsl */ `
      attribute vec4 spot;
      attribute vec3 tint;
      attribute vec2 cut;
      varying vec2 vAt;
      varying vec3 vTint;
      varying vec2 vWithin;
      #include <fog_pars_vertex>
      void main() {
        vAt = position.xy;
        vTint = tint;
        vWithin = (spot.z - position.y * spot.w - cut) * vec2(1.0, -1.0);
        vec4 p = modelViewMatrix * vec4(spot.xyz + (spot.w < 0.0 ? vec3(position.x, 0.0, position.y) * -spot.w : vec3(0.0)), 1.0);
        if (spot.w > 0.0) p.xyz += vec3(position.xy * spot.w, 0.4);
        gl_Position = projectionMatrix * p;
        vFogDepth = -p.z;
      }`,
    fragmentShader: /* glsl */ `
      uniform float night;
      uniform float opacity;
      varying vec2 vAt;
      varying vec3 vTint;
      varying vec2 vWithin;
      #include <fog_pars_fragment>
      void main() {
        if (min(vWithin.x, vWithin.y) < 0.0) discard;
        float d = max(0.0, 1.0 - length(vAt));
        gl_FragColor = vec4(vTint * d * d * night * opacity * ${THROUGH_HAZE}, 1.0);
        #include <colorspace_fragment>
      }`,
  });
  const mesh = new Mesh(geometry, material);
  mesh.frustumCulled = false;
  return mesh;
}
