import { Color, Group, InstancedMesh, MathUtils, MeshStandardMaterial, Mesh, ShaderMaterial, Vector3, type BufferGeometry, type Matrix4 } from 'three';
import { mulberry32 } from '../crowd/crowdMath';
import { minuteOf, skyAt, SUNRISE_MIN, SUNSET_MIN } from '../scene/timeOfDay';
import { nextFrame } from '../scene/warmUp';
import { busStation } from './busStation';
import { entranceHouses } from './entranceHouses';
import { flowers, island, ISLAND_Y, POND, water } from './fountain';
import { carSignal, kerb, lantern, roadLamp, rounded, shelter, STONE, walkSignal } from './furniture';
import { glows, type Glow } from './glow';
import { placing, Solid, solidMaterial, type P3 } from './solid';
import { bush, palm, roundTree } from './trees';
import { ROAD, type Street } from './worldGeometry';

/** Heights over the ground of the streets: the pavement of the station model, the ground of its entrances. */
const PAVEMENT_Y = 0.35;
const ENTRANCE_Y = 0.8;
/** How far from the middle of the road its pavements end. */
const PAVEMENT_Z = 22;
/** Between the modelled pavements and entrances, on the west and on the east: from x to x, and how far from the middle of the road where an entrance lies along it. */
const PAVEMENTS: readonly { side: 1 | -1; x: readonly (readonly [number, number, number?])[] }[] = [
  { side: -1, x: [[-262, -180.8], [-127.8, 22], [76, 150]] },
  { side: 1, x: [[-262, -92.4], [-92.4, -64.56, 19.24], [-50.76, -24, 19.86], [-24, 55.04], [63.52, 87.6, 18.68], [87.6, 150]] },
];
/** At the ends of our road the asphalt of the map is this much wider on either side. */
const WIDER_M = 1.8;
const PAVING = '#75736B';
const ASPHALT = '#3C3D40';
const TACTILE = '#E3BC55';

/** The planted strips: along the middle of our road, on both sides of Entrance C, and between its end and the pond. */
const HEDGES = [
  { x: [-185.4, -152], z: 0, y: ROAD.y + 0.18 },
  { x: [-121.5, 149], z: 0, y: ROAD.y + 0.18 },
  { x: [-306.5, -273.5], z: -1.4, y: 0.2 },
  { x: [-306.5, -273.5], z: 0.4, y: 0.2 },
] as const;
const GREENS = ['#4E6B32', '#5C7B38', '#465F2D'] as const;

const LAMP_COLOR = '#FFC37A';
const LANTERN_COLOR = '#FFD9A6';
const POOL_LIFT = 0.03;

/** Seconds of a turn of the crossing lights, and how many of them people walk (`assumption`). */
const TURN_S = 90;
const WALK_S = 25;

/** 0 by day, 1 at night: the lamps come on round sunset and go out round sunrise, each within 25 minutes (`assumption`). */
export function lampLevel(minute: number): number {
  const since = (from: number): number => MathUtils.clamp((minute - from) / 25, 0, 1);
  return minute < 720 ? 1 - since(SUNRISE_MIN - 20) : since(SUNSET_MIN - 5);
}

/** Whether people may walk at this moment of the simulation. */
export function walking(simTime: string): boolean {
  const [h, m, s] = simTime.split(':').map(Number) as [number, number, number];
  return (h * 3600 + m * 60 + s) % TURN_S < WALK_S;
}

/** Height of what lies under a place, over the ground of the streets. */
export function groundAt(x: number, z: number): number {
  const inside = x > ROAD.x[0] && x < ROAD.x[1];
  if (!inside || Math.abs(z) > PAVEMENT_Z) return 0;
  return Math.abs(z) > ROAD.z ? PAVEMENT_Y : ROAD.y;
}

const tuples = (flat: readonly number[], size: number): number[][] => Array.from({ length: flat.length / size }, (_, i) => flat.slice(i * size, i * size + size));

