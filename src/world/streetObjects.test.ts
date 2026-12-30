import { DoubleSide, InstancedMesh, Matrix4, Mesh, MeshBasicMaterial, NoBlending, OrthographicCamera, Raycaster, ShaderLib, Vector3, type ShaderMaterial, type BufferGeometry, type Intersection, type Material, type MeshStandardMaterial, type WebGLProgramParametersWithUniforms, type WebGLRenderer } from 'three';
import { describe, expect, it } from 'vitest';
import { flightPath } from '../camera/flight';
import { ROTATE_STEP, rotatePose, turnPose } from '../camera/nudge';
import { presetPose, PRESETS, type PresetId } from '../camera/presets';
import { trip } from '../cinema/trip';
import { directionOf } from '../cinema/way';
import { FIGURE_RADIUS } from '../crowd/crowdMath';
import { GROUND_Y, UNDER_ROAD } from '../scene/Ground';
import { CONCOURSE_Y, ENTRANCE_PEOPLE, facilityRect, inRect, PASSAGES, WELLS, type Rect, type Vec3 } from '../scene/layout';
import { skyUniforms } from '../scene/skyLook';
import { MIDDLE, SUN_DISTANCE, SUN_MAPS } from '../scene/sunMaps';
import { lightFrom, minuteOf } from '../scene/timeOfDay';
import { forecourtBushes, forecourtSolids, forecourtTrees, heightAt, LANTERNS } from './forecourts';
import { POND } from './fountain';
import { carSignal, walkSignal } from './furniture';
import { POOL_LIFT } from './glow';
import { LANDMARK_PARTS } from './landmarks';
import street from './street.json';
import { STANDS } from './shopWindows';
import { SHEEN, SHINE, Solid } from './solid';
import { createStreetObjects, lampLevel, onTheGround } from './streetObjects';
import { insideOut } from './testSides';
import { CROSSING, groundAt, kerbAt, MEDIAN_Y, medianAt, PAVEMENT_Y, ROAD, WALKS } from './thamrin';
import { PIECES } from './World';
import { corners, ROAD_ORDER } from './worldGeometry';

const objects = await createStreetObjects(street, false);
let pieces = 4;
const phone = await createStreetObjects(street, true, async () => void pieces++);
const mesh = (name: string, { group } = objects): InstancedMesh => group.getObjectByName(name) as InstancedMesh;
const triangles = (g: BufferGeometry): number => g.index!.count / 3;

/** Where the instances of a mesh stand. */
function places(name: string, on = objects): Vector3[] {
  const m = new Matrix4();
  return Array.from({ length: mesh(name, on).count }, (_, i) => {
    mesh(name, on).getMatrixAt(i, m);
    return new Vector3().setFromMatrixPosition(m);
  });
}

/** Their highest points. */
function tops(name: string): Vector3[] {
  const m = new Matrix4();
  const { geometry } = mesh(name);
  geometry.computeBoundingBox();
  const { y } = geometry.boundingBox!.max;
  return Array.from({ length: mesh(name).count }, (_, i) => {
    mesh(name).getMatrixAt(i, m);
    return new Vector3(0, y, 0).applyMatrix4(m);
  });
}

const TREES = ['trees-0', 'trees-1', 'trees-far-0', 'trees-far-1', 'palms'] as const;
const STANDING = ['lamps', 'lanterns', ...TREES] as const;

const inside = (x: number, z: number, ring: { x: number; y: number }[]): boolean =>
  ring.reduce((odd, a, i) => {
    const b = ring[(i + 1) % ring.length]!;
    return a.y > -z !== b.y > -z && x < ((b.x - a.x) * (-z - a.y)) / (b.y - a.y) + a.x ? !odd : odd;
  }, false);
