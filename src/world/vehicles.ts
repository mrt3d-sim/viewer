import { BufferAttribute, BufferGeometry, DoubleSide, DynamicDrawUsage, Group, InstancedInterleavedBuffer, InstancedMesh, InterleavedBufferAttribute, MeshLambertMaterial, Vector3, Vector4, type Camera, type Color, type IUniform, type Material, type Mesh, type Object3D } from 'three';
import { grainMap } from '../scene/grain';
import { MIRRORED, SKY, withSky } from '../scene/skyLook';
import { sendUsed, Sight, ThingShades, type Caster } from '../scene/thrown';
import { comeIn } from '../scene/warmUp';
import type { Moment } from './drive';
import type { P3 } from './solid';

/** The models of `vehicles.lod*.glb` (`assets`, docs/specification.md "Vehicles"), as the shader counts them. All look to +x, with their right side to +z. */
export const KINDS = ['van', 'hatch', 'suv', 'sedan', 'delivery', 'bus', 'scooter'] as const;
export type Kind = (typeof KINDS)[number];
/** Who rides the scooters, in the same files and at the place of the scooter. */
export const RIDERS = ['rider-man', 'rider-woman'] as const;
export type Rider = (typeof RIDERS)[number];
const MODELS = [...KINDS, ...RIDERS] as const;
/** So many of each at most. */
export type Many = Readonly<Record<Kind | Rider, number>>;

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
/** Of a scooter also the axis its handlebar turns about. */
export interface ScooterMeasures extends Measures {
  steer: { at: P3; axis: P3 };
}
export type AllMeasures = Record<Exclude<Kind, 'scooter'>, Measures> & { scooter: ScooterMeasures };

/** The numbers of the parts, and of what a face is, as in the files. */
const PART = { frontLeft: 1, frontRight: 2, rearRight: 4, some: 5, others: 6, handlebar: 7, driver: 8 } as const;
const FINISH = { matt: 0, paint: 1, glass: 2, metal: 3, head: 4, tail: 5, amber: 6, display: 7, inside: 8, jacket: 9, trousers: 10, helmet: 11 } as const;
/** What only some of a kind have. */
export const EXTRA = { none: 0, taxi: PART.some, box: PART.some, kota: PART.some, blokM: PART.others } as const;

const [SEDAN, SCOOTER, BUS] = (['sedan', 'scooter', 'bus'] as const).map((kind) => KINDS.indexOf(kind));
/** The body leans and dips about a line so high over the road. */
const SPRINGS_M = 0.35;

