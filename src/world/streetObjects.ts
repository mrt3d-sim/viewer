import { BackSide, Color, DoubleSide, Group, InstancedMesh, MathUtils, Matrix4, MeshBasicMaterial, MeshStandardMaterial, Mesh, type BufferGeometry, type IUniform, type Material, type Vector3 } from 'three';
import { mulberry32 } from '../crowd/mulberry32';
import { groundGeometry } from '../scene/Ground';
import { ENTRANCES } from '../scene/layout';
import { ThingShades } from '../scene/thrown';
import { minuteOf, skyAt, SUNRISE_MIN, SUNSET_MIN } from '../scene/timeOfDay';
import { comeIn, nextFrame } from '../scene/warmUp';
import { busStation } from './busStation';
import { entranceHouses } from './entranceHouses';
import { bush, foliageMaterial, hedgeLeaves, leafyTree, palm } from './foliage';
import { forecourtBushes, forecourtSolids, forecourtTrees, heightAt, LANTERNS } from './forecourts';
import { flowers, island, POND, water } from './fountain';
import { carSignal, lantern, PLANT, roadLamp, shelter, STRIP, walkSignal } from './furniture';
import { glows, POOL_LIFT, type Glow } from './glow';
import { fallingLeaves } from './leaves';
import { bagAt, bagCaster, bins, litter, plasticBag } from './litter';
import { askew, placing, Solid, solidMaterial, tone, type P3 } from './solid';
import { CROSSING, ENTRANCE_Y, groundAt, islandPlants, kerbAt, MEDIAN_Y, medianAt, PAVEMENT_Y, ROAD, STOPS, thamrinSolids } from './thamrin';
import type { Street } from './worldGeometry';

const LAMP_COLOR = '#FFC37A';
const LANTERN_COLOR = '#FFD9A6';
/** Where one comes near to the trees, x and z: Entrance A, Entrance B, between D and E. */
const NEAR_BY = [[-155, -22], [31, -37], [-44, 22]] as const;
/**
 * How many sprays of leaves a tree near one of these places and any other has, and how wide each is: the fewer, the larger, so that its crown stays as dense. Then those on two metres of a hedge and on
 * the plant in a planter. For a computer and for a phone.
 */
export const LEAVES = [
  { near: [190, 1.3], far: [100, 1.7], hedge: [60, 0.62], planter: [48, 0.45], bush: 14 },
  { near: [90, 1.75], far: [50, 2.1], hedge: [32, 0.9], planter: [24, 0.6], bush: 8 },
] as const;
/** Where people ask for less motion the water stands still: a moment of it, not an empty basin. */
const STILL_S = 4;

/** 0 by day, 1 at night: the lamps come on round sunset and go out round sunrise, each within 25 minutes (`assumption`). */
export function lampLevel(minute: number): number {
  const since = (from: number): number => MathUtils.clamp((minute - from) / 25, 0, 1);
  return minute < 720 ? 1 - since(SUNRISE_MIN - 20) : since(SUNSET_MIN - 5);
}

const tuples = (flat: readonly number[], size: number): number[][] => Array.from({ length: flat.length / size }, (_, i) => flat.slice(i * size, i * size + size));

/** What stands on its own and only once: the street over the station, stops, signals, the island with its basin. One piece a frame, see `World.tsx`. */
async function ground(glowing: Glow[], light: boolean, next: () => Promise<void>): Promise<{ solid: Solid; glass: Solid; hedges: Matrix4[]; planters: Matrix4[] }> {
  const solid = new Solid();
  const glass = new Solid();
  const { hedges, planters } = await thamrinSolids(solid, light, next);
  planters.push(...(await forecourtSolids(solid, glass, light, next)));

  for (const make of [() => busStation(MEDIAN_Y), entranceHouses]) {
    await next();
    const made = make();
    solid.put(made.solid, [0, 0, 0]);
    glass.put(made.glass, [0, 0, 0]);
    hedges.push(...(made.leaves ?? []));
    for (const [x, y, z0] of made.lamps) glowing.push({ at: [x, y + POOL_LIFT, z0], radius: 4, pool: true, color: LANTERN_COLOR, power: 0.5 });
  }

  await next();
  const side = shelter();
  for (const { x, z: z0 } of STOPS) {
    const turn = z0 < 0 ? 0 : 180;
    solid.put(side.solid, [x, PAVEMENT_Y, z0], turn);
    glass.put(side.glass, [x, PAVEMENT_Y, z0], turn);
    glowing.push({ at: [x, PAVEMENT_Y + POOL_LIFT, z0], radius: 4.2, pool: true, color: LANTERN_COLOR, power: 0.45 });
  }
  // Lights for people on both pavements and on the median, each looking over its half of the road and clear of the way to Entrance A; for cars between the lanes and the cycle lane, behind the crossing.
  for (const [out, z0, turn] of [[-3.4, -19, 90], [3.4, 1.5, 90], [-3.4, -2.3, 270], [3.4, 18.2, 270]] as const) solid.put(walkSignal(), [CROSSING.x + out, groundAt(CROSSING.x + out, z0), z0], turn, z0);
  for (const [out, z0, turn] of [[6, -16.6, 180], [-6, 15.8, 0]] as const) solid.put(carSignal(), [CROSSING.x + out, groundAt(CROSSING.x + out, z0), z0], turn, z0);
  await next();
  island(solid, light);
  bins(solid);
  return { solid, glass, hedges, planters };
}