const blocks = [
  ...street.blocks.map(([height, ...ring]) => ({ from: GROUND_Y, top: GROUND_Y + height!, ring: corners(ring) })),
  ...LANDMARK_PARTS.map(({ from, top, outline }) => ({ from: GROUND_Y + from, top: GROUND_Y + top, ring: outline })),
];
type Block = (typeof blocks)[number];
const within = ([x, y, z]: readonly [number, number, number], { from, top, ring }: Block): boolean => y > from && y < top && inside(x, z, ring);
const OPENINGS: Rect[] = [...WELLS, facilityRect('LFT-2'), facilityRect('LFT-3')];
/** The views that show the streets. */
const STREET_VIEWS = ['street-a', 'street-b', 'roundabout', 'floor-street'] as const;

describe('what stands in the streets', () => {
  it('faces outwards: each side that is drawn is the one that is lit', () => {
    for (const child of objects.group.children as Mesh<BufferGeometry>[]) {
      // The leaves of a plant are lit as its crown lies there, from both sides.
      if (!child.geometry.index || !child.geometry.attributes['normal'] || child.geometry.attributes['loose']) continue;
      expect(insideOut(child.geometry), child.name || child.uuid).toBe(0);
    }
  });

  it('all that stands throws a shadow and takes one', () => {
    const solids = (objects.group.children as Mesh[]).filter((m) => m.renderOrder < -0.38);
    // What stands there once, lamps, lanterns, and nine meshes of plants.
    expect(solids).toHaveLength(12);
    for (const { name, castShadow, receiveShadow } of solids) expect([castShadow, receiveShadow], name || 'the body').toEqual([true, true]);
  });

  it('is in the picture of the street that the tall panes mirror; what moves is not', () => {
    const [standing, moving] = [true, false].map((stands) => (objects.group.children as Mesh[]).filter(({ name }) => STANDS.test(name) === stands).map(({ name }) => name));
    expect(standing).toEqual(['street', 'lamps', 'lanterns', ...TREES, 'hedges', 'planters', 'bushes', 'flowers', 'pond', 'panes', 'jets', 'glow']);
    expect(moving).toEqual(expect.arrayContaining(['litter', 'bag', 'leaves', 'cover']));
  });

  it('every triangle with an area has a normal: what a shader makes of 0 differs from GPU to GPU, and in software it is black', () => {
    const normals = (objects.group.children as Mesh<BufferGeometry>[]).filter((m) => m.geometry.index && m.geometry.attributes['normal']);
    expect(normals.length).toBeGreaterThan(6);
    const [a, b, c, n] = [new Vector3(), new Vector3(), new Vector3(), new Vector3()];
    const without: string[] = [];
    for (const { name, geometry } of normals) {
      const { position, normal } = geometry.attributes;
      const index = geometry.index!;
      for (let i = 0; i < index.count; i += 3) {
        a.fromBufferAttribute(position!, index.getX(i));
        b.fromBufferAttribute(position!, index.getX(i + 1)).sub(a);
        c.fromBufferAttribute(position!, index.getX(i + 2)).sub(a);
        const area = b.cross(c).length() / 2;
        if (area > 1e-9 && ![0, 1, 2].every((k) => n.fromBufferAttribute(normal!, index.getX(i + k)).length() > 0.9)) without.push(`${name || 'body or glass'} ${a.toArray().map((v) => v.toFixed(1)).join(' ')}: ${area.toFixed(3)} m2`);
      }
    }
    expect(without).toEqual([]);
  });

  it.each([
    // Kerb stones and barriers stand a little higher or lower than their neighbours.
    ['the kerb of the median', -140.3, -2.8, MEDIAN_Y + 0.006],
    ['the hut in it', -102, -0.4, MEDIAN_Y + 4],
    ['the kerb of the pavement', -120.4, kerbAt(1, -120.4) + 0.1, PAVEMENT_Y],
    ['the lip of the same at a driveway', -106.6, kerbAt(1, -106.6) + 0.01, ROAD.y + 0.02],
    ['the barrier of the bus lane in the west', -149.4, -7.05, 0.95],
    ['the barrier of the bus lane in the east', -149.4, 6.25, 0.95],
    ['the rim of the pond', -350.5, 3, 0.66],
  ])('is to be seen from above: %s', (_, x, z, height) => {
    const hits: Intersection[] = [];
    Mesh.prototype.raycast.call(objects.group.children[0] as Mesh, new Raycaster(new Vector3(x, 30, z), new Vector3(0, -1, 0)), hits);
    expect(Math.abs(Math.max(...hits.map((h) => h.point.y)) - height)).toBeLessThan(0.012);
  });

  it('nobody looks under a pavement to the ground without light: its outer edge has a side, but for the stairs that go through it', () => {
    const open: number[] = [];
    for (const [edge, out] of [[WALKS[0], -1], [WALKS[1], 1]] as const) {
      for (let x = UNDER_ROAD.x[0]; x <= UNDER_ROAD.x[1]; x += 2) {
        const hits: Intersection[] = [];
        Mesh.prototype.raycast.call(objects.group.children[0] as Mesh, new Raycaster(new Vector3(x, PAVEMENT_Y / 2, edge + out), new Vector3(0, 0, -out), 0.99, 1.01), hits);
        if (hits.length === 0 && !OPENINGS.some((r) => inRect(r, x, edge))) open.push(x);
      }
    }
    expect(open).toEqual([]);
  });

  it('at no hour does the sun get into the passages of the station but through their stairwells and lifts', () => {
    // The widest one has all of the streets; the finer ones only show the same sharper.
    const [{ half }] = SUN_MAPS;
    const map = new OrthographicCamera(-half, half, half, -half, 1, 2 * SUN_DISTANCE);
    const centre = MIDDLE.clone().setY(MIDDLE.y - GROUND_Y);
    const drawn = (p: Vector3): boolean => p.clone().project(map).toArray().every((v) => Math.abs(v) < 1);
    expect(mesh('cover').castShadow).toBe(true);
    const level = mesh('cover').geometry.attributes['position']!.getY(0);
    const lit: string[] = [];
    for (const { x: [x0, x1], z: [z0, z1] } of Object.values(PASSAGES).flat()) {
      for (const x of [x0 + 0.1, (x0 + x1) / 2, x1 - 0.1]) for (const z of [z0 + 0.1, z1 - 0.1]) for (const up of [0.1, 3]) {
        const from = new Vector3(x, CONCOURSE_Y - GROUND_Y + up, z);
        for (let step = 0; step < 288; step++) {
          // Half of the hours in June, when it comes from the north, half in December.
          const minute = step * 5;
          const way = new Vector3(...lightFrom(minute, step % 2 ? 172 : 355));
          map.position.copy(way).multiplyScalar(SUN_DISTANCE).add(centre);
          map.lookAt(centre);
          map.updateMatrixWorld();
          const hits: Intersection[] = [];
          Mesh.prototype.raycast.call(mesh('cover'), new Raycaster(from, way), hits);
          const above = from.clone().addScaledVector(way, (level - from.y) / way.y);
          const dark = drawn(from) && hits.some(({ point }) => drawn(point));
          if (!dark && !OPENINGS.some((r) => inRect(r, above.x, above.z))) lit.push(`${x.toFixed(1)} ${z.toFixed(1)}, ${up} m up, minute ${minute}`);
        }
      }
    }
    expect(lit).toEqual([]);
  });

  it('the water counts in seconds of one hour, for its shader', () => {
    const jets = objects.group.children.find((m) => 'time' in ((m as Mesh<BufferGeometry, ShaderMaterial>).material.uniforms ?? {})) as Mesh<BufferGeometry, ShaderMaterial>;
    objects.update('12:00:00', 3605);
    expect(jets.material.uniforms['time']!.value).toBe(5);
    expect(jets.material.vertexShader, 'and leans with the wind').toContain('gustAt(modelMatrix[3].xz');
  });

  it('leaves fall round the camera, and none where people ask for less motion', () => {
    const falls = (seconds: number | null): number => {
      objects.update('12:00:00', seconds, new Vector3(-172, 2.5, -20));
      return mesh('leaves').visible ? places('leaves').filter(({ y }) => y > PAVEMENT_Y + 0.1).length : 0;
    };
    expect(falls(50)).toBeGreaterThan(4);
    expect(falls(null)).toBe(0);
  });

  it.each([['a computer', false], ['a phone', true]] as const)('%s draws what grows and shines on the forecourts, each on its own ground', async (_, light) => {
    const troughs = await forecourtSolids(new Solid(), new Solid(), light, async () => {});
    for (const [names, wanted] of [
      [TREES, forecourtTrees(light).map(([x, z]) => new Vector3(x, heightAt(x, z) - 0.05, z))],
      [['lanterns'], LANTERNS.map(([x, z]) => new Vector3(x, heightAt(x, z), z))],
      [['bushes', 'flowers'], forecourtBushes(light).map(({ at }) => new Vector3(...at))],
      [['planters'], troughs.map((place) => new Vector3().setFromMatrixPosition(place))],
    ] as const) {
      const there = names.flatMap((name) => places(name, light ? phone : objects));
      expect(wanted.length).toBeGreaterThan(10);
      expect(wanted.filter((p) => !there.some((q) => p.distanceTo(q) < 0.05)), names[0]).toEqual([]);
    }
  });

  it('stays light enough for a phone', () => {
    expect(pieces, 'with the four of World.tsx: the bar of the loading screen ends full').toBe(PIECES);
    const drawn = (group: typeof objects.group): number =>
      (group.children as Mesh<BufferGeometry>[]).reduce((sum, m) => sum + triangles(m.geometry) * (m instanceof InstancedMesh ? m.count : ((m.geometry as { instanceCount?: number }).instanceCount ?? 1)), 0);
    expect(objects.group.children.length, 'draws').toBeLessThanOrEqual(26);
    expect(drawn(phone.group)).toBeLessThan(220_000);
    expect(drawn(objects.group)).toBeLessThan(370_000);
    expect(TREES.slice(0, 4).reduce((sum, name) => sum + mesh(name).count, 0)).toBeGreaterThan(150);
  });

  it('nothing stands on a road, in a block, in a stairwell or among the people at the entrance', () => {
    const roads = [...street.road, ...street.busway].map((rings) => rings.map(corners));
    for (const name of STANDING) {
      for (const { x, z } of places(name)) {
        const at = `${name} ${x.toFixed(1)} ${z.toFixed(1)}`;
        expect(x > ROAD.x[0] && x < ROAD.x[1] && z > kerbAt(-1, x) - 0.3 && z < kerbAt(1, x) + 0.3, at).toBe(false);
        expect(roads.some(([outline, ...holes]) => inside(x, z, outline!) && !holes.some((h) => inside(x, z, h))), at).toBe(false);
        expect(blocks.some(({ ring }) => inside(x, z, ring)), at).toBe(false);
        expect(OPENINGS.some((r) => inRect(r, x, z)), at).toBe(false);
        for (const { position } of ENTRANCE_PEOPLE) expect(Math.hypot(position[0] - x, position[2] - z), at).toBeGreaterThan(1);
      }
    }
  });

  it('the people at Entrance A stand on the pavement, off the cycle lane and its kerb', () => {
    for (const { position: [x, , z] } of ENTRANCE_PEOPLE) expect([groundAt(x, z), groundAt(x, z + FIGURE_RADIUS)], `${x} ${z}`).toEqual([PAVEMENT_Y, PAVEMENT_Y]);
  });

  it('no tree stands between the pond and who takes a picture of it from the bus station', () => {
    const [from, to] = [-306, POND.x + POND.r];
    for (const name of TREES) {
      for (const { x, z } of places(name)) {
        const along = (from - x) / (from - POND.x);
        expect(x < from && x > to && Math.abs(z - POND.z * along) < POND.r * along + 2, `${name} ${x.toFixed(1)} ${z.toFixed(1)}`).toBe(false);
      }
    }
  });

  it('nothing tall stands between the camera and an entrance', () => {
    for (const portrait of [false, true]) {
      for (const id of ['street-a', 'street-b'] as const) {
        const { eye, target } = presetPose(id, portrait);
        const [ex, , ez] = eye;
        const [dx, dz] = [target[0] - ex, target[2] - ez];
        const length = Math.hypot(dx, dz);
        for (const name of STANDING) {
          for (const { x, z } of places(name)) {
            const along = ((x - ex) * dx + (z - ez) * dz) / length;
            const beside = Math.abs((x - ex) * dz - (z - ez) * dx) / length;
            expect(along > -1 && along < length + 4 && beside < 4, `${id}: ${name} ${x.toFixed(1)} ${z.toFixed(1)}`).toBe(false);
          }
        }
      }
    }
  });

  it.each(STREET_VIEWS)('no building stands between the camera and what "%s" shows', (id) => {
    for (const portrait of [false, true]) {
      const { eye, target } = presetPose(id, portrait);
      for (let k = 0; k <= 1; k += 0.01) {
        const [x, y, z] = eye.map((v, i) => target[i]! + (v - target[i]!) * k) as [number, number, number];
        expect(blocks.some((b) => within([x, y, z], b)), `${portrait ? 'phone' : 'desktop'} ${x.toFixed(0)} ${z.toFixed(0)}`).toBe(false);
      }
    }
  });

  it.each(STREET_VIEWS)('no flight to or from "%s" passes through a building', (id) => {
    for (const portrait of [false, true]) {
      for (const other of Object.keys(PRESETS) as PresetId[]) {
        const ends = [presetPose(id, portrait), presetPose(other, portrait)] as const;
        // The overview, which shows no buildings, stands in one: from within its walls are not drawn.
        const solid = blocks.filter((b) => !within(ends[1].eye, b));
        for (const [from, to] of [ends, [ends[1], ends[0]]] as const) {
          const path = flightPath(from, to);
          for (let t = 0; t <= 1; t += 0.005) {
            const { eye } = path(t);
            expect(solid.some((b) => within(eye, b)), `${portrait ? 'phone' : 'desktop'} ${other} ${eye.map(Math.round).join(' ')}`).toBe(false);
          }
        }
      }
    }
  });

  it('a turn round the pond passes through no building', () => {
    for (const portrait of [false, true]) {
      const { eye, target } = presetPose('roundabout', portrait);
      for (let degrees = 0; degrees < 360; degrees++) {
        const at = rotatePose({ eye, target }, (degrees * Math.PI) / 180).eye;
        expect(blocks.some((b) => within(at, b)), `${portrait ? 'phone' : 'desktop'} ${degrees}`).toBe(false);
      }
    }
  });

  it.each(['street-a', 'street-b'] as const)('no press of a turn from "%s" takes the eye through the bus station or a house, or into a building', (id) => {
    const walls = (objects.group.children as Mesh<BufferGeometry>[]).filter(({ name }) => name === 'street' || name === 'panes').map((m) => new Mesh(m.geometry, new MeshBasicMaterial({ side: DoubleSide })));
    expect(walls.length).toBeGreaterThan(1);
    const ray = new Raycaster();
    for (const portrait of [false, true]) {
      for (const dir of [1, -1]) {
        let pose = presetPose(id, portrait);
        for (let press = 1; press <= 24; press++) {
          const next = turnPose(pose, dir * ROTATE_STEP);
          const from = new Vector3(...pose.eye);
          const way = new Vector3(...next.eye).sub(from);
          from.y -= GROUND_Y;
          ray.far = way.length() + 0.1;
          ray.set(from, way.normalize());
          const hit = ray.intersectObjects(walls)[0];
          const at = `${portrait ? 'phone' : 'desktop'} ${dir > 0 ? 'right' : 'left'}, press ${press}`;
          expect(hit?.point.toArray().map((v) => +v.toFixed(1)), at).toBeUndefined();
          expect(blocks.some((b) => within(next.eye, b)), at).toBe(false);
          pose = next;
        }
      }
    }
  });

  /** Every view, and round the pond, as that one turns by itself or by key. */
  const starts = [...(Object.keys(PRESETS) as PresetId[]).map((id) => [id, 0] as const), ...Array.from({ length: 11 }, (_, i) => ['roundabout', (i + 1) * 30] as const)];
  it.each(starts.flatMap((start) => [false, true].map((upright) => [...start, upright] as const)))('the shot at the roundabout, there and back from "%s" turned by %s degrees (upright %s), keeps clear of the ground, of every building and of what would stand right before the lens', (id, degrees, upright) => {
    const { eye: begins, target: seen } = rotatePose(presetPose(id, upright), (degrees * Math.PI) / 180);
    const place = { eye: begins, ...directionOf(begins, seen), fov: 35, outside: STREET_VIEWS.includes(id as never) };
    const { seconds, at: stepAt } = trip(place, place, upright, false);
    /** Whole metres to the nearest building at that height, up to ten. */
    const room = ([x, y, z]: Vec3): number => {
      const round = (m: number): Vec3[] => Array.from({ length: 12 }, (_, i) => [x + m * Math.cos((i * Math.PI) / 6), y, z + m * Math.sin((i * Math.PI) / 6)]);
      const wall = Array.from({ length: 10 }, (_, i) => i + 1).find((m) => round(m).some((p) => blocks.some((b) => within(p, b))));
      return wall === undefined ? 10 : wall - 1;
    };
    const first = room(begins);
    for (let t = 0; t <= seconds; t += 0.1) {
      const { eye, target, streets, own } = stepAt(t);
      const [x, y, z] = eye;
      const at = `second ${t.toFixed(1)}`;
      // Where the visitor stood it was before; and the shot itself is the same from everywhere.
      if (!streets || own > 0.9 || (own === 0 && (degrees || id !== 'roundabout'))) continue;
      expect(y, at).toBeGreaterThan(groundAt(x, z) + GROUND_Y + (own > 0 ? 1.5 : 4));
      // Low enough to go through a wall, or within ten metres of one: only somebody who stood nearer to one begins and ends there.
      expect(blocks.some((b) => within(eye, b)), at).toBe(false);
      expect(room(eye), at).toBeGreaterThanOrEqual(own > 0 ? first : 10);
      const [dx, dz] = [target[0] - x, target[2] - z].map((d) => d / Math.hypot(target[0] - x, target[2] - z)) as [number, number];
      for (const name of STANDING) {
        for (const place of tops(name)) {
          if (y > GROUND_Y + place.y + 2) continue;
          const ahead = (place.x - x) * dx + (place.z - z) * dz;
          const beside = Math.abs((place.x - x) * dz - (place.z - z) * dx);
          // Farther than both limits: a sentence for each would take most of the time.
          if (Math.hypot(ahead, beside) > 12) continue;
          const what = `${at}: ${name} ${place.x.toFixed(1)} ${place.z.toFixed(1)}`;
          // From a turned view it may pass over the head of a lamp.
          if (!degrees) expect(ahead > 0 && ahead < 8 && beside < ahead, what).toBe(false);
          expect(Math.hypot(ahead, beside), what).toBeGreaterThan(name.startsWith('la') ? 1 : 3);
        }
      }
    }
  });

  it('stands on what lies under it', () => {
    expect([groundAt(CROSSING.x, 0), groundAt(-189, 12), groundAt(-150, 0), groundAt(-240, -20), groundAt(-300, 12), groundAt(0, 30)]).toEqual([ROAD.y, ROAD.y, MEDIAN_Y, PAVEMENT_Y, 0, 0]);
  });
});

