import { BufferGeometry, DynamicDrawUsage, Group, InstancedInterleavedBuffer, InstancedMesh, InterleavedBufferAttribute, MeshLambertMaterial, Vector3, Vector4, type Camera, type Color, type IUniform, type Material, type Mesh, type Object3D } from 'three';
import { grainMap } from '../scene/grain';
import { MIRRORED, SKY, withSky } from '../scene/skyLook';
import { sendUsed, Sight, ThingShades, type Caster } from '../scene/thrown';
import type { Moment } from './drive';
import type { Seat } from './gait';
import type { P3 } from './solid';

/** The models of `vehicles.lod*.glb` (`assets`, docs/specification.md "Vehicles"), as the shader counts them. All look to +x, with their right side to +z. */
export const KINDS = ['van', 'hatch', 'suv', 'sedan', 'delivery', 'bus', 'scooter'] as const;
export type Kind = (typeof KINDS)[number];

/** What the file says of a kind, in metres from the road under its middle. */
export interface Measures {
  /** Length, width with the mirrors, height. */
  size: P3;
  /** Without mirrors and handles. */
  body: readonly [long: number, wide: number];
  /** The middle and the radius of each: front left and right, rear left and right; of a scooter the front and the rear one. */
  wheels: readonly (readonly [x: number, y: number, z: number, radius: number])[];
  /** The tyre begins at this share of the radius. */
  rim: number;
  /** The end of the exhaust. */
  pipe: P3;
}
/** Of a scooter also the axis its handlebar turns about, and where somebody sits. */
export interface ScooterMeasures extends Measures, Seat {
  steer: { at: P3; axis: P3 };
}
export type AllMeasures = Record<Exclude<Kind, 'scooter'>, Measures> & { scooter: ScooterMeasures };

/** The numbers of the parts, and of what a face is, as in the files. */
const PART = { frontLeft: 1, frontRight: 2, rearRight: 4, some: 5, others: 6, handlebar: 7 } as const;
const FINISH = { matt: 0, paint: 1, glass: 2, metal: 3, head: 4, tail: 5, amber: 6, display: 7 } as const;
/** What only some of a kind have. */
export const EXTRA = { none: 0, taxi: PART.some, box: PART.some, kota: PART.some, blokM: PART.others } as const;

const SCOOTER = KINDS.indexOf('scooter');
/** The body leans and dips about a line so high over the road. */
const SPRINGS_M = 0.35;

const DRIVEN = /* glsl */ `
  attribute vec2 _part;
  attribute vec4 drive;
  attribute vec4 paint;
  attribute vec3 which;
  uniform vec4 units[${KINDS.length}];
  uniform vec4 hubs[${KINDS.length * 4}];
  uniform float rims[${KINDS.length}];
  uniform vec3 steerAt;
  uniform vec3 steerAxis;
  varying vec3 vLook;
  varying vec3 vPlace;
  varying vec3 vWheel;
  vec2 spun(vec2 p, float a) { float c = cos(a), s = sin(a); return vec2(p.x * c - p.y * s, p.x * s + p.y * c); }
  /** Of the model at rest a point (point 1) or the way a face looks (point 0), as it is on the road. drive: metres rolled, front wheels and body to the right, nose down. */
  vec3 driven(vec3 p, int kind, int part, float point) {
    if (part >= ${PART.frontLeft} && part <= ${PART.rearRight}) {
      vec4 hub = hubs[kind * 4 + part - 1];
      p -= point * hub.xyz;
      p.xy = spun(p.xy, -drive.x / hub.w);
      if (part <= ${PART.frontRight} && kind != ${SCOOTER}) p.xz = spun(p.xz, drive.y);
      p += point * hub.xyz;
    } else {
      p.y -= point * ${SPRINGS_M};
      p.yz = spun(p.yz, drive.z);
      p.xy = spun(p.xy, -drive.w);
      p.y += point * ${SPRINGS_M};
    }
    if (kind == ${SCOOTER} && (part == ${PART.frontLeft} || part == ${PART.handlebar})) {
      p -= point * steerAt;
      p = p * cos(drive.y) - cross(steerAxis, p) * sin(drive.y) + steerAxis * dot(steerAxis, p) * (1.0 - cos(drive.y));
      p += point * steerAt;
    }
    return p;
  }`;