const DRIVEN = /* glsl */ `
  attribute vec2 _part;
  attribute vec4 drive;
  attribute vec4 paint;
  attribute vec4 which;
  uniform vec4 units[${MODELS.length}];
  uniform vec4 hubs[${KINDS.length * 4}];
  uniform float rims[${KINDS.length}];
  uniform vec3 steerAt;
  uniform vec3 steerAxis;
  uniform bool coarse;
  varying vec4 vLook;
  varying vec3 vPlace;
  varying vec3 vWheel;
  /** A colour as one number, the way it is written in hexadecimal. */
  vec3 dyed(float hex) { return pow(vec3(floor(hex / 65536.0), mod(floor(hex / 256.0), 256.0), mod(hex, 256.0)) / 255.0, vec3(2.2)); }
  vec2 spun(vec2 p, float a) { float c = cos(a), s = sin(a); return vec2(p.x * c - p.y * s, p.x * s + p.y * c); }
  /** Of the model at rest a point (point 1) or the way a face looks (point 0), as it is on the road. drive: metres rolled, front wheels and body to the right, nose down. */
  vec3 driven(vec3 p, int kind, int part, float point) {
    if (part >= ${PART.frontLeft} && part <= ${PART.rearRight}) {
      vec4 hub = hubs[kind * 4 + part - 1];
      p -= point * hub.xyz;
      // The two coarser files leave out what a tyre at rest hides, so there only what looks outwards turns: else one sees through the tyre half of the time.
      if (!coarse || kind == ${SCOOTER} || normal.z * hub.z > 0.5 * abs(hub.z)) p.xy = spun(p.xy, -drive.x / hub.w);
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
    vWheel = vec3(spun(vPlace.xy - hub.xy, -drive.x / hub.w) / (hub.w * rims[kind]), 1.0 + fast);
    looks = normalize(mix(looks, vec3(0.0, 0.0, sign(vPlace.z)), 0.8 * fast * (1.0 - step(1.0, length(vWheel.xy)))));
  }
  int finish = int(_part.y + 0.5);
  // The plates, all blank: nothing else of a body is matt and so bright. Yellow for who carries passengers, white for private cars, and on some old one still the black of before:
  // article 45 of regulation 7/2021 of the police, https://peraturan.bpk.go.id/Download/219643/Perpol%20No.%207%20th%202021%20ttg%20regident.pdf
  if (kind < ${KINDS.length} && part == 0 && finish == ${FINISH.matt} && vColor.g > 0.55) vColor.rgb = kind == ${BUS} || kind == ${SEDAN} && int(which.y + 0.5) == ${EXTRA.taxi} ? vec3(0.55, 0.36, 0.03) : which.w > 0.88 ? vec3(0.02) : vec3(0.42);
  // Of a rider: the jacket, and in the place of what drives the trousers and the helmet.
  if (finish == ${FINISH.paint} || finish == ${FINISH.jacket}) vColor.rgb *= paint.rgb;
  if (finish == ${FINISH.trousers}) vColor.rgb *= dyed(drive.x);
  if (finish == ${FINISH.helmet}) vColor.rgb *= dyed(drive.y);
  // The bus is the one with lamps inside; a newer car has lamps for the day.
  vLook = vec4(_part.y, paint.a, kind == ${SCOOTER} ? ${BY_DAY} : kind == ${BUS} ? -1.0 : 0.45 * step(which.w, 0.35), which.w);`;

/** From the middle of the road to the fronts of the houses, metres. */
const FRONTS_M = 38;
/** What paint and glass show, seen from where they are: the road, trees and two rows of houses along it, each as high and as bright as its number says, and the sky over their roofs. By eye (`assumption`). */
const AROUND = /* glsl */ `
  /** Of stripes from a to b, one in each unit, what a pixel so wide sees; from afar their mean. */
  float stripes(float x, float a, float b, float px) {
    float at = fract(x);
    return mix(smoothstep(a - px, a + px, at) * (1.0 - smoothstep(b - px, b + px, at)), b - a, smoothstep(0.1, 0.5, px));
  }
  vec3 around(vec3 way, float fine) {
    vec3 here = cameraPosition - (vec4(vViewPosition, 0.0) * viewMatrix).xyz;
    // Where that way meets the fronts: metres along them and over the road; px: as much of them as a pixel shows.
    float off = ${FRONTS_M.toFixed(1)} / max(abs(way.z), 0.01);
    vec2 at = vec2(here.x + way.x * off, way.y * off);
    float px = max(fine * off, 0.05);
    float vague = smoothstep(4.0, 25.0, px);
    float which = fract(sin(floor(at.x / 44.0) * 12.9898 + (way.z > 0.0 ? 4.1 : 0.0)) * 43758.5453);
    float roof = mix(10.0 + 120.0 * which * which, 45.0, vague);
    float over = smoothstep(roof - px, roof + px, at.y);
    vec3 street = vec3(0.0);
    if (over < 1.0) {
      vec3 wall = mix(vec3(0.24, 0.26, 0.29), vec3(0.62, 0.58, 0.52), mix(fract(which * 7.3), 0.5, vague));
      wall *= 1.0 - 0.6 * stripes(at.y / 3.8, 0.25, 0.8, px / 3.8) * stripes(at.x / 3.2, 0.12, 0.88, px / 3.2);
      // A tree every eleven metres, each as high as its number says, with the houses between them; under them a hedge.
      float tree = at.x / 11.0, tall = 7.0 + 5.0 * fract(sin(floor(tree) * 78.233 + (way.z > 0.0 ? 2.7 : 0.0)) * 43758.5453);
      float crown = length(vec2((fract(tree) - 0.5) * 2.4, (at.y / tall - 0.62) * 2.5)) + 0.9 * (textureLod(skyNoise, at / 14.0, 1.0).g - 0.5);
      float green = max(1.0 - smoothstep(0.95 - 0.2 * px, 1.0 + 0.2 * px, crown), 1.0 - smoothstep(1.3 - px, 1.3 + px, at.y));
      street = mix(vec3(0.17 - 0.08 * smoothstep(0.2, 0.9, -way.y)), mix(wall, vec3(0.08, 0.105, 0.05), green), smoothstep(-px, px, at.y));
      float far = min(abs(way.x) * off, 1.5 / max(-way.y, 0.001));
      street = mix(dot(skyHorizon, vec3(0.3, 0.6, 0.1)) * street, skyHorizon, 1.0 - exp(-far / 500.0));
    }
    return over > 0.0 ? mix(street, skyLook(way), over) : street;
  }`;