/** Its pieces once more, without what lies about: what one cannot walk through is made from them (`src/obstacles`). */
export const streetPieces = (next: () => Promise<void> = nextFrame): Promise<{ solid: Solid; glass: Solid }> => ground([], false, next);

function instanced(name: string, geometry: BufferGeometry, material: Material, places: readonly Matrix4[], tint?: (i: number) => Color): InstancedMesh {
  const mesh = new InstancedMesh(geometry, material, places.length);
  mesh.name = name;
  places.forEach((place, i) => {
    mesh.setMatrixAt(i, place);
    if (tint) mesh.setColorAt(i, tint(i));
  });
  mesh.castShadow = mesh.receiveShadow = true;
  mesh.computeBoundingSphere();
  return mesh;
}

export interface StreetObjects {
  group: Group;
  setOpacity(opacity: number): void;
  /** How bright what shines at night is. */
  night: IUniform<number>;
  /** `simTime` HH:MM:SS sets the lamps, `seconds` moves wind and water; null where people ask for less motion. `eye`: the camera, in the room of the streets; round it leaves fall. */
  update(simTime: string | undefined, seconds: number | null, eye?: Vector3): void;
  dispose(): void;
}

/** Farther than any pool of light reaches. */
const FAR_M = 1000;
/** A pool of light on the street lies on each height it reaches: median, road, pavement. Flat over all of them, it would cover the wheels of who drives there. One on a floor above the street stays there. */
export function onTheGround(one: Glow): Glow[] {
  const { at: [x, y, z], radius, pool } = one;
  if (!pool || y > groundAt(x, z) + 0.3 || x <= ROAD.x[0] || x >= ROAD.x[1]) return [one];
  const lines = [-FAR_M, kerbAt(-1, x), medianAt(-1, x), medianAt(1, x), kerbAt(1, x), FAR_M];
  return lines.slice(1).flatMap((to, i) => {
    const from = lines[i]!;
    const beside = i === 0 || i === lines.length - 2;
    return from >= z + radius || to <= z - radius ? [] : [{ ...one, at: [x, beside ? y : groundAt(x, (from + to) / 2) + POOL_LIFT, z] as const, cut: [from, to] as const }];
  });
}

/**
 * What stands in the streets (batch A7), made here and not downloaded. Lamps, plants and jets are drawn as instances; everything else
 * is one mesh. `light`: for a phone, with fewer leaves and jets. `next`: waited for between two pieces.
 */