/** Motorcycles have their lamp on by day too, as bright as this: article 107 of law 22/2009, https://pasal.id/peraturan/uu/uu-no-22-tahun-2009/pasal-107 */
const BY_DAY = 1.2;

const STARTS = /* glsl */ `
  #include <color_vertex>
  int kind = int(which.x + 0.5), part = int(_part.x + 0.5);
  vec4 unit = units[kind];
  vPlace = position * unit.w + unit.xyz;
  vec3 looks = normal;
  vWheel = vec3(0.0);
  if (part >= ${PART.frontLeft} && part <= ${PART.rearRight}) {
    vec4 hub = hubs[kind * 4 + part - 1];
    float fast = smoothstep(3.0, 8.0, which.z);
    vWheel = vec3((vPlace.xy - hub.xy) / (hub.w * rims[kind]), 1.0 + fast);
    looks = normalize(mix(looks, vec3(0.0, 0.0, sign(vPlace.z)), 0.8 * fast * (1.0 - step(1.0, length(vWheel.xy)))));
  }
  if (int(_part.y + 0.5) == ${FINISH.paint}) vColor.rgb *= paint.rgb;
  vLook = vec3(_part.y, paint.a, kind == ${SCOOTER} ? ${BY_DAY} : 0.0);`;

/**
 * Paint, glass and lamps mirror the sky. Glass that one sees through (`clear`, the nearest models) holds only some of the four samples of a pixel: the others show the seats and the driver, or what is
 * behind, and nothing has to be drawn in an order. Its colour in the file says how clear it is. Strengths by eye (`assumption`).
 */
const LOOKS = (clear: boolean): string => /* glsl */ `
  int finish = int(vLook.x + 0.5);
  float held = 1.0;
  vec3 shines = vec3(0.0);
  float share = finish == ${FINISH.matt} || finish == ${FINISH.display} ? 0.0 : finish == ${FINISH.paint} ? 0.045 : finish == ${FINISH.glass} ? 0.1 : finish == ${FINISH.metal} ? 0.4 : 0.08;
  if (finish == ${FINISH.glass}) {
    ${clear ? 'held = 0.75 - 0.5 * diffuseColor.r;' : ''}
    diffuseColor.rgb = vec3(0.012, 0.014, 0.016);
  } else {
    // Spokes that turn fast are one blur: drawn one by one they would seem to stand still or to turn back. From the hub (0) to where the tyre begins (1) less and less of it is metal; then comes the lip.
    // Those of a scooter let what is behind them through.
    float rim = length(vWheel.xy);
    float edge = fwidth(rim);
    float fast = max(0.0, vWheel.z - 1.0) * (1.0 - smoothstep(1.0 - edge, 1.0 + edge, rim));
    if (vLook.z == 0.0) {
      diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.06 + 0.12 * (1.0 - smoothstep(0.15, 0.8, rim)) + 0.14 * smoothstep(0.86, 0.9, rim)), fast);
      share = mix(share, 0.1, fast);
    }${clear ? ' else held = 1.0 - 0.75 * fast * smoothstep(0.58, 0.62, rim) * (1.0 - smoothstep(0.9, 0.94, rim));' : ''}
    // Dust from the road up to the knee, less on paint, which is washed, and all round on wheels.
    float spots = texture2D(grain, vec2(vPlace.x + 0.6 * vPlace.z, vPlace.y) / 2.3).g - 0.5;
    float foot = mix(1.0 - smoothstep(0.05, 0.6, vPlace.y + 0.7 * spots), 0.25 + spots, min(vWheel.z, 1.0));
    diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * 0.6 + vec3(0.035, 0.029, 0.021), foot * (finish == ${FINISH.paint} ? 0.35 : 0.5));
  }
  if (share > 0.0) {
    vec4 skyIn = mirrored(normalize(vViewPosition), normalize(vNormal), share);
    diffuseColor.rgb *= 1.0 - skyIn.a;
    shines = skyIn.rgb / held;
  }
  if (finish == ${FINISH.head}) shines += vColor.rgb * max(night, vLook.z);
  if (finish == ${FINISH.tail}) shines += vColor.rgb * (0.4 * night + 2.4 * vLook.y);
  if (finish == ${FINISH.display}) shines += vColor.rgb * 1.5;
  diffuseColor.a = opacity * held;`;

