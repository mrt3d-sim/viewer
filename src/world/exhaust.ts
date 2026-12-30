import { DynamicDrawUsage, Float32BufferAttribute, InstancedBufferAttribute, InstancedBufferGeometry, Mesh, ShaderMaterial, UniformsLib, UniformsUtils, type IUniform } from 'three';
import { mulberry32 } from '../crowd/mulberry32';
import { grainMap } from '../scene/grain';
import { skyUniforms, WIND } from '../scene/skyLook';
import { thrownBy } from '../scene/thrown';
import { hazeUniforms } from './haze';
import type { Spot } from './people';
import type { P3 } from './solid';
import { GUST } from './wind';

/** So many puffs hang behind each vehicle (`assumption`, like all that follows). */
export const PUFFS = 14;
/** Farther apart than this two puffs are not of one trail: the vehicle has come in at the other end of the road. */
const APART_M = 4;
/** The shader's seconds begin anew after so many, or they would get coarse. */
const AGAIN_S = 3600;

/** How many of the vehicles smoke, 0 to 1; how thick the smoke is and how pale, and for how many seconds a puff is there. */
export interface Smoke {
  share: number;
  thick: number;
  pale: number;
  life: number;
}

/**
 * The smoke of all vehicles of a kind, in one draw. A puff is born where the pipe is just then, and stays there: the shader lets it rise, grow, go with the wind and thin out. Where a vehicle was at a
 * moment is a formula, so after a jump of the clock or behind one's back nothing is missing, and each has its smoke in a place of its own. Decoration, not data.
 */
export class Exhaust {
  readonly mesh: Mesh<InstancedBufferGeometry, ShaderMaterial>;
  private readonly pipes: readonly P3[];
  private readonly life: number;
  /** Seconds from one puff to the next. */
  private readonly every: number;
  /** Of each vehicle: how thick its smoke is, 0 for none, and how long after the others its puffs come. */
  private readonly own: readonly (readonly [thick: number, late: number])[];
  /** Which puff, counted from the first second on, is in a place now. */
  private readonly puff: Float64Array;
  private readonly now: IUniform<number> = { value: 0 };
  /** Where and when each is born; and the way of its vehicle, how far that goes until the next one, and how thick it is. */
  private readonly born: InstancedBufferAttribute;
  private readonly way: InstancedBufferAttribute;
  /** When a vehicle of them drove last. */
  private last = NaN;