export async function createStreetObjects(street: Street, light: boolean, next: () => Promise<void> = nextFrame): Promise<StreetObjects> {
  const lit = { value: 0 };
  const material = solidMaterial(lit);
  const pane = new MeshStandardMaterial({ vertexColors: true, roughness: 0.1, transparent: true, depthWrite: false });
  const glowing: Glow[] = [];
  const trees = tuples(street.trees, 2).map(([x, z]) => [x! / 10, z! / 10] as const);
  const ofForecourts = forecourtTrees(light);
  const { solid, glass, hedges, planters } = await ground(glowing, light, next);
  await next();

  const lamps = tuples(street.lamps, 3).map(([x, z, turn]) => [x! / 10, z! / 10, turn!] as const);
  for (const [x, z, turn] of lamps) {
    const a = MathUtils.degToRad(turn);
    const [hx, hz] = [x + Math.cos(a) * 2.35, z + Math.sin(a) * 2.35];
    const y = groundAt(x, z);
    glowing.push({ at: [hx, y + 9.3, hz], radius: 1.5, pool: false, color: LAMP_COLOR, power: 0.9 });
    glowing.push({ at: [hx, (y ? PAVEMENT_Y : 0) + POOL_LIFT, hz], radius: 12, pool: true, color: LAMP_COLOR, power: 0.24 });
  }
  // Farther off, a phone shows only their light: the post is thinner than a pixel there.
  const posts = light ? lamps.filter(([x, z]) => Math.hypot(x - MathUtils.lerp(...ROAD.x, 0.5), z) < 300) : lamps;
  const lanterns = [...tuples(street.lanterns, 2).map(([x, z]) => [x! / 10, z! / 10] as const), ...LANTERNS].map(([x, z]) => [x, heightAt(x, z), z] as const);
  for (const [x, y, z] of lanterns) {
    glowing.push({ at: [x, y + 3.75, z], radius: 0.9, pool: false, color: LANTERN_COLOR, power: 0.8 });
    glowing.push({ at: [x, y + POOL_LIFT, z], radius: 6, pool: true, color: LANTERN_COLOR, power: 0.3 });
  }
  // The entrances have lamps of their own under their roofs; at night their light falls out on the ground before them. The house round B opens to the road and lights its own front.
  for (const [id, { position: [x, , z], rotationDeg }] of Object.entries(ENTRANCES)) {
    if (id === 'ENT-B') continue;
    const a = MathUtils.degToRad(rotationDeg);
    for (const [out, radius] of [[1, 4], [6, 6.5]] as const) {
      const [px, pz] = [x + Math.cos(a) * out, z - Math.sin(a) * out];
      glowing.push({ at: [px, (out === 1 ? ENTRANCE_Y : groundAt(px, pz)) + POOL_LIFT, pz], radius, pool: true, color: '#FFF0DA', power: 0.34 });
    }
  }
  const pond = water(light);
  for (const [n, r, radius] of [[10, 30, 6], [8, 14, 6], [1, 0, 9]] as const) {
    for (let i = 0; i < n; i++) {
      const a = (i / n) * Math.PI * 2;
      glowing.push({ at: [POND.x + Math.cos(a) * r, pond.mesh.position.y + POOL_LIFT, POND.z + Math.sin(a) * r], radius, pool: true, color: '#8FDCF5', power: 0.4 });
    }
  }
  const glow = glows(glowing.flatMap(onTheGround));

  const leafy = foliageMaterial(pond.time);
  const rand = mulberry32(21);
  const stand = (list: readonly (readonly [number, number])[], low: number, high: number): Matrix4[] => list.map(([x, z]) => placing(x, heightAt(x, z) - 0.05, z, rand() * 360, low + rand() * (high - low)));
  /** Of plants: some darker, some yellower. All of them have one, or they would need programs of two kinds. */
  const shade = (much: number) => (): Color => {
    const all = 1 + much * (rand() - 0.5);
    return new Color(all * (1 + 0.5 * much * (rand() - 0.4)), all, all * (1 - 0.5 * much * rand()));
  };
  /** Of posts and lamps, none quite like the next. */
  const toned = (i: number): Color => new Color().setScalar(tone(i));
  // Farther trees need fewer leaves.
  const byEntrance = ([x, z]: readonly [number, number]): boolean => Math.min(...NEAR_BY.map((at) => Math.hypot(x - at[0], z - at[1]))) < 110;
  const [near, far] = [trees.filter(byEntrance), [...trees.filter((t) => !byEntrance(t)), ...ofForecourts]];

  const planted: { at: P3; color: string; size?: number }[] = [
    ...islandPlants(),
    ...flowers(),
    ...forecourtBushes(light),
  ];
  const isLeaf = ({ color }: { color: string }): boolean => new Color(color).g > new Color(color).r;

  const body = new Mesh(solid.geometry(), material);
  body.castShadow = body.receiveShadow = true;
  // Only its shadow is drawn: without it the sun shines through the ground into the station. A little lower, or the ground would get stripes. Shadows from both sides as in solid.ts, which saves a shader.
  const cover = new Mesh(groundGeometry().rotateX(-Math.PI / 2).translate(0, -0.5, 0), new MeshBasicMaterial({ colorWrite: false, depthWrite: false, side: BackSide, shadowSide: DoubleSide }));
  cover.name = 'cover';
  cover.castShadow = true;
  const panes = new Mesh(glass.geometry(), pane);
  const solids: Mesh[] = [body];
  for (const make of [
    () => instanced('lamps', roadLamp(light).geometry(), material, posts.map(([x, z, turn], i) => askew(placing(x, groundAt(x, z), z, turn), i)), toned),
    () => instanced('lanterns', lantern(light).geometry(), material, lanterns.map(([x, y, z], i) => askew(placing(x, y, z, i * 40), i + 500)), toned),
  ]) {
    await next();
    solids.push(make());
  }
  const leaves = LEAVES[light ? 1 : 0];
  const plants: InstancedMesh[] = [];
  for (const make of [
    ...([['', near, leaves.near], ['-far', far, leaves.far]] as const).flatMap(([where, list, [count, size]]) =>
      ([0, 1] as const).map((kind) => () => instanced(`trees${where}-${kind}`, leafyTree(kind, count, size), leafy, stand(list.filter((_, i) => i % 2 === kind), 0.8, 1.22), shade(0.24))),
    ),
    // Higher than the roof of the bus station.
    () => instanced('palms', palm(), leafy, stand(tuples(street.palms, 2).map(([x, z]) => [x! / 10, z! / 10]), 1.35, 1.6), shade(0.16)),
    () => instanced('hedges', hedgeLeaves(STRIP.long, STRIP.high, STRIP.half, leaves.hedge), leafy, hedges, shade(0.12)),
    () => instanced('planters', hedgeLeaves(2 * PLANT.long, PLANT.top - PLANT.soil, PLANT.wide, leaves.planter, true), leafy, planters, shade(0.2)),
    ...[true, false].map((green) => () => {
      const list = planted.filter((p) => isLeaf(p) === green);
      return instanced(green ? 'bushes' : 'flowers', bush(leaves.bush, !green), leafy, list.map(({ at: [x, y, z], size = 1 }, i) => placing(x, y, z, i * 137, size * (0.85 + rand() * 0.35))), (i) => new Color(list[i]!.color).multiplyScalar(0.85 + rand() * 0.3));
    }),
  ]) {
    await next();
    plants.push(make());
  }
  await next();
  const loose = new Mesh(litter(light, [...trees, ...ofForecourts]).geometry(), material);
  loose.name = 'litter';
  // Every gust moves it, so it is in no map of the sun.
  const film = solidMaterial(lit);
  const bag = new Mesh(plasticBag().geometry(), film);
  bag.name = 'bag';
  bag.matrixAutoUpdate = false;
  for (const mesh of [loose, bag]) {
    mesh.receiveShadow = true;
    // After the road, which is pulled towards the camera and would cover what lies so low.
    mesh.renderOrder = -0.32;
  }
  const bagShade = new ThingShades('bag-shade', 1);
  const falling = fallingLeaves(material, [...trees, ...ofForecourts]);
  falling.mesh.renderOrder = -0.32;
  const foot = new Matrix4();
  const group = new Group();
  group.name = 'street-objects';
  group.add(...solids, ...plants, loose, bag, bagShade.mesh, falling.mesh, pond.mesh, panes, pond.jets, glow, cover);
  // What is solid goes by the names (`src/obstacles`).
  for (const [name, mesh] of Object.entries({ street: body, panes, pond: pond.mesh, jets: pond.jets, glow })) mesh.name = name;
  for (const mesh of solids) mesh.renderOrder = -0.4;
  // After what hides them: a graphics chip cannot leave out what lies behind leaves that are cut out.
  for (const mesh of plants) mesh.renderOrder = -0.39;
  pond.mesh.renderOrder = -0.3;
  pond.mesh.receiveShadow = true;
  pond.jets.renderOrder = -0.2;
  panes.renderOrder = -0.1;
  glow.renderOrder = 0.1;
  for (const mesh of group.children) mesh.raycast = () => {};

  const [PANE, FILM] = [0.3, 0.7];
  let shown = NaN;
  return {
    group,
    night: lit,
    setOpacity(opacity) {
      for (const own of [material, leafy, pond.mesh.material]) comeIn(own, opacity);
      (bagShade.mesh.material as Material).opacity = opacity;
      pane.opacity = opacity * PANE;
      film.opacity = opacity * FILM;
      for (const mesh of [pond.jets, glow]) mesh.material.uniforms['opacity']!.value = opacity;
    },
    update(simTime, seconds, eye) {
      // For the shader, whose numbers get coarse when they are large.
      pond.time.value = (seconds ?? STILL_S) % 3600;
      if (eye) falling.move(seconds, eye);
      const up = bagAt(seconds ?? STILL_S, bag.matrix, foot);
      bag.matrixWorldNeedsUpdate = true;
      bagShade.mesh.count = 0;
      bagShade.add(foot.elements, bagCaster(up));
      bagShade.send();
      const minute = minuteOf(simTime) ?? 720;
      if (minute === shown) return;
      shown = minute;
      const night = lampLevel(minute);
      lit.value = night * 2.4;
      glow.visible = night > 0;
      glow.material.uniforms['night']!.value = night;
      const sky = skyAt(minute);
      pond.light.value.setRGB(0.92, 0.97, 1).multiplyScalar(Math.max(Math.min(1, sky.sunIntensity / 3.5), night * 0.5));
    },
    dispose() {
      for (const mesh of group.children as Mesh<BufferGeometry, Material>[]) {
        mesh.geometry.dispose();
        mesh.material.dispose();
        if (mesh instanceof InstancedMesh) mesh.dispose();
      }
    },
  };
}