/** `closed`: glass is a dark skin. `spokes`: those of a scooter that turn let what is behind them through, on some of the four samples of a pixel. `glass`: only that, mixed with what one sees through it. */
type Look = 'closed' | 'spokes' | 'glass';

/** Paint, glass and lamps mirror what is round them. The colour of glass in the file says how clear it is. Strengths by eye (`assumption`). */
const LOOKS = (look: Look): string => /* glsl */ `
  int finish = int(vLook.x + 0.5);
  float held = 1.0;
  vec3 shines = vec3(0.0);
  bool smooth_ = finish == ${FINISH.paint} || finish == ${FINISH.helmet};
  float share = smooth_ ? 0.13 : finish == ${FINISH.glass} ? 0.18 : finish == ${FINISH.metal} || finish == ${FINISH.head} ? 0.4 : finish == ${FINISH.tail} || finish == ${FINISH.amber} ? 0.08 : 0.0;
  if (finish == ${FINISH.glass}) {
    // Of the window on the far side one sees the inner face: it takes light and mirrors nothing.
    ${look === 'glass' ? 'held = 0.93 - (diffuseColor.r > 0.98 ? 0.73 : 0.55) * diffuseColor.r; if (!gl_FrontFacing) share = 0.0;' : ''}
    diffuseColor.rgb = vec3(0.012, 0.014, 0.016);
  } else if (finish != ${FINISH.inside}) {
    // Spokes that turn fast are one blur: drawn one by one they would seem to stand still or to turn back. From the hub (0) to where the tyre begins (1): the cap, the dark ring of the bolts, the spokes
    // with the gaps between them, the lip. Turned metal shines towards two sides, wherever its spokes are.
    // Those of a scooter let what is behind them through.
    float rim = length(vWheel.xy);
    float edge = fwidth(rim);
    float fast = max(0.0, vWheel.z - 1.0) * (1.0 - smoothstep(1.0 - edge, 1.0 + edge, rim));
    if (vLook.z < 1.0) {
      float rings = 0.045 + 0.13 * (1.0 - smoothstep(0.2, 0.24, rim)) + 0.12 * smoothstep(0.3, 0.42, rim) * (1.0 - smoothstep(0.6, 0.84, rim)) + 0.22 * smoothstep(0.87, 0.9, rim);
      float glint = pow(abs(dot(vWheel.xy, vec2(0.42, 0.9))) / max(rim, 0.01), 8.0);
      diffuseColor.rgb = mix(diffuseColor.rgb, vec3(rings * (0.7 + 1.3 * glint)), 0.85 * fast);
      share = mix(share, 0.1, fast);
    }${look === 'spokes' ? ' else held = 1.0 - 0.75 * fast * smoothstep(0.58, 0.62, rim) * (1.0 - smoothstep(0.9, 0.94, rim));' : ''}
    // Dust from the road, on one that has not been washed for long up to the windows, and in traces of rain; all round on wheels. Near the road there is less light too.
    float spots = texture2D(grain, vec2(vPlace.x + 0.6 * vPlace.z, vPlace.y) / 2.3).g - 0.5;
    float traces = texture2D(grain, vec2((vPlace.x + vPlace.z) / 1.1, vPlace.y / 7.0)).g - 0.5;
    float dirty = finish == ${FINISH.paint} ? 0.25 + 0.75 * vLook.w : 0.6;
    float foot = 1.0 - smoothstep(0.1, 0.55 + 0.7 * dirty, vPlace.y + 0.8 * spots + 0.6 * traces);
    foot = mix(max((0.45 + 0.4 * dirty) * foot, 0.35 * dirty * smoothstep(-0.02, 0.2, traces + 0.5 * spots)), 0.12 + 0.5 * spots, min(vWheel.z, 1.0));
    diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * 0.45 + vec3(0.06, 0.05, 0.037), clamp(foot, 0.0, 1.0)) * mix(0.68, 1.0, smoothstep(0.08, 0.6, vPlace.y));
  }
  // Rubber and plastic that stand in the sun for years are no longer black.
  if (finish == ${FINISH.matt}) diffuseColor.rgb += 0.02;
  vec4 way = mirrorWay(normalize(vViewPosition), normalize(vNormal), share);
  float fine = length(fwidth(way.xyz));
  if (share > 0.0) {
    diffuseColor.rgb *= 1.0 - way.a;
    shines = way.a * around(way.xyz, fine) / held;
    // Bent metal shows a little of everything round it, so hardly any of the blue of the sky; tinted glass takes half of it.
    shines = mix(vec3(dot(shines, vec3(0.3, 0.6, 0.1))), shines, smooth_ ? 1.0 : finish == ${FINISH.glass} ? 0.5 : 0.25);
  }
  // Below 0 it stands parked, with all lamps off.
  if (vLook.y >= 0.0) {
    if (finish == ${FINISH.head}) shines += vColor.rgb * max(night, vLook.z);
    if (finish == ${FINISH.tail}) shines += vColor.rgb * (0.4 * night + 2.4 * vLook.y);
  }
  if (finish == ${FINISH.display}) shines += vColor.rgb * 1.5;
  if (finish == ${FINISH.inside} && vLook.z < 0.0) shines += 0.2 * night * diffuseColor.rgb * vec3(1.0, 0.9, 0.74);
  diffuseColor.a = opacity * held;`;