/** What stands on its own and only once: kerbs, medians, stops, signals, the island with its basin. One piece a frame, see `World.tsx`. */
async function ground(glowing: Glow[]): Promise<{ solid: Solid; glass: Solid }> {
  const solid = new Solid();
  const glass = new Solid();
  const [south, north] = ROAD.x;
  for (const { side, x } of PAVEMENTS) {
    const strip = (x0: number, x1: number, z0: number, z1: number, y0: number, y1: number, color: string): void => {
      const kerbside = (y: number): number => side * (y ? z0 : z0 + WIDER_M);
      const [a, b, c, d]: P3[] = [[x0, y0, kerbside(y0)], [x1, y1, kerbside(y1)], [x1, y1, side * z1], [x0, y0, side * z1]];
      solid.block(side > 0 ? [d!, c!, b!, a!] : [a!, b!, c!, d!], -0.05, color);
    };
    for (const [x0, x1, far = PAVEMENT_Z] of x) {
      strip(x0, x1, ROAD.z, ROAD.z + 0.3, PAVEMENT_Y, PAVEMENT_Y, STONE);
      strip(x0, x1, ROAD.z + 0.3, far, PAVEMENT_Y, PAVEMENT_Y, PAVING);
    }
    strip(south - 7, south, ROAD.z, PAVEMENT_Z, 0, PAVEMENT_Y, PAVING);
    strip(north, north + 7, ROAD.z, PAVEMENT_Z, PAVEMENT_Y, 0, PAVING);
    // Where people wait to cross.
    strip(-191, -187, ROAD.z + 0.5, ROAD.z + 1.1, PAVEMENT_Y + 0.012, PAVEMENT_Y + 0.012, TACTILE);
  }
  // The modelled road lies higher than the streets it leads to.
  const { z } = ROAD;
  solid.block([[south - 7, 0.01, z], [south, ROAD.y, z], [south, ROAD.y, -z], [south - 7, 0.01, -z]], -0.05, ASPHALT);
  solid.block([[north, ROAD.y, z], [north + 7, 0.01, z], [north + 7, 0.01, -z], [north, ROAD.y, -z]], -0.05, ASPHALT);

  const top = ROAD.y + 0.22;
  const median = (x0: number, x1: number, half: number, middle: number, high: number): void => {
    const line = rounded(x0, x1, half).map(([x, dz]): [number, number] => [x, dz + middle]);
    kerb(solid, line, -0.05, high);
    solid.block([[x0 + half, high - 0.02, middle + half - 0.2], [x1 - half, high - 0.02, middle + half - 0.2], [x1 - half, high - 0.02, middle - half + 0.2], [x0 + half, high - 0.02, middle - half + 0.2]], -0.05, '#4F4A3E');
    for (const [x, turn] of [[x0 + half, 1], [x1 - half, 0]] as const) {
      for (let i = 0; i < 6; i++) {
        const at = (k: number): P3 => {
          const a = Math.PI * (turn + k / 6);
          return [x + Math.sin(a) * (half - 0.2), high - 0.02, middle + Math.cos(a) * (half - 0.2)];
        };
        solid.quad([x, high - 0.02, middle], at(i), at(i + 1), [x, high - 0.02, middle], '#4F4A3E');
      }
    }
  };
  median(-264.5, -191.2, 3.1, 0, top);
  median(-186.8, -149.3, 0.9, 0, top);
  median(-123, north, 0.9, 0, top);
  median(-309, -271, 2.1, -0.5, 0.24);

  for (const make of [() => busStation(top), entranceHouses]) {
    await nextFrame();
    const made = make();
    solid.put(made.solid, [0, 0, 0]);
    glass.put(made.glass, [0, 0, 0]);
    for (const [x, y, z0] of made.lamps) glowing.push({ at: [x, y + POOL_LIFT, z0], radius: 4, pool: true, color: LANTERN_COLOR, power: 0.5 });
  }

  await nextFrame();
  const side = shelter();
  for (const [x, z0, turn] of [[-222.5, -12.9, 0], [-201.5, 12.9, 180]] as const) {
    solid.put(side.solid, [x, PAVEMENT_Y, z0], turn);
    glass.put(side.glass, [x, PAVEMENT_Y, z0], turn);
    glowing.push({ at: [x, PAVEMENT_Y + POOL_LIFT, z0], radius: 4.2, pool: true, color: LANTERN_COLOR, power: 0.45 });
  }
  for (const [x, z0, turn] of [[-186.4, -10.8, 90], [-191.6, 10.8, 270]] as const) solid.put(walkSignal(), [x, PAVEMENT_Y, z0], turn);
  for (const [x, z0, turn] of [[-184.6, -10.9, 180], [-193.4, 10.9, 0]] as const) solid.put(carSignal(), [x, PAVEMENT_Y, z0], turn);
  await nextFrame();
  island(solid);
  return { solid, glass };
}