function vehicleMaterial(uniforms: Record<string, IUniform>, clear: boolean): MeshLambertMaterial {
  const material = new MeshLambertMaterial({ vertexColors: true, transparent: true, alphaToCoverage: clear });
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms, { grain: { value: grainMap() } });
    withSky(shader.uniforms);
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>\n${DRIVEN}`)
      .replace('#include <color_vertex>', STARTS)
      .replace('#include <beginnormal_vertex>', 'vec3 objectNormal = driven(looks, kind, part, 0.0);')
      // What this one does not have shrinks to a point, which is not drawn.
      .replace('#include <begin_vertex>', `vec3 transformed = (part == ${PART.some} || part == ${PART.others}) && part != int(which.y + 0.5) ? vec3(0.0) : driven(vPlace, kind, part, 1.0);`);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `uniform float night;\nuniform sampler2D grain;\nvarying vec3 vLook;\nvarying vec3 vPlace;\nvarying vec3 vWheel;\n#include <common>${SKY}${MIRRORED}`)
      .replace('#include <color_fragment>', `#include <color_fragment>\n${LOOKS(clear)}`)
      .replace('#include <emissivemap_fragment>', '')
      .replace('#include <lights_fragment_end>', `${SPARKS}\ntotalEmissiveRadiance += shines;`);
  };
  material.customProgramCacheKey = () => `vehicle ${clear}`;
  return material;
}

/** The sun itself in the paint and the glass, where it shines on them: a small spark and, on the paint, a wide soft one. */
const SPARKS = /* glsl */ `
  #include <lights_fragment_end>
  if (share > 0.0) {
    float at = max(dot(reflect(-normalize(vViewPosition), normal), normalize((viewMatrix * vec4(skySun, 0.0)).xyz)), 0.0);
    shines += reflectedLight.directDiffuse / max(diffuseColor.rgb, 0.004) * (2.5 * pow(at, 700.0) + (finish == ${FINISH.paint} ? 0.05 * pow(at, 14.0) : 0.0)) / held;
  }`;

/** Of each one in a draw: `drive`; its paint and brake lamps; its kind, what only some have, and metres a second. */
const OWN = [['drive', 4], ['paint', 4], ['which', 3]] as const;
const OWN_SIZE = 11;

/** All vehicles of one file, one draw for each kind; filled anew for each frame. */
export class Level {
  readonly group = new Group();
  readonly material: MeshLambertMaterial;
  private readonly draws: { mesh: InstancedMesh; own: InstancedInterleavedBuffer; unit: Vector4 }[];

  /** `many`: of each kind, at most. `finest`: of the file whose glass is clear. */
  constructor(root: Object3D, many: Readonly<Record<Kind, number>>, measures: AllMeasures, night: IUniform<number>, finest = false) {
    root.updateMatrixWorld(true);
    const units: Vector4[] = [];
    const { wheels: [front, rear], steer } = measures.scooter;
    const hubs = KINDS.flatMap((kind) => (kind === 'scooter' ? [front!, front!, rear!, rear!] : measures[kind].wheels)).map((hub) => new Vector4(...hub));
    this.material = vehicleMaterial({ night, units: { value: units }, hubs: { value: hubs }, rims: { value: KINDS.map((kind) => measures[kind].rim) }, steerAt: { value: new Vector3(...steer.at) }, steerAxis: { value: new Vector3(...steer.axis).normalize() } }, finest);
    this.draws = KINDS.map((kind) => {
      const from = root.getObjectByName(kind) as Mesh;
      // The files keep places in small whole numbers, and here how large and where those are.
      const e = from.matrixWorld.elements;
      const unit = new Vector4(e[12], e[13], e[14], e[0]);
      units.push(unit);
      const geometry = new BufferGeometry().setIndex(from.geometry.index);
      for (const [name, attribute] of Object.entries(from.geometry.attributes)) geometry.setAttribute(name, attribute);
      const most = Math.max(1, many[kind]);
      const own = new InstancedInterleavedBuffer(new Float32Array(most * OWN_SIZE), OWN_SIZE);
      own.setUsage(DynamicDrawUsage);
      let offset = 0;
      for (const [name, size] of OWN) {
        geometry.setAttribute(name, new InterleavedBufferAttribute(own, size, offset));
        offset += size;
      }
      const mesh = new InstancedMesh(geometry, this.material, most);
      mesh.name = `drive-${kind}`;
      mesh.instanceMatrix.setUsage(DynamicDrawUsage);
      mesh.frustumCulled = false;
      mesh.receiveShadow = true;
      mesh.renderOrder = -0.32;
      mesh.raycast = () => {};
      mesh.count = 0;
      return { mesh, own, unit };
    });
    this.group.add(...this.draws.map(({ mesh }) => mesh));
  }