function vehicleMaterial(uniforms: Record<string, IUniform>, look: Look): MeshLambertMaterial {
  const material = new MeshLambertMaterial({ vertexColors: true, transparent: true, alphaToCoverage: look === 'spokes', ...(look === 'glass' && { side: DoubleSide, forceSinglePass: true, depthWrite: false }) });
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms, { grain: { value: grainMap() } });
    withSky(shader.uniforms);
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>\n${DRIVEN}`)
      .replace('#include <color_vertex>', STARTS)
      .replace('#include <beginnormal_vertex>', 'vec3 objectNormal = driven(looks, kind, part, 0.0);')
      // What this one does not have shrinks to a point, which is not drawn.
      .replace('#include <begin_vertex>', `vec3 transformed = (part == ${PART.some} || part == ${PART.others}) && part != int(which.y + 0.5) || part == ${PART.driver} && paint.a < 0.0 ? vec3(0.0) : driven(vPlace, kind, part, 1.0);`);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `uniform float night;\nuniform sampler2D grain;\nvarying vec4 vLook;\nvarying vec3 vPlace;\nvarying vec3 vWheel;\n#include <common>${SKY}${MIRRORED}`)
      .replace('void main() {', `${AROUND}\nvoid main() {`)
      .replace('#include <color_fragment>', `#include <color_fragment>\n${LOOKS(look)}`)
      .replace('#include <emissivemap_fragment>', '')
      .replace('#include <lights_fragment_end>', `${SPARKS}\ntotalEmissiveRadiance += shines;`);
  };
  material.customProgramCacheKey = () => `vehicle ${look}`;
  return material;
}