function instanced(name: string, geometry: BufferGeometry, material: MeshStandardMaterial, places: readonly Matrix4[], tint?: (i: number) => Color): InstancedMesh {
  const mesh = new InstancedMesh(geometry, material, places.length);
  mesh.name = name;
  places.forEach((place, i) => {
    mesh.setMatrixAt(i, place);
    if (tint) mesh.setColorAt(i, tint(i));
  });
  mesh.castShadow = true;
  mesh.computeBoundingSphere();
  return mesh;
}

export interface StreetObjects {
  group: Group;
  setOpacity(opacity: number): void;
  /** `simTime` HH:MM:SS sets lamps and crossing lights, `seconds` moves the water: the same value leaves it still. */
  update(simTime: string | undefined, seconds: number): void;
  dispose(): void;
}

/**
 * What stands in the streets (batch A7), made here and not downloaded. Lamps, trees and jets are drawn as instances; everything else
 * is one mesh. `light`: for a phone, with fewer leaves and jets.
 */
export async function createStreetObjects(street: Street, light: boolean): Promise<StreetObjects> {
  const shine = { value: new Vector3() };
  const material = solidMaterial(shine);
  const pane = new MeshStandardMaterial({ vertexColors: true, roughness: 0.1, transparent: true, depthWrite: false });
  const glowing: Glow[] = [];
  const { solid, glass } = await ground(glowing);
  await nextFrame();

  const lamps = tuples(street.lamps, 3).map(([x, z, turn]) => [x! / 10, z! / 10, turn!] as const);
  for (const [x, z, turn] of lamps) {
    const a = MathUtils.degToRad(turn);
    const [hx, hz] = [x + Math.cos(a) * 2.35, z + Math.sin(a) * 2.35];
    const y = groundAt(x, z);
    glowing.push({ at: [hx, y + 9.3, hz], radius: 1.5, pool: false, color: LAMP_COLOR, power: 0.9 });
    glowing.push({ at: [hx, (y ? PAVEMENT_Y : 0) + POOL_LIFT, hz], radius: 12, pool: true, color: LAMP_COLOR, power: 0.24 });
  }
  const lanterns = tuples(street.lanterns, 2).map(([x, z]) => {
    const onIsland = Math.hypot(x! / 10 - POND.x, z! / 10 - POND.z) < POND.r + 6;
    return [x! / 10, onIsland ? ISLAND_Y : groundAt(x! / 10, z! / 10), z! / 10] as const;
  });
  for (const [x, y, z] of lanterns) {
    glowing.push({ at: [x, y + 3.75, z], radius: 0.9, pool: false, color: LANTERN_COLOR, power: 0.8 });
    glowing.push({ at: [x, y + POOL_LIFT, z], radius: 6, pool: true, color: LANTERN_COLOR, power: 0.3 });
  }
  // The entrances have lamps of their own under their roofs; at night their light falls out on the pavement.
  for (const [x, z, y, radius] of [[-171.8, -22.4, PAVEMENT_Y, 6.5], [-166.8, -22.4, ENTRANCE_Y, 4], [33.6, -47.5, PAVEMENT_Y, 6], [63.2, -47.5, PAVEMENT_Y, 6], [33.6, -43, ENTRANCE_Y, 3.2], [63.2, -43, ENTRANCE_Y, 3.2]] as const) {
    glowing.push({ at: [x, y + POOL_LIFT, z], radius, pool: true, color: '#FFF0DA', power: 0.34 });
  }
  const pond = water(light);
  for (const [n, r, radius] of [[10, 30, 6], [8, 14, 6], [1, 0, 9]] as const) {
    for (let i = 0; i < n; i++) {
      const a = (i / n) * Math.PI * 2;
      glowing.push({ at: [POND.x + Math.cos(a) * r, pond.mesh.position.y + POOL_LIFT, POND.z + Math.sin(a) * r], radius, pool: true, color: '#8FDCF5', power: 0.4 });
    }
  }
  const glow = glows(glowing);

  const rand = mulberry32(21);
  const stand = (list: number[][], low: number, high: number): Matrix4[] =>
    list.map(([x, z]) => placing(x! / 10, groundAt(x! / 10, z! / 10) - 0.05, z! / 10, rand() * 360, low + rand() * (high - low)));
  const shade = (): Color => new Color().setScalar(0.85 + rand() * 0.3);
  // The sun throws shadows only round the entrances (Lighting.tsx); farther trees throw none and need fewer leaves.
  const byEntrance = ([x, z]: number[]): boolean => Math.min(Math.hypot(x! / 10 + 155, z! / 10 + 22), Math.hypot(x! / 10 - 48, z! / 10 + 40)) < 110;
  const trees = tuples(street.trees, 2);
  const [near, far] = [trees.filter(byEntrance), trees.filter((t) => !byEntrance(t))];

  const planted: { at: P3; color: string }[] = [
    ...HEDGES.flatMap(({ x: [from, to], z, y }) => Array.from({ length: Math.floor((to - from) / 0.95) }, (_, i) => ({ at: [from + i * 0.95, y, z + (rand() - 0.5) * 0.16] as const, color: GREENS[Math.floor(rand() * 3)]! }))),
    ...flowers(),
  ];
  const tints = planted.map((p) => new Color(p.color).multiplyScalar(0.85 + rand() * 0.3));

  const body = new Mesh(solid.geometry(), material);
  body.castShadow = body.receiveShadow = true;
  const panes = new Mesh(glass.geometry(), pane);
  const solids: Mesh[] = [body];
  for (const next of [
    () => instanced('lamps', roadLamp().geometry(), material, lamps.map(([x, z, turn]) => placing(x, groundAt(x, z), z, turn))),
    () => instanced('lanterns', lantern().geometry(), material, lanterns.map(([x, y, z], i) => placing(x, y, z, i * 40))),
    () => instanced('trees', roundTree(light ? 110 : 340), material, stand(near, 0.8, 1.2)),
    () => instanced('trees-far', roundTree(light ? 80 : 150), material, stand(far, 0.8, 1.25), shade),
    () => instanced('palms', palm(), material, stand(tuples(street.palms, 2), 0.85, 1.1)),
    () => instanced('bushes', bush(light ? 16 : 36), material, planted.map(({ at: [x, y, z] }, i) => placing(x, y, z, i * 137, 0.85 + rand() * 0.35)), (i) => tints[i]!),
  ]) {
    await nextFrame();
    solids.push(next());
  }
  for (const mesh of solids.slice(4)) if (mesh.name !== 'palms') mesh.castShadow = false;
  const group = new Group();
  group.name = 'street-objects';
  group.add(...solids, pond.mesh, panes, pond.jets, glow);
  for (const mesh of solids) mesh.renderOrder = -0.4;
  pond.mesh.renderOrder = -0.3;
  pond.jets.renderOrder = -0.2;
  panes.renderOrder = -0.1;
  glow.renderOrder = 0.1;
  for (const mesh of group.children) mesh.raycast = () => {};

  const PANE = 0.3;
  let shown: string | undefined = '';
  return {
    group,
    setOpacity(opacity) {
      material.opacity = pond.mesh.material.opacity = opacity;
      pane.opacity = opacity * PANE;
      for (const mesh of [pond.jets, glow]) mesh.material.uniforms['opacity']!.value = opacity;
    },
    update(simTime, seconds) {
      pond.time.value = seconds;
      if (simTime === shown) return;
      shown = simTime;
      const minute = minuteOf(simTime) ?? 720;
      const night = lampLevel(minute);
      const walk = simTime !== undefined && walking(simTime);
      shine.value.set(night * 2.4, walk ? 1.8 : 0, walk ? 0 : 1.8);
      glow.visible = night > 0;
      glow.material.uniforms['night']!.value = night;
      const day = skyAt(minute).env;
      pond.light.value.setRGB(0.92, 0.97, 1).multiplyScalar(Math.max(day, night * 0.5));
    },
    dispose() {
      for (const mesh of group.children as Mesh<BufferGeometry, MeshStandardMaterial | ShaderMaterial>[]) {
        mesh.geometry.dispose();
        mesh.material.dispose();
        if (mesh instanceof InstancedMesh) mesh.dispose();
      }
    },
  };
}