  /** `pipes`: of each vehicle where its smoke comes out: metres before its middle, over the ground and to the right. */
  constructor(name: string, pipes: readonly P3[], { share, thick, pale, life }: Smoke) {
    const many = pipes.length;
    [this.pipes, this.life, this.every] = [pipes, life, life / PUFFS];
    const rand = mulberry32(61 + many);
    // Evenly through the list, so that about so many of them are on any piece of road.
    this.own = Array.from({ length: many }, (_, i) => [(i * 0.618034) % 1 < share ? thick * (0.65 + 0.35 * rand()) : 0, rand()] as const);
    this.puff = new Float64Array(many * PUFFS).fill(NaN);
    const four = (): InstancedBufferAttribute => new InstancedBufferAttribute(new Float32Array(many * PUFFS * 4), 4).setUsage(DynamicDrawUsage);
    [this.born, this.way] = [four(), four()];
    const card = new InstancedBufferGeometry().setIndex([0, 1, 2, 0, 2, 3]);
    card.setAttribute('position', new Float32BufferAttribute([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0], 3)).setAttribute('born', this.born).setAttribute('way', this.way);
    card.instanceCount = many * PUFFS;
    const material = new ShaderMaterial({
      uniforms: { ...UniformsUtils.clone(UniformsLib.lights), ...hazeUniforms(), now: this.now, life: { value: life }, opacity: { value: 0 }, pale: { value: pale }, skyDay: skyUniforms.skyDay, sun: thrownBy.sun, around: thrownBy.around, grain: { value: grainMap() } },
      // For the maps of the sun.
      lights: true,
      fog: true,
      transparent: true,
      depthWrite: false,
      vertexShader: /* glsl */ `
        attribute vec4 born;
        attribute vec4 way;
        uniform float now;
        uniform float life;
        varying vec2 vAt;
        varying float vLong;
        varying vec2 vPuff;
        #include <fog_pars_vertex>
        #include <shadowmap_pars_vertex>
        ${GUST}
        void main() {
          float age = mod(now - born.w, ${AGAIN_S.toFixed(1)});
          float old = age / life;
          float own = fract(sin(born.w * 12.9898 + born.x * 3.1) * 43758.5453);
          // It is seen from a hand behind the pipe on, where the air has cooled it, and thins out as it spreads.
          float there = way.w * smoothstep(0.0, way.z > 0.0 ? 0.05 : 0.1, old) * pow(max(1.0 - old, 0.0), 1.7) * step(old, 1.0);
          // Blown out to the back, soon stopped by the air, then it rises and the wind takes it along.
          vec2 back = way.xy * 0.45 * (1.0 - exp(-5.0 * age));
          vec2 gone = vec2(${WIND.x.toFixed(2)}, ${WIND.y.toFixed(2)}) * (0.15 + 1.1 * gustAt(born.xz, now)) * age * age * 0.6;
          float aside = (own - 0.5) * 0.5 * age;
          vec3 at = born.xyz + vec3(gone.x - back.x - way.y * aside, 0.16 * age + 0.22 * age * age, gone.y - back.y + way.x * aside);
          // Drawn out from here to where the next one is born, the newest one to the pipe: so all of them are one trail, from behind too.
          vec3 on = at + vec3(way.x, 0.0, way.y) * way.z * min(age * ${PUFFS.toFixed(1)} / life, 1.0);
          vec4 worldPosition = modelMatrix * vec4(position.x > 0.0 ? at : on, 1.0);
          #include <shadowmap_vertex>
          vec4 p = viewMatrix * worldPosition;
          vec4 other = modelViewMatrix * vec4(position.x > 0.0 ? on : at, 1.0);
          // None before the eye itself.
          there *= smoothstep(0.4, 1.6, -max(p.z, other.z));
          vec2 along = position.x * (p.xy / min(p.z, -0.1) - other.xy / min(other.z, -0.1));
          float far = length(along);
          vec2 axis = far > 0.0001 ? -along / far : vec2(1.0, 0.0);
          float size = 0.09 + 0.5 * pow(old, 0.75) * (0.8 + 0.4 * own);
          p.xy += (axis * position.x + vec2(-axis.y, axis.x) * position.y) * size;
          gl_Position = there > 0.0 ? projectionMatrix * p : vec4(2.0, 2.0, 2.0, 1.0);
          vFogDepth = -p.z;
          // In the measure of its size: half the way between both ends, and the place on the card.
          vLong = -0.25 * far * (p.z + other.z) / size;
          // Who looks along the trail has all its puffs one behind the other: each counts for less then, or they would be a ball of cotton.
          if (way.z > 0.0) there *= mix(0.4, 1.0, smoothstep(0.0, 1.2, vLong));
          vAt = vec2(position.x * (1.0 + vLong), position.y);
          vPuff = vec2(there, own);
        }`,
      fragmentShader: /* glsl */ `
        uniform float opacity;
        uniform float pale;
        uniform vec3 sun;
        uniform vec3 around;
        uniform float skyDay;
        uniform sampler2D grain;
        varying vec2 vAt;
        varying float vLong;
        varying vec2 vPuff;
        #include <common>
        #include <fog_pars_fragment>
        #include <shadowmap_pars_fragment>
        void main() {
          // From the line between both ends, not from its middle: where two puffs meet it is as thick as between.
          float away = length(vec2(max(abs(vAt.x) - max(vLong - 0.3, 0.0), 0.0), vAt.y));
          float wisps = texture2D(grain, vAt * 0.28 + vPuff.y * vec2(7.0, 3.0)).g;
          float soft = 1.0 - smoothstep(0.1, 1.0, away + 1.5 * (0.5 - wisps));
          // By day in the light of the road under it, so it is not pale in the shade of a house; by night as the lamps make it, all of it alike.
          vec3 look = mix(vec3(0.05, 0.046, 0.042), 0.09 * pale * (around + sun * sunShadow()), skyDay);
          gl_FragColor = vec4(look * (0.85 + 0.3 * vPuff.y), opacity * vPuff.x * soft * (1.0 - smoothstep(0.8, 1.0, away)));
          #include <colorspace_fragment>
          #include <fog_fragment>
        }`,
    });
    this.mesh = new Mesh(card, material);
    this.mesh.name = name;
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 0.05;
    this.mesh.raycast = () => {};
  }

  /** Vehicle `i` drives on. `where`: its place at any second, and how big it is there; asked only for the puffs that are new. */
  follow(i: number, seconds: number, where: (seconds: number) => { spot: Spot; size: number }): void {
    this.last = seconds;
    const [thick, late] = this.own[i]!;
    if (!thick) return;
    const [ahead, up, right] = this.pipes[i]!;
    const newest = Math.floor(seconds / this.every - late);
    for (let n = newest; n > newest - PUFFS; n--) {
      const k = i * PUFFS + (((n % PUFFS) + PUFFS) % PUFFS);
      if (this.puff[k] === n) break;
      this.puff[k] = n;
      const birth = (n + late) * this.every;
      const next = where(birth + this.every).spot;
      const [x1, z1] = [next.x, next.z];
      const { spot: { x, y, z, dx, dz }, size } = where(birth);
      const step = Math.hypot(x1 - x, z1 - z);
      this.born.setXYZW(k, x + dx * ahead - dz * right, y + up, z + dz * ahead + dx * right, ((birth % AGAIN_S) + AGAIN_S) % AGAIN_S);
      this.way.setXYZW(k, dx, dz, step < APART_M ? step : 0, thick * size);
      this.born.needsUpdate = this.way.needsUpdate = true;
    }
  }

  /** After all have driven on: so late it is for the smoke. Where nobody has for a while there is none to draw; with null it is gone at once. */
  show(seconds: number | null): void {
    if (seconds === null) this.last = NaN;
    this.mesh.visible = seconds !== null && Math.abs(seconds - this.last) < this.life;
    if (seconds !== null) this.now.value = seconds % AGAIN_S;
  }
}
