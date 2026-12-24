import { BackSide, Color, DoubleSide, Group, InstancedMesh, MathUtils, MeshBasicMaterial, MeshStandardMaterial, Mesh, ShaderMaterial, Vector3, type BufferGeometry, type Matrix4 } from 'three';
import { mulberry32 } from '../crowd/crowdMath';
import { groundGeometry } from '../scene/Ground';
import { ENTRANCES } from '../scene/layout';
import { SUN_CENTRES } from '../scene/Lighting';
import { lightMinute, skyAt, SUNRISE_MIN, SUNSET_MIN } from '../scene/timeOfDay';
import { nextFrame } from '../scene/warmUp';
import { busStation } from './busStation';
import { entranceHouses } from './entranceHouses';
import { flowers, island, ISLAND_Y, POND, water } from './fountain';
import { carSignal, lantern, roadLamp, shelter, walkSignal } from './furniture';
import { glows, type Glow } from './glow';
import { placing, Solid, solidMaterial, type P3 } from './solid';
import { CROSSING, ENTRANCE_Y, groundAt, islandPlants, MEDIAN_Y, PAVEMENT_Y, ROAD, STOPS, thamrinSolids } from './thamrin';
import { traffic } from './traffic';
import { bush, palm, roundTree } from './trees';
import type { Street } from './worldGeometry';

const LAMP_COLOR = '#FFC37A';
const LANTERN_COLOR = '#FFD9A6';
const POOL_LIFT = 0.03;
/** Where people ask for less motion the water stands still: a moment of it, not an empty basin. */
const STILL_S = 4;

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

const tuples = (flat: readonly number[], size: number): number[][] => Array.from({ length: flat.length / size }, (_, i) => flat.slice(i * size, i * size + size));