describe('the clock', () => {
  it.each([
    ['00:30', 1],
    ['05:10', 1],
    ['05:50', 0],
    ['07:30', 0],
    ['12:00', 0],
    ['17:05', 0],
    ['18:15', 1],
    ['23:59', 1],
  ])('lamps at %s: %i', (time, level) => {
    expect(lampLevel(minuteOf(`${time}:00`)!)).toBe(level);
  });

  it('dusk: they come on little by little', () => {
    const levels = [1065, 1070, 1080, 1090].map(lampLevel);
    expect(levels).toEqual([...levels].sort((a, b) => a - b));
    expect(levels[1]).toBeGreaterThan(0);
    expect(levels[2]).toBeLessThan(1);
  });

  it('at the crossing cars always have green and people wait', () => {
    const lamps = (signal: Solid, shine: number): boolean[] => {
      const { color } = signal.geometry().attributes;
      return Array.from({ length: color!.count }, (_, i) => i).filter((i) => color!.getW(i) === 1 + shine).map((i) => color!.getY(i) > color!.getX(i));
    };
    for (const [signal, green] of [[carSignal(), true], [walkSignal(), false]] as const) {
      expect(new Set(lamps(signal, SHINE.on))).toEqual(new Set([green]));
      expect(new Set(lamps(signal, SHINE.out))).toEqual(new Set([!green]));
    }
  });

  it('clipped hedges and planters are dark inside', () => {
    const kindsOfGreen = (m: Mesh): number[] => {
      const { color } = m.geometry.attributes;
      const green = Array.from({ length: color!.count }, (_, i) => i).filter((i) => color!.getY(i) > 1.15 * Math.max(color!.getX(i), color!.getZ(i)));
      return [...new Set(green.map((i) => color!.getW(i) - 1))].sort();
    };
    const built = objects.group.children.find((m) => !(m as InstancedMesh).isInstancedMesh && (m as Mesh).geometry.attributes['color']?.itemSize === 4) as Mesh;
    // Green are also a drum of each bin and the signals of the crossing, and punched metal keeps a place on the wall where others have their colour.
    expect(kindsOfGreen(built)).toEqual([SHINE.no, SHINE.out, SHINE.on, SHINE.metal, SHINE.leaf]);
  });

  it('the pond mirrors the sky of the hour, not the room that lights the station', () => {
    const pond = objects.group.children.find((m) => ((m as Mesh).material as MeshStandardMaterial).roughness === 0.28) as Mesh<BufferGeometry, MeshStandardMaterial>;
    const shader = { uniforms: {}, vertexShader: ShaderLib.standard.vertexShader, fragmentShader: ShaderLib.standard.fragmentShader } as WebGLProgramParametersWithUniforms;
    pond.material.onBeforeCompile(shader, {} as WebGLRenderer);
    const order = ['varying vec2 vAt;', 'vec3 skyLook(vec3 way)', 'float foam = ', 'vec2 bent = ', '#include <lights_fragment_maps>', 'radiance = skyLook('].map((line) => shader.fragmentShader.indexOf(line));
    expect(order, 'a place three has renamed').toEqual([...order].sort((a, b) => a - b));
    expect(order).not.toContain(-1);
    expect(shader.uniforms['skyHorizon'], 'the one of the dome').toBe(skyUniforms.skyHorizon);
  });

  it('a pool of light lies on each height it reaches, so it never floats over wheels', () => {
    const lamp = { radius: 12, pool: true, color: '#FFFFFF', power: 1 } as const;
    const x = -150;
    const heights = (z: number, radius: number): string[] => onTheGround({ ...lamp, radius, at: [x, 0.4, z] }).map(({ at: [, y], cut }) => `${y.toFixed(2)} ${cut!.map((v) => v.toFixed(1)).join(' ')}`);
    const [west, east] = [-1, 1].map((side) => kerbAt(side as -1 | 1, x).toFixed(1));
    expect(heights(kerbAt(-1, x) - 1, 8), 'on the pavement as high as it was asked for').toEqual([`0.40 -1000.0 ${west}`, `0.23 ${west} ${medianAt(-1, x).toFixed(1)}`]);
    expect(heights(kerbAt(1, x) + 1, 0.5)).toEqual([`0.40 ${east} 1000.0`]);
    expect(heights(0, 4).map((line) => line.slice(0, 4))).toEqual(['0.23', '0.45', '0.23']);
    for (const one of [{ ...lamp, at: [x, 0.4, 0], pool: false }, { ...lamp, at: [ROAD.x[0] - 1, 0.4, 0] }, { ...lamp, at: [x, 7.9, 0] }] as const) expect(onTheGround(one), 'also one on a floor above the road').toEqual([one]);
    const all = mesh('glow').geometry;
    const [spot, cut] = ['spot', 'cut'].map((name) => all.getAttribute(name));
    const floating: string[] = [];
    let seen = 0;
    for (let i = 0; i < spot!.count; i++) {
      const [x, y, z, r] = [spot!.getX(i), spot!.getY(i), spot!.getZ(i), -spot!.getW(i)];
      // On a floor above the street: the upper deck of the bus station, the entrances.
      if (y > groundAt(x, z) + 0.3) continue;
      for (let a = 0; a < Math.PI * 2 && r > 0; a += 0.3) {
        for (const share of [0.3, 0.6, 0.9]) {
          const [px, pz] = [x + Math.cos(a) * r * share, z + Math.sin(a) * r * share];
          // Not on the slopes at both ends, where a flat pool is a hand off, and not where the median narrows within its reach.
          if (pz < cut!.getX(i) || pz > cut!.getY(i) || px < ROAD.x[0] + 18 || px > ROAD.x[1] - 18 || pz < kerbAt(-1, px) + 0.1 || pz > kerbAt(1, px) - 0.1) continue;
          if ([-1, 1].some((side) => Math.abs(pz - medianAt(side as -1 | 1, px)) < 0.6)) continue;
          seen++;
          if (y > groundAt(px, pz) + POOL_LIFT + 0.001 && Math.abs(px - CROSSING.x) > CROSSING.half + 0.1) floating.push(`${px.toFixed(1)} ${pz.toFixed(1)}`);
        }
      }
    }
    expect(seen).toBeGreaterThan(300);
    expect(floating).toEqual([]);
  });

  it('once whole, only glass, a thin bag and its shadow, light and falling water are mixed with what is behind them', () => {
    const mixed = (opacity: number): string[] => {
      objects.setOpacity(opacity);
      const seen = objects.group.children.filter((m) => ((m as Mesh).material as Material).transparent && ((m as Mesh).material as Material).blending !== NoBlending) as Mesh<BufferGeometry, ShaderMaterial>[];
      return seen.map(({ name, material }) => (name === 'panes' ? `${name} ${material.opacity}` : name)).sort();
    };
    expect(mixed(0.5)).toHaveLength(objects.group.children.length - 1);
    expect(mixed(1)).toEqual(['bag', 'bag-shade', 'glow', 'jets', 'panes 0.3']);
  });

  it('litter and the bag come after the road, which would cover what lies so low, and the bag rests for people who ask for less motion', () => {
    const [loose, bag] = [mesh('litter'), mesh('bag')];
    for (const { renderOrder, castShadow } of [loose, bag]) expect([renderOrder > ROAD_ORDER, castShadow]).toEqual([true, false]);
    const { color } = loose.geometry.attributes;
    expect(new Set(Array.from({ length: color!.count }, (_, i) => color!.getW(i) - 1))).toEqual(new Set([SHINE.litter]));
    const places = [0, 15, 33, 90].map((t) => {
      objects.update('12:00:00', null);
      const still = bag.matrix.toArray();
      objects.update('12:00:00', t);
      return [still, bag.matrix.toArray()];
    });
    expect(new Set(places.map(([still]) => still!.join())).size).toBe(1);
    expect(new Set(places.map(([, moved]) => moved!.join())).size).toBeGreaterThan(2);
  });

  it('lights the lamps at night', () => {
    const shader = { uniforms: {}, vertexShader: ShaderLib.lambert.vertexShader, fragmentShader: ShaderLib.lambert.fragmentShader } as WebGLProgramParametersWithUniforms;
    (mesh('lamps').material as Material).onBeforeCompile(shader, {} as WebGLRenderer);
    for (const line of ['uniform float night;', 'int lamp = ', 'normal = rounded(', SHEEN, 'totalEmissiveRadiance += vColor.rgb * lit;']) expect(shader.fragmentShader, 'a place three has renamed').toContain(line);
    expect(shader.vertexShader, 'far off litter shrinks to nothing').toContain('transformed.xz -= side');
    const night = (time: string): number => {
      objects.update(time, 0);
      return shader.uniforms['night']!.value as number;
    };
    expect([night('07:00:00'), night('21:00:00')]).toEqual([0, 2.4]);
  });
});