  /** Of a kind at rest, in metres. */
  corners(kind: Kind): Vector3[] {
    const { mesh, unit: { x, y, z, w } } = this.draws[KINDS.indexOf(kind)]!;
    const position = mesh.geometry.getAttribute('position');
    return Array.from({ length: position.count }, (_, i) => new Vector3().fromBufferAttribute(position, i).multiplyScalar(w).add(new Vector3(x, y, z)));
  }

  /** The middle of its head lamps on the left and on the right. */
  lamps(kind: Kind): [Vector3, Vector3] {
    const finish = this.draws[KINDS.indexOf(kind)]!.mesh.geometry.getAttribute('_part');
    const lit = this.corners(kind).filter((_, i) => finish.getY(i) === FINISH.head);
    return [-1, 1].map((side) => {
      const own = lit.filter(({ z }) => z * side > 0);
      return own.reduce((sum, p) => sum.addScaledVector(p, 1 / own.length), new Vector3());
    }) as [Vector3, Vector3];
  }

  clear(): void {
    for (const { mesh } of this.draws) mesh.count = 0;
  }

  add(kind: Kind, place: ArrayLike<number>, { gone, speed, steer, lean, dip, brakes }: Moment, tint: Color, extra: number): void {
    const k = KINDS.indexOf(kind);
    const { mesh, own } = this.draws[k]!;
    const n = mesh.count++;
    (mesh.instanceMatrix.array as Float32Array).set(place, n * 16);
    (own.array as Float32Array).set([gone, steer, kind === 'scooter' ? 0 : lean, dip, tint.r, tint.g, tint.b, brakes, k, extra, speed], n * OWN_SIZE);
  }

  send(): void {
    for (const { mesh, own } of this.draws) sendUsed(mesh, own);
  }

  dispose(): void {
    this.material.dispose();
    for (const { mesh } of this.draws) {
      mesh.geometry.dispose();
      mesh.dispose();
    }
  }
}

/** What of a kind throws a shadow: its body up to the sill of its windows, and over that a box as long as what is there halfway up. */
export function casterOf(corners: readonly Vector3[], { size: [, , top], body: [, wide], wheels }: Measures): Caster {
  const over = (y: number): [middle: number, half: number] => {
    const xs = corners.filter((p) => p.y > y && Math.abs(p.z) < wide / 2 + 0.01).map(({ x }) => x);
    const [back, front] = [Math.min(...xs), Math.max(...xs)];
    return [(front + back) / 2, (front - back) / 2];
  };
  const sill = 0.6 * top;
  const [body, low, high] = [over(0), over(sill + 0.12), over(0.93 * top)];
  return { low: [body[0], body[1] - 0.05, wide / 2 - 0.03, sill], high: [(low[0] + high[0]) / 2, (low[1] + high[1]) / 2, 0.42 * wide, top - 0.02], under: 0.6 * wheels[0]![3] };
}

/** Sixteen numbers of a matrix: the place of something so big that looks to +x and leans over to its right with all it has. */
export function placeOf({ x, y, z, dx, dz, slope }: Moment, size: number, lean: number, out: Float32Array): Float32Array {
  const [c, s] = [Math.cos(lean) * size, Math.sin(lean) * size];
  // The road rises by so little that its slope is an angle.
  out.set([dx * size, slope * size, dz * size, 0, -dz * s - dx * slope * c, c, dx * s - dz * slope * c, 0, -dz * c, -s, dx * c, 0, x, y, z, 1]);
  return out;
}