/** What stands on its own and only once: the street over the station, stops, signals, the island with its basin. One piece a frame, see `World.tsx`. */
async function ground(glowing: Glow[]): Promise<{ solid: Solid; glass: Solid }> {
  const solid = new Solid();
  const glass = new Solid();
  thamrinSolids(solid);

  for (const make of [() => busStation(MEDIAN_Y), entranceHouses]) {
    await nextFrame();
    const made = make();
    solid.put(made.solid, [0, 0, 0]);
    glass.put(made.glass, [0, 0, 0]);
    for (const [x, y, z0] of made.lamps) glowing.push({ at: [x, y + POOL_LIFT, z0], radius: 4, pool: true, color: LANTERN_COLOR, power: 0.5 });
  }

  await nextFrame();
  const side = shelter();
  for (const { x, z: z0 } of STOPS) {
    const turn = z0 < 0 ? 0 : 180;
    solid.put(side.solid, [x, PAVEMENT_Y, z0], turn);
    glass.put(side.glass, [x, PAVEMENT_Y, z0], turn);
    glowing.push({ at: [x, PAVEMENT_Y + POOL_LIFT, z0], radius: 4.2, pool: true, color: LANTERN_COLOR, power: 0.45 });
  }
  // Lights for people on both pavements and on the median, each looking over its half of the road and clear of the way to Entrance A; for cars between the lanes and the cycle lane, behind the crossing.
  for (const [out, z0, turn] of [[-3.4, -19, 90], [3.4, 1.5, 90], [-3.4, -2.3, 270], [3.4, 18.2, 270]] as const) solid.put(walkSignal(), [CROSSING.x + out, groundAt(CROSSING.x + out, z0), z0], turn);
  for (const [out, z0, turn] of [[6, -16.6, 180], [-6, 15.8, 0]] as const) solid.put(carSignal(), [CROSSING.x + out, groundAt(CROSSING.x + out, z0), z0], turn);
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
  /** `simTime` HH:MM:SS sets lamps and crossing lights, `seconds` moves the water and the traffic; null where people ask for less motion. */
  update(simTime: string | undefined, seconds: number | null): void;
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
  // Farther off, a phone shows only their light: the post is thinner than a pixel there.
  const posts = light ? lamps.filter(([x, z]) => Math.hypot(x - MathUtils.lerp(...ROAD.x, 0.5), z) < 300) : lamps;
  const lanterns = tuples(street.lanterns, 2).map(([x, z]) => {
    const onIsland = Math.hypot(x! / 10 - POND.x, z! / 10 - POND.z) < POND.r + 6;
    return [x! / 10, onIsland ? ISLAND_Y : groundAt(x! / 10, z! / 10), z! / 10] as const;
  });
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
  const glow = glows(glowing);

  const rand = mulberry32(21);
  const stand = (list: number[][], low: number, high: number): Matrix4[] =>
    list.map(([x, z]) => placing(x! / 10, groundAt(x! / 10, z! / 10) - 0.05, z! / 10, rand() * 360, low + rand() * (high - low)));
  const shade = (): Color => new Color().setScalar(0.85 + rand() * 0.3);
  // Farther trees throw no shadow and need fewer leaves.
  const byEntrance = ([x, z]: number[]): boolean => Math.min(...SUN_CENTRES.map((at) => Math.hypot(x! / 10 - at[0], z! / 10 - at[2]))) < 110;
  const trees = tuples(street.trees, 2);
  const [near, far] = [trees.filter(byEntrance), trees.filter((t) => !byEntrance(t))];

  const planted: { at: P3; color: string; size?: number }[] = [
    ...islandPlants(),
    ...flowers(),
  ];
  const tints = planted.map((p) => new Color(p.color).multiplyScalar(0.85 + rand() * 0.3));

  const body = new Mesh(solid.geometry(), material);
  body.castShadow = body.receiveShadow = true;
  // Only its shadow is drawn: without it the sun shines through the ground into the station. A little lower, or the ground would get stripes. Shadows from both sides as in solid.ts, which saves a shader.
  const cover = new Mesh(groundGeometry().rotateX(-Math.PI / 2).translate(0, -0.5, 0), new MeshBasicMaterial({ colorWrite: false, depthWrite: false, side: BackSide, shadowSide: DoubleSide }));
  cover.name = 'cover';
  cover.castShadow = true;
  const panes = new Mesh(glass.geometry(), pane);
  const solids: Mesh[] = [body];
  for (const next of [
    () => instanced('lamps', roadLamp().geometry(), material, posts.map(([x, z, turn]) => placing(x, groundAt(x, z), z, turn))),
    () => instanced('lanterns', lantern().geometry(), material, lanterns.map(([x, y, z], i) => placing(x, y, z, i * 40))),
    () => instanced('trees', roundTree(light ? 110 : 340), material, stand(near, 0.8, 1.2)),
    () => instanced('trees-far', roundTree(light ? 80 : 150), material, stand(far, 0.8, 1.25), shade),
    // Higher than the roof of the bus station.
    () => instanced('palms', palm(), material, stand(tuples(street.palms, 2), 1.35, 1.6)),
    () => instanced('bushes', bush(light ? 16 : 36), material, planted.map(({ at: [x, y, z], size = 1 }, i) => placing(x, y, z, i * 137, size * (0.85 + rand() * 0.35))), (i) => tints[i]!),
  ]) {
    await nextFrame();
    solids.push(next());
  }
  for (const mesh of solids.slice(4)) if (mesh.name !== 'palms') mesh.castShadow = false;
  const vehicles = traffic(material, 32, 6);
  solids.push(...vehicles.meshes);
  const group = new Group();
  group.name = 'street-objects';
  group.add(...solids, pond.mesh, panes, pond.jets, glow, cover);
  for (const mesh of solids) mesh.renderOrder = -0.4;
  pond.mesh.renderOrder = -0.3;
  pond.jets.renderOrder = -0.2;
  panes.renderOrder = -0.1;
  glow.renderOrder = 0.1;
  for (const mesh of group.children) mesh.raycast = () => {};

  const PANE = 0.3;
  let shown = { simTime: '' as string | undefined, minute: NaN };
  return {
    group,
    setOpacity(opacity) {
      material.opacity = pond.mesh.material.opacity = opacity;
      pane.opacity = opacity * PANE;
      for (const mesh of [pond.jets, glow]) mesh.material.uniforms['opacity']!.value = opacity;
    },
    update(simTime, seconds) {
      pond.time.value = seconds ?? STILL_S;
      vehicles.move(seconds);
      const minute = lightMinute(simTime) ?? 720;
      if (simTime === shown.simTime && minute === shown.minute) return;
      shown = { simTime, minute };
      const night = lampLevel(minute);
      const walk = simTime !== undefined && walking(simTime);
      shine.value.set(night * 2.4, walk ? 1.8 : 0, walk ? 0 : 1.8);
      glow.visible = night > 0;
      glow.material.uniforms['night']!.value = night;
      const sky = skyAt(minute);
      pond.light.value.setRGB(0.92, 0.97, 1).multiplyScalar(Math.max(sky.env, night * 0.5));
      pond.zenith.value.copy(sky.zenith);
      pond.horizon.value.copy(sky.horizon);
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