/** The sun itself in the paint and the glass, where it shines on them: a small spark and, on the paint, a wide soft one. Behind the glass the roof keeps it out, and half of the sky. */
const SPARKS = /* glsl */ `
  #include <lights_fragment_end>
  if (finish == ${FINISH.inside}) {
    reflectedLight.directDiffuse = vec3(0.0);
    reflectedLight.indirectDiffuse *= 0.5;
  }
  if (share > 0.0) {
    float at = max(dot(reflect(-normalize(vViewPosition), normal), normalize((viewMatrix * vec4(skySun, 0.0)).xyz)), 0.0);
    shines += reflectedLight.directDiffuse / max(diffuseColor.rgb, 0.004) * (2.5 * pow(at, 700.0) + (smooth_ ? 0.05 * pow(at, 14.0) : 0.0)) / held;
  }`;

/** Of each one in a draw: `drive`; its paint and brake lamps; its kind, what only some have, metres a second and how dirty it is. */
const OWN = [['drive', 4], ['paint', 4], ['which', 4]] as const;
const OWN_SIZE = 12;

/** The triangles of a model that are not of glass, and those that are. */
function apart({ index, attributes }: BufferGeometry): [solid: BufferAttribute, glass: BufferAttribute] {
  const corners: [number[], number[]] = [[], []];
  for (let i = 0; i < index!.count; i++) corners[attributes['_part']!.getY(index!.getX(i)) === FINISH.glass ? 1 : 0].push(index!.getX(i));
  return corners.map((list) => new BufferAttribute(new Uint16Array(list), 1)) as [BufferAttribute, BufferAttribute];
}

/** All vehicles of one file, one draw for each kind and one for its glass, which comes after all that one sees through it; filled anew for each frame. */
export class Level {
  readonly group = new Group();
  private readonly materials: { solid: Material; glass: Material | null };
  private readonly draws: { mesh: InstancedMesh; panes: InstancedMesh | null; own: InstancedInterleavedBuffer; unit: Vector4 }[];

  /** `many`: of each kind, at most. `size`: 0 is the finest one; the coarsest has nothing behind its windows. */
  constructor(root: Object3D, many: Many, measures: AllMeasures, night: IUniform<number>, size: 0 | 1 | 2) {
    root.updateMatrixWorld(true);
    const units: Vector4[] = [];
    const { wheels: [front, rear], steer } = measures.scooter;
    const hubs = KINDS.flatMap((kind) => (kind === 'scooter' ? [front!, front!, rear!, rear!] : measures[kind].wheels)).map((hub) => new Vector4(...hub));
    const uniforms = { night, units: { value: units }, hubs: { value: hubs }, rims: { value: KINDS.map((kind) => measures[kind].rim) }, steerAt: { value: new Vector3(...steer.at) }, steerAxis: { value: new Vector3(...steer.axis).normalize() }, coarse: { value: size > 0 } };
    this.materials = { solid: vehicleMaterial(uniforms, size ? 'closed' : 'spokes'), glass: size < 2 ? vehicleMaterial(uniforms, 'glass') : null };
    this.draws = MODELS.map((model) => {
      const from = root.getObjectByName(model) as Mesh;
      // The files keep places in small whole numbers, and here how large and where those are.
      const e = from.matrixWorld.elements;
      const unit = new Vector4(e[12], e[13], e[14], e[0]);
      units.push(unit);
      const most = Math.max(1, many[model]);
      const own = new InstancedInterleavedBuffer(new Float32Array(most * OWN_SIZE), OWN_SIZE);
      own.setUsage(DynamicDrawUsage);
      const draw = (name: string, index: BufferAttribute | null, material: Material, renderOrder: number): InstancedMesh => {
        const geometry = new BufferGeometry().setIndex(index);
        for (const [name, attribute] of Object.entries(from.geometry.attributes)) geometry.setAttribute(name, attribute);
        let offset = 0;
        for (const [name, size] of OWN) {
          geometry.setAttribute(name, new InterleavedBufferAttribute(own, size, offset));
          offset += size;
        }
        const mesh = new InstancedMesh(geometry, material, most);
        mesh.name = `${name}-${model}`;
        mesh.frustumCulled = false;
        mesh.receiveShadow = true;
        mesh.renderOrder = renderOrder;
        mesh.raycast = () => {};
        mesh.count = 0;
        this.group.add(mesh);
        return mesh;
      };
      const { solid, glass } = this.materials;
      const [body, clear] = glass ? apart(from.geometry) : [from.geometry.index, null];
      const mesh = draw('drive', body, solid, -0.32);
      mesh.instanceMatrix.setUsage(DynamicDrawUsage);
      // After the panes of the street, before the smoke.
      const panes = glass && clear?.count ? draw('glass', clear, glass, -0.05) : null;
      if (panes) panes.instanceMatrix = mesh.instanceMatrix;
      return { mesh, panes, own, unit };
    });
  }