/** From these distances on the next coarser file is good enough: on a computer, and on a phone, which has no finest one. */
const LEVELS_M = [[25, 60], [0, 35]] as const;

/** Everything that drives, in three sizes: the finest near the camera, the coarsest far off. */
export class Fleet {
  readonly group = new Group();
  readonly measures: AllMeasures;
  readonly sight = new Sight();
  readonly shades: ThingShades;
  readonly lamps: Record<Kind, [Vector3, Vector3]>;
  /** The finest one first; it comes last, and never on a phone. */
  readonly levels: [Level | null, Level, Level];
  private readonly many: Readonly<Record<Kind, number>>;
  private readonly night: IUniform<number>;
  private readonly reach: readonly [number, number];
  private readonly casters: Record<Kind, Caster>;
  private readonly place = new Float32Array(16);
  private readonly upright = new Float32Array(16);

  /** `files`: the second and the third size. `many`: of each kind at most so many drive. */
  constructor(files: readonly [Object3D, Object3D], many: Readonly<Record<Kind, number>>, night: IUniform<number>, light: boolean) {
    const of = <T,>(value: (kind: Kind) => T): Record<Kind, T> => Object.fromEntries(KINDS.map((kind) => [kind, value(kind)])) as Record<Kind, T>;
    [this.many, this.night, this.reach] = [many, night, LEVELS_M[light ? 1 : 0]];
    this.measures = of((kind) => files[0].getObjectByName(kind)!.userData) as unknown as AllMeasures;
    const [middle, coarse] = files.map((file) => new Level(file, many, this.measures, night)) as [Level, Level];
    this.levels = [null, middle, coarse];
    this.casters = of((kind) => casterOf(coarse.corners(kind), this.measures[kind]));
    this.lamps = of((kind) => coarse.lamps(kind));
    this.shades = new ThingShades('traffic-shades', KINDS.reduce((sum, kind) => sum + many[kind], 0));
    this.group.add(middle.group, coarse.group, this.shades.mesh);
  }

  /** The finest size, made of its file. */
  finest(root: Object3D): Level {
    return new Level(root, this.many, this.measures, this.night, true);
  }

  /** From now on it is drawn; null: no longer. */
  show(finest: Level | null): void {
    if (this.levels[0]) this.group.remove(this.levels[0].group);
    this.levels[0] = finest;
    if (finest) this.group.add(finest.group);
  }

  get materials(): Material[] {
    return this.levels.flatMap((level) => level?.material ?? []);
  }

  /** Begins a frame. */
  look(camera: Camera): void {
    this.sight.look(camera, this.group);
    this.shades.mesh.count = 0;
    for (const level of this.levels) level?.clear();
  }

  /** Its place as `placeOf` gives it, until the next one comes; null where nobody sees it. */
  add(kind: Kind, now: Moment, size: number, tint: Color, extra: number): Float32Array | null {
    const [long, , high] = this.measures[kind].size;
    if (size <= 0 || !this.sight.has(now.x, now.y, now.z, high / 1.8, long / 2)) return null;
    // To its nearest end, for a bus is as long as three cars.
    const far = this.sight.far(now.x, now.y, now.z) - Math.max(0, long / 2 - 2.5);
    const level = (far < this.reach[0] && this.levels[0]) || this.levels[far < this.reach[1] ? 1 : 2];
    const place = placeOf(now, size, kind === 'scooter' ? now.lean : 0, this.place);
    level.add(kind, place, now, tint, extra);
    this.shades.add(placeOf(now, size, 0, this.upright), this.casters[kind]);
    return place;
  }

  send(): void {
    for (const level of this.levels) level?.send();
    this.shades.send();
  }

  /** The finest one belongs to whoever has made it. */
  dispose(): void {
    for (const level of this.levels.slice(1)) level!.dispose();
    this.shades.mesh.geometry.dispose();
    (this.shades.mesh.material as Material).dispose();
    this.shades.mesh.dispose();
  }
}