  setOpacity(opacity: number): void {
    comeIn(this.materials.solid, opacity);
    if (this.materials.glass) this.materials.glass.opacity = opacity;
  }

  /** Of a model at rest, in metres. */
  corners(model: Kind | Rider): Vector3[] {
    const { mesh, unit: { x, y, z, w } } = this.draws[MODELS.indexOf(model)]!;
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

  add({ kind, tint, extra, dirt, rider, parked }: Looks, place: ArrayLike<number>, { gone, speed, steer, lean, dip, brakes }: Moment): void {
    const put = (model: Kind | Rider, drive: readonly number[], { r, g, b }: Color, lit: number, extra: number, speed: number, dirt: number): void => {
      const k = MODELS.indexOf(model);
      const { mesh, own } = this.draws[k]!;
      const n = mesh.count++;
      (mesh.instanceMatrix.array as Float32Array).set(place, n * 16);
      (own.array as Float32Array).set([...drive, r, g, b, lit, k, extra, speed, dirt], n * OWN_SIZE);
    };
    put(kind, [gone, steer, kind === 'scooter' ? 0 : lean, dip], tint, parked ? -1 : brakes, extra, speed, dirt);
    if (rider) put(rider.who, [rider.trousers, rider.helmet, 0, 0], rider.jacket, 0, EXTRA.none, 0, 0);
  }

  send(): void {
    for (const { mesh, panes, own } of this.draws) {
      sendUsed(mesh, own);
      if (panes) [panes.count, panes.visible] = [mesh.count, mesh.visible];
    }
  }

  dispose(): void {
    this.materials.solid.dispose();
    this.materials.glass?.dispose();
    for (const mesh of this.group.children as InstancedMesh[]) {
      mesh.geometry.dispose();
      mesh.dispose();
    }
  }
}

/** One of a kind, as one sees it. */
export interface Looks {
  kind: Kind;
  tint: Color;
  /** Of `EXTRA`. */
  extra: number;
  /** 0: washed today, 1: not for weeks. */
  dirt: number;
  /** Nobody is in it, and no lamp is on. */
  parked?: true;
  /** On a scooter. The two colours as numbers: 0xRRGGBB. */
  rider?: { who: Rider; jacket: Color; trousers: number; helmet: number };
}

/** Along a model, of what is higher than y and no farther to its side than `wide`. */
function over(corners: readonly Vector3[], y: number, wide = Infinity): [middle: number, half: number] {
  const xs = corners.filter((p) => p.y > y && Math.abs(p.z) < wide).map(({ x }) => x);
  const [back, front] = [Math.min(...xs), Math.max(...xs)];
  return [(front + back) / 2, (front - back) / 2];
}

/** What of a kind throws a shadow: its body up to the sill of its windows, and over that a box as long as what is there halfway up. */
export function casterOf(corners: readonly Vector3[], { size: [, , top], body: [, wide], wheels }: Measures): Caster {
  const sill = 0.6 * top;
  const [body, low, high] = [0, sill + 0.12, 0.93 * top].map((y) => over(corners, y, wide / 2 + 0.01)) as [[number, number], [number, number], [number, number]];
  return { low: [body[0], body[1] - 0.05, wide / 2 - 0.03, sill], high: [(low[0] + high[0]) / 2, (low[1] + high[1]) / 2, 0.42 * wide, top - 0.02], under: 0.6 * wheels[0]![3] };
}

/** A scooter is narrow under its handlebar, and on its seat, so high, sits somebody. */
const SEAT_M = 0.78;
export function riddenOf(scooter: readonly Vector3[], rider: readonly Vector3[]): Caster {
  return { low: [...over(scooter, 0), 0.15, SEAT_M], high: [...over(rider, SEAT_M + 0.15), 0.21, Math.max(...rider.map(({ y }) => y))], under: 0.08 };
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
  private readonly many: Many;
  private readonly night: IUniform<number>;
  private readonly reach: readonly [number, number];
  private readonly casters: Record<Kind, Caster>;
  private readonly place = new Float32Array(16);
  private opacity = 0;

  /** `files`: the second and the third size. */
  constructor(files: readonly [Object3D, Object3D], many: Many, night: IUniform<number>, light: boolean) {
    const of = <T,>(value: (kind: Kind) => T): Record<Kind, T> => Object.fromEntries(KINDS.map((kind) => [kind, value(kind)])) as Record<Kind, T>;
    [this.many, this.night, this.reach] = [many, night, LEVELS_M[light ? 1 : 0]];
    this.measures = of((kind) => files[0].getObjectByName(kind)!.userData) as unknown as AllMeasures;
    const [middle, coarse] = [new Level(files[0], many, this.measures, night, 1), new Level(files[1], many, this.measures, night, 2)];
    this.levels = [null, middle, coarse];
    this.casters = { ...of((kind) => casterOf(coarse.corners(kind), this.measures[kind])), scooter: riddenOf(coarse.corners('scooter'), coarse.corners('rider-man')) };
    this.lamps = of((kind) => coarse.lamps(kind));
    this.shades = new ThingShades('traffic-shades', KINDS.reduce((sum, kind) => sum + many[kind], 0));
    this.group.add(middle.group, coarse.group, this.shades.mesh);
  }

  /** The finest size, made of its file. */
  finest(root: Object3D): Level {
    return new Level(root, this.many, this.measures, this.night, 0);
  }

  /** From now on it is drawn; null: no longer. */
  show(finest: Level | null): void {
    if (this.levels[0]) this.group.remove(this.levels[0].group);
    this.levels[0] = finest;
    if (!finest) return;
    finest.setOpacity(this.opacity);
    this.group.add(finest.group);
  }

  setOpacity(opacity: number): void {
    this.opacity = (this.shades.mesh.material as Material).opacity = opacity;
    for (const level of this.levels) level?.setOpacity(opacity);
  }

  /** Begins a frame. */
  look(camera: Camera): void {
    this.sight.look(camera, this.group);
    this.shades.mesh.count = 0;
    for (const level of this.levels) level?.clear();
  }

  /** Where somebody sees it. */
  add(one: Looks, now: Moment, size: number): void {
    const { kind } = one;
    const [long, , high] = this.measures[kind].size;
    if (size <= 0 || !this.sight.has(now.x, now.y, now.z, one.rider ? 1 : high / 1.8, long / 2)) return;
    // To its nearest end, for a bus is as long as three cars.
    const far = this.sight.far(now.x, now.y, now.z) - Math.max(0, long / 2 - 2.5);
    const level = (far < this.reach[0] && this.levels[0]) || this.levels[far < this.reach[1] ? 1 : 2];
    level.add(one, placeOf(now, size, kind === 'scooter' ? now.lean : 0, this.place), now);
    this.shades.add(placeOf(now, size, 0, this.place), this.casters[kind]);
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
