import { BufferGeometry, Color, Float32BufferAttribute, Group, InstancedMesh, Mesh, MeshStandardMaterial, OrthographicCamera, Uint8BufferAttribute, Vector3, type InterleavedBufferAttribute, type Object3D, type ShaderMaterial } from 'three';
import { describe, expect, it } from 'vitest';
import { closest } from '../assets/closeUp';
import { CROWD_IDS, type CrowdId } from '../assets/manifest';
import { thrownBy } from '../scene/thrown';
import { CAR_FREE, crowdedness, type RoadNow } from './carFree';
import { SKIN } from './figures';
import { RUN, SHORT_STEPS, stepping, WALK, type Joints } from './gait';
import { ISLAND, POND } from './fountain';
import { people, Presence, roster, markOf, type Mover, type Placed, type Roster, type Spot } from './people';
import { CASTERS, CYCLIST, RIDER } from './rides';
import { solidMaterial } from './solid';
import street from './street.json';
import type { Exhaust } from './exhaust';
import { onRoad } from './testRoad';
import { trail } from './testSmoke';
import { BUS, CAR, lane, traffic } from './traffic';

const JOINTS: Joints[] = [[0.88, 0.44, 1.33, 1.07], [0.8, 0.45, 1.19, 0.97], [0.78, 0.42, 1.22, 1], [0.78, 0.44, 1.17, 0.93], [0.8, 0.45, 1.28, 1.03], [0.83, 0.38, 1.23, 0.98]].map(([hip, knee, shoulder, elbow]) => ({ hip: hip!, knee: knee!, shoulder: shoulder!, elbow: elbow! }));
const now = (): Promise<void> => Promise.resolve();
const DESKTOP = await roster(JOINTS, false, now);
const PHONE = await roster(JOINTS, true, now);
const EVERYBODY = [['a desktop', DESKTOP], ['a phone', PHONE]] as const;

/** Half a length and half a width of what takes room. */
const room = ({ thing }: Placed): { long: number; wide: number } => (thing === 'bicycle' ? CYCLIST : thing === 'motorcycle' ? RIDER : thing === 'barrier' ? { long: 0.25, wide: 1 } : { long: 0.25, wide: 0.25 });
interface Taken extends Spot {
  long: number;
  wide: number;
  name: string;
}
const corners = ({ x, z, dx, dz, long, wide }: Taken): [number, number][] => [[1, 1], [1, -1], [-1, -1], [-1, 1]].map(([a, b]) => [x + dx * a! * long - dz * b! * wide, z + dz * a! * long + dx * b! * wide]);
/** Whether a corner of one is inside the other one. */
const touch = (a: Taken, b: Taken): boolean =>
  Math.hypot(a.x - b.x, a.z - b.z) < 9 &&
  [[a, b], [b, a]].some(([p, q]) => corners(p!).some(([x, z]) => Math.abs((x - q!.x) * q!.dx + (z - q!.z) * q!.dz) < q!.long && Math.abs((z - q!.z) * q!.dx - (x - q!.x) * q!.dz) < q!.wide));

const inEyes = (color: Color): Vector3 => new Vector3().setFromColor(color.clone().convertLinearToSRGB());

const spot = (): Spot => ({ x: 0, y: 0, z: 0, dx: 1, dz: 0 });
/** Without those who come in or go out just now, at the ends of the road. */
const placeAt = (list: readonly Mover[], seconds: number): Taken[] =>
  list.flatMap((mover, i) => {
    const mark = markOf(mover, seconds, 5, spot());
    return mark.size < 0.5 ? [] : { ...mark.spot, ...room(mover), name: `${mover.thing ?? 'on foot'} ${i} at ${seconds} s` };
  });
const standing = (who: Roster): Taken[] => who.standing.map((s, i) => ({ ...s.at, ...room(s), name: `${s.thing ?? 'standing'} ${i}` }));
const posts: Taken[] = [street.lamps, street.lanterns].flatMap((flat, k) => Array.from({ length: flat.length / (3 - k) }, (_, i) => ({ ...spot(), x: flat[i * (3 - k)]! / 10, z: flat[i * (3 - k) + 1]! / 10, long: 0.12, wide: 0.12, name: `post ${i}` })));
const busLane = ([-1, 1] as const).flatMap((side) => lane(side, ([bus]) => bus).getSpacedPoints(2400)).map(({ x, z }) => ({ x, z }));
const fromBuses = (x: number, z: number): number => Math.sqrt(busLane.reduce((near, p) => Math.min(near, (p.x - x) ** 2 + (p.z - z) ** 2), Infinity)) - BUS.wide;

describe.each(EVERYBODY)('the people on %s', (_, who) => {
  it('stay on the road and off the bus lane', () => {
    // One of each line and place across it, all the way.
    const kinds = new Map(who.walking.map((m) => [`${who.walking.findIndex((o) => o.line === m.line)} ${m.right} ${m.thing}`, m]));
    const off = [...kinds.values()].flatMap((m) =>
      Array.from({ length: Math.floor(m.line.takes * m.line.speed) }, (_, metres) => placeAt([m], metres / m.line.speed - m.start + 10 * m.line.takes))
        .flat()
        .flatMap(corners)
        .filter(([x, z]) => !onRoad(x, z, false) || fromBuses(x, z) < 0.3)
        .map(([x, z]) => `${m.thing} ${x.toFixed(1)} ${z.toFixed(1)}`),
    );
    expect(off).toEqual([]);
  });

  it('nobody runs into anybody, a post, a barrier or somebody who stands there', () => {
    const still = new Set([...standing(who), ...posts]);
    const touching = new Set<string>();
    for (let t = 0; t < 620; t += 0.5) {
      const all = [...placeAt(who.walking, t), ...still].sort((a, b) => a.x - b.x);
      all.forEach((a, i) => {
        for (let k = i + 1; k < all.length && all[k]!.x - a.x < 2.5; k++) if (!(still.has(a) && still.has(all[k]!)) && touch(a, all[k]!)) touching.add(`${a.name}: ${all[k]!.name}, x ${a.x.toFixed(0)}`);
      });
    }
    expect([...touching]).toEqual([]);
  });

  it('nobody has a twin near: the same figure in the same shirt is far off on its line, and in no group', () => {
    const alike = (a: Placed, b: Placed): boolean => a.person!.figure === b.person!.figure && a.person!.dress.shirt === b.person!.dress.shirt && a.person!.size < 0.8 === b.person!.size < 0.8;
    const near = who.walking.flatMap((a, i) =>
      who.walking.slice(i + 1).flatMap((b) => {
        const between = Math.abs(a.start - b.start) % a.line.takes;
        return a.line === b.line && alike(a, b) && Math.min(between, a.line.takes - between) * a.line.speed < 60 ? `${a.thing ?? 'on foot'} ${i}` : [];
      }),
    );
    expect(near).toEqual([]);
    const still = who.standing.filter((s) => s.person && s.rank >= 0);
    expect(still.filter((a, i) => still.slice(i + 1).some((b) => alike(a, b) && Math.hypot(a.at.x - b.at.x, a.at.z - b.at.z) < 12))).toEqual([]);
  });

  it('those who stand have room for themselves, and buses pass the cones', () => {
    const still = standing(who);
    const near = still.flatMap((a, i) => [...still.slice(i + 1), ...posts].filter((b) => touch(a, b)).map((b) => `${a.name}: ${b.name}`));
    expect(near).toEqual([]);
    expect(still.filter((a) => corners(a).some(([x, z]) => fromBuses(x, z) < 0.3)).map(({ name, x, z }) => `${name} ${x.toFixed(0)} ${z.toFixed(0)}`)).toEqual([]);
  });

  it('those before the fountain stand on the island, not in the water', () => {
    const parties = who.standing.filter(({ person, at }) => person && Math.hypot(at.x - ISLAND.x, at.z - ISLAND.z) < 52.4);
    expect(parties.length).toBeGreaterThan(5);
    for (const { at: { x, z } } of parties) expect(Math.hypot(x - POND.x, z - POND.z)).toBeGreaterThan(41);
  });

  it('motorcycles drive between and beside the cars: on the road, and nobody into anybody', () => {
    const cars = traffic(solidMaterial({ value: 0 }));
    const touching: string[] = [];
    for (let t = 0; t < 110; t += 0.5) {
      cars.move(t);
      const vehicles = cars.meshes.filter(({ name }) => name !== 'traffic-shades').flatMap((mesh, k) =>
        Array.from({ length: mesh.count }, (_, i): Taken => {
          const m = [...mesh.instanceMatrix.array].slice(i * 16, i * 16 + 16) as number[];
          const size = Math.hypot(m[0]!, m[2]!);
          const { long, wide } = k ? BUS : CAR;
          return { x: m[12]!, y: m[13]!, z: m[14]!, dx: m[0]! / size, dz: m[2]! / size, long, wide: wide + 0.05, name: `${mesh.name} ${i}` };
        }),
      );
      const riders = placeAt(who.motorcycles, t);
      for (const a of riders) {
        for (const [x, z] of corners(a)) if (!onRoad(x, z, false)) touching.push(`${a.name} leaves the road at ${x.toFixed(0)} ${z.toFixed(0)}`);
        for (const b of [...vehicles, ...riders]) if (a !== b && touch(a, b)) touching.push(`${a.name}: ${b.name}`);
      }
    }
    expect(touching).toEqual([]);
  });

  it('look different, wear no pack when they run or ride, and riders have a helmet', () => {
    const all = [...who.walking, ...who.standing, ...who.motorcycles].flatMap((p) => (p.person ? { ...p, person: p.person } : []));
    expect(new Set(all.map(({ person }) => person.figure)).size).toBe(CROWD_IDS.length);
    expect(new Set(all.map(({ person }) => person.dress.shirt.getHex())).size).toBeGreaterThan(9);
    // In the colour of the skin they look as if they wore none.
    for (const { person: { dress } } of all) for (const cloth of [dress.shirt, dress.trousers]) expect(inEyes(cloth).distanceTo(inEyes(new Color(SKIN))), cloth.getHexString()).toBeGreaterThan(0.2);
    const packs = ['crowd-casual', 'crowd-student'].map((id) => CROWD_IDS.indexOf(id as CrowdId));
    for (const { person, line } of who.walking) if (line.speed > 2) expect(packs).not.toContain(person.figure);
    for (const { person } of who.motorcycles) expect(person.dress.helmet).toBeGreaterThan(0);
  });
});

it('about 800 people on a desktop and 420 on a phone, among them children, cyclists, skaters and photographers', () => {
  for (const [who, most, least] of [[DESKTOP, 820, 780], [PHONE, 435, 405]] as const) {
    const all = [...who.walking, ...who.standing].filter((p) => p.person);
    expect(all.length).toBeGreaterThan(least);
    expect(all.length).toBeLessThan(most);
    for (const thing of ['bicycle', 'skates', 'board', 'camera'] as const) expect(all.filter((p) => p.thing === thing).length, thing).toBeGreaterThan(1);
    expect(all.filter(({ person }) => person!.size < 0.8).length).toBeGreaterThan(3);
  }
  expect(DESKTOP.motorcycles).toHaveLength(32);
});

const road = (minute: number, more: Partial<RoadNow> = {}): RoadNow => ({ closed: minute >= CAR_FREE.from && minute < CAR_FREE.until, minute, fast: false, jump: false, ...more });
const nowhere = (): boolean => false;
const count = (sizes: Float32Array): number => sizes.reduce((n, size) => n + (size > 0 ? 1 : 0), 0);

describe('who is there', () => {
  it('at a jump of the clock or at the first look: everybody at once, few early, all at half past seven, fewer before ten', () => {
    const at = (h: number, m: number): number => {
      const there = new Presence(DESKTOP);
      there.update(500, road(h * 60 + m, { jump: true }), true, () => true);
      expect(there.busy).toBe(h * 60 + m >= CAR_FREE.from && h * 60 + m < CAR_FREE.until);
      return count(there.walking);
    };
    expect([at(5, 25), at(10, 5)]).toEqual([0, 0]);
    expect(at(7, 30)).toBe(DESKTOP.walking.length);
    expect(at(5, 35) / DESKTOP.walking.length).toBeCloseTo(crowdedness(5 * 60 + 35), 1);
    expect(at(9, 50)).toBeLessThan(DESKTOP.walking.length * 0.6);
    expect(at(9, 50)).toBeGreaterThan(DESKTOP.walking.length * 0.1);
  });

  it('before one\'s eyes nobody comes or goes but at the ends of the road, and it is empty at ten', () => {
    const there = new Presence(DESKTOP);
    const last = new Float32Array(DESKTOP.walking.length);
    const odd: string[] = [];
    let most = 0;
    let gone = 0;
    // Nobody is there while a car still drives; then half an hour, and the last quarter before ten and a little after.
    const run = (from: number, to: number, cars: (minute: number) => boolean): void => {
      for (let s = from * 60; s < to * 60; s += 0.25) {
        const minute = Math.floor(s / 60);
        there.update(s, road(minute), cars(s / 60), nowhere);
        DESKTOP.walking.forEach((mover, i) => {
          const is = there.walking[i]!;
          if (is !== last[i] && (is === 0) !== (last[i] === 0)) {
            const { size } = markOf(mover, s, 5, spot());
            if (size > 0.35) odd.push(`${i} ${is ? 'comes' : 'goes'} at ${(s / 60).toFixed(1)}, size ${size}`);
          }
          last[i] = is;
        });
        most = Math.max(most, count(there.walking));
        if (minute === CAR_FREE.until - 1 && !gone && count(there.walking) === 0) gone = s / 60;
      }
    };
    there.update(5.4 * 3600, road(324, { jump: true }), true, nowhere);
    run(329, 360, (minute) => minute < 331.5);
    expect(most).toBeGreaterThan(DESKTOP.walking.length * 0.3);
    there.update(580 * 60 - 0.25, road(579, { jump: true }), false, nowhere);
    last.set(there.walking);
    run(580, 601, () => false);
    expect(odd).toEqual([]);
    expect(count(there.walking)).toBe(0);
    expect(there.busy, 'then cars may come').toBe(false);
  });

  it('nor when a fast clock goes back to the speed of life: at half past seven all stay, at eleven nobody comes back', () => {
    for (const [begin, end, left] of [[320, 450, DESKTOP.walking.length], [450, 660, 0]] as const) {
      const there = new Presence(DESKTOP);
      there.update(0, road(begin, { jump: true }), false, nowhere);
      for (let s = 0; s < 150; s += 0.25) there.update(s, road(begin + ((end - begin) * s) / 150, { fast: true }), false, nowhere);
      expect(count(there.walking), 'on the fast clock').toBe(left);
      there.update(150.25, road(end), false, nowhere);
      expect(count(there.walking), 'at the speed of life').toBe(left);
    }
  });

  it('who comes later than the streets is there in the first picture, but not among cars', () => {
    const late = new Presence(DESKTOP);
    late.update(500, road(450), false, () => true);
    expect([count(late.walking), count(late.standing)]).toEqual([DESKTOP.walking.length, DESKTOP.standing.length]);
    const among = new Presence(DESKTOP);
    among.update(500, road(331), true, () => true);
    expect(among.busy).toBe(false);
  });

  it('nobody comes while a car or a motorcycle is on the road', () => {
    const there = new Presence(DESKTOP);
    there.update(0, road(329, { jump: true }), false, nowhere);
    expect(count(there.motorcycles)).toBe(DESKTOP.motorcycles.length);
    let last = 0;
    for (let s = 0; s < 400; s += 0.25) {
      there.update(s, road(330), s < 60, nowhere);
      if (count(there.motorcycles) > 0 || s < 60) {
        expect(there.busy, `${s}`).toBe(false);
        last = s;
      }
    }
    expect(last).toBeLessThan(120);
    expect(there.busy).toBe(true);
  });

  it('those who stand somewhere come and go only where nobody sees it, and at ten in any case; so do the barriers', () => {
    const there = new Presence(DESKTOP);
    there.update(0, road(329, { jump: true }), false, nowhere);
    const step = (s: number, minute: number, seen: boolean): number => {
      there.update(s, road(minute), false, () => seen);
      return count(there.standing);
    };
    for (let s = 0; s < 200; s += 0.5) step(s, 330, true);
    expect(step(200, 331, true)).toBe(0);
    step(200.5, 331, false);
    const early = step(202, 331, false);
    expect(early).toBeGreaterThan(DESKTOP.standing.filter(({ person }) => !person).length);
    expect(early).toBeLessThan(DESKTOP.standing.length);
    step(300, 450, false);
    expect(step(302, 450, false)).toBe(DESKTOP.standing.length);
    expect(step(304, 599, true), 'still in view').toBe(DESKTOP.standing.length);
    step(306, 600, true);
    expect(step(307, 600, true)).toBe(0);
  });

  it('motorcycles come back at the ends once the road is free, on a fast clock too', () => {
    for (const fast of [false, true]) {
      const there = new Presence(DESKTOP);
      there.update(0, road(599, { jump: true, fast }), false, nowhere);
      expect(count(there.motorcycles)).toBe(0);
      for (let s = 0; s < 3; s += 0.25) there.update(s, road(600, { fast }), false, nowhere);
      const odd: number[] = [];
      let before = there.motorcycles.slice();
      for (let s = 3; s < 200; s += 0.25) {
        there.update(s, road(600, { fast }), false, nowhere);
        there.motorcycles.forEach((is, i) => is && !before[i] && odd.push(markOf(DESKTOP.motorcycles[i]!, s, 18, spot()).size));
        before = there.motorcycles.slice();
      }
      expect(Math.max(...odd)).toBeLessThan(0.25);
      expect(count(there.motorcycles)).toBe(DESKTOP.motorcycles.length);
    }
  });

  it('with less motion everybody stands at one place, and no motorcycle drives', () => {
    const there = new Presence(DESKTOP);
    there.update(null, road(450), false, nowhere);
    expect(count(there.walking)).toBe(DESKTOP.walking.length);
    there.update(null, road(700), false, nowhere);
    expect([there.busy, count(there.motorcycles)]).toEqual([false, 0]);
  });
});

/** A figure of the station: one triangle for each part of the body. */
function figure(parts: boolean): Object3D {
  const at = [[0, 1.4], [0.1, 0.6], [0.1, 0.2], [0.2, 1.2], [0.2, 0.9], [-0.1, 0.6], [-0.1, 0.2], [-0.2, 1.2], [-0.2, 0.9]] as const;
  const geometry = new BufferGeometry()
    .setAttribute('position', new Float32BufferAttribute(at.flatMap(([x, y]) => [x, y, 0, x + 0.05, y, 0, x, y + 0.05, 0]), 3))
    .setAttribute('normal', new Float32BufferAttribute(at.flatMap(() => [0, 0, 1, 0, 0, 1, 0, 0, 1]), 3))
    .setIndex(Array.from({ length: at.length * 3 }, (_, i) => i));
  const [leg, arm] = [[88, 44, 88], [133, 107, 88]];
  const row = (p: number): number[] => [p, ...(p === 0 ? [0, 140, 88] : p % 4 === 1 || p % 4 === 2 ? leg : arm)];
  if (parts) geometry.setAttribute('_part', new Uint8BufferAttribute(at.flatMap((_, p) => [row(p), row(p), row(p)].flat()), 4));
  return new Group().add(new Mesh(geometry, new MeshStandardMaterial()));
}
const figures = (parts: boolean) => Object.fromEntries(CROWD_IDS.map((id) => [id, [0, 1, 2].map(() => figure(parts))])) as Record<CrowdId, Object3D[]>;

/** Sees all of the road from above. */
function above(): OrthographicCamera {
  const camera = new OrthographicCamera(-900, 900, 900, -900, 1, 400);
  camera.position.set(-200, 200, 0);
  camera.lookAt(new Vector3(-200, 0, 0));
  return camera;
}

describe('the drawing', () => {
  const drawn = (group: Group, name: RegExp): number => group.children.reduce((n, mesh) => n + (name.test(mesh.name) && mesh.visible ? (mesh as InstancedMesh).count : 0), 0);

  it('nobody comes with figures that do not know the parts of their bodies', async () => {
    expect(await people(figures(false), { value: 0 }, false, now)).toBeNull();
  });

  it('draws each once with what belongs to it: on a Sunday people, on other days riders', async () => {
    const made = (await people(figures(true), { value: 0 }, false, now))!;
    made.move(500, road(450, { jump: true }), false, above());
    const { walking, standing: still, motorcycles } = DESKTOP;
    const having = (thing: string): number => [...walking, ...still].filter((p) => p.thing === thing).length;
    expect(drawn(made.group, /^walk-/)).toBe(walking.length + still.filter((p) => p.person).length);
    expect(['bicycle', 'board', 'camera', 'cone', 'barrier', 'motorcycle'].map((name) => drawn(made.group, new RegExp(`^${name}$`)))).toEqual(['bicycle', 'board', 'camera', 'cone', 'barrier', 'motorcycle'].map(having));
    expect(drawn(made.group, /^skates$/)).toBe(2 * having('skates'));
    expect(drawn(made.group, /^people-shades$/)).toBe(drawn(made.group, /^walk-/));
    // Its shadow walks as each one does.
    const legs = (name: RegExp): string[] =>
      (made.group.children as InstancedMesh[]).filter((mesh) => name.test(mesh.name)).flatMap((mesh) => {
        const { array, stride } = (mesh.geometry.getAttribute('legs') as InterleavedBufferAttribute).data;
        return Array.from({ length: mesh.count }, (_, i) => Array.from(array.slice(i * stride, i * stride + 4)).join());
      }).sort();
    expect(legs(/^people-shades$/)).toEqual(legs(/^walk-/));
    expect(drawn(made.group, /^ride-shades$/)).toBe(['bicycle', 'board', 'cone', 'barrier'].reduce((sum, kind) => sum + having(kind), 0));
    expect(drawn(made.group, /smoke/)).toBe(0);
    made.move(501, road(720, { jump: true }), false, above());
    expect(drawn(made.group, /^walk-/)).toBe(motorcycles.length);
    // A rider, what they ride, and one shadow of both, as high as the rider; and one draw for the smoke behind all of them.
    expect(CASTERS.motorcycle.high[3]).toBeGreaterThan(1.5);
    expect(drawn(made.group, /./)).toBe(3 * motorcycles.length + 1);
    for (const { visible, count: used, instanceMatrix } of made.group.children.filter((m) => m instanceof InstancedMesh)) if (visible) expect(instanceMatrix.updateRanges, 'only theirs goes to the graphics chip').toEqual([{ start: 0, count: used * 16 }]);
    made.dispose();
  });

  it('behind the motorcycles hangs their smoke, not behind people who ask for less motion, nor on the road of a Sunday', async () => {
    const made = (await people(figures(true), { value: 0 }, false, now))!;
    const smoke = made.group.getObjectByName('motorcycles-smoke') as Exhaust['mesh'];
    const seen = (seconds: number | null, minute: number, jump = false): boolean => {
      made.move(seconds, road(minute, { jump }), false, above());
      return smoke.visible;
    };
    expect(seen(501, 720, true)).toBe(true);
    const whole = DESKTOP.motorcycles.flatMap((mover, i) => {
      const [{ spot: at, size }, puffs] = [markOf(mover, 501, 18, spot()), trail(smoke, i, 501)];
      return size === 1 && puffs.length ? { newest: Math.hypot(puffs[0]!.x - at.x, puffs[0]!.z - at.z), oldest: Math.hypot(puffs.at(-1)!.x - at.x, puffs.at(-1)!.z - at.z) } : [];
    });
    // About a third of the 32.
    expect(whole.length).toBeGreaterThan(8);
    for (const { newest, oldest } of whole) {
      expect(newest).toBeGreaterThan(0.9);
      expect(newest).toBeLessThan(2.6);
      expect(oldest).toBeGreaterThan(14);
    }
    made.setOpacity(0.4);
    expect(smoke.material.uniforms['opacity']!.value).toBe(0.4);
    expect([seen(null, 720), seen(501.1, 720), seen(501.2, 450, true)]).toEqual([false, true, false]);
    made.dispose();
  });

  it('everybody is drawn as tall as they are, looks where they go, and takes the steps of their speed', async () => {
    const made = (await people(figures(true), { value: 0 }, false, now))!;
    made.move(500, road(450, { jump: true }), false, above());
    const bodies = (made.group.children as InstancedMesh[]).filter(({ name }) => name.startsWith('walk-')).flatMap((mesh) => {
      const legs = mesh.geometry.getAttribute('legs');
      return Array.from({ length: mesh.count }, (_, i) => ({ m: Array.from(mesh.instanceMatrix.array.slice(i * 16, i * 16 + 16)), legs: [legs.getX(i), legs.getY(i), legs.getZ(i), legs.getW(i)] }));
    });
    const alone = DESKTOP.walking.filter(({ thing, right }) => !thing && right === 0).map((mover) => ({ mover, mark: markOf(mover, 500, 5, spot()) })).filter(({ mark }) => mark.size === 1);
    expect(alone.length).toBeGreaterThan(30);
    for (const { mover: { person, line, stride, phase }, mark: { spot: at, metres } } of alone) {
      const { m, legs } = bodies.find((body) => Math.hypot(body.m[12]! - at.x, body.m[14]! - at.z) < 0.05)!;
      const tall = person.size;
      [m[0]!, m[5]!, m[8]!, m[10]!].forEach((v, k) => expect(v).toBeCloseTo([at.dz * tall, tall, at.dx * tall, at.dz * tall][k]!, 4));
      const gait = line.speed > 2 ? RUN : CROWD_IDS[person.figure] === 'crowd-hijab' ? SHORT_STEPS : WALK;
      expect(stride).toBeCloseTo(gait.stride * tall);
      const { hip, knee } = stepping({ hip: 0.88, knee: 0.44, shoulder: 1.33, elbow: 1.07 }, gait, metres / stride + phase);
      // The table of the poses is off by 0.109 at most, where a foot lands.
      expect(Math.max(...[hip[0], knee[0], hip[1], knee[1]].map((v, k) => Math.abs(v - legs[k]!)))).toBeLessThan(0.11);
    }
    made.dispose();
  });

  it('only who is in the picture is drawn', async () => {
    const made = (await people(figures(true), { value: 0 }, true, now))!;
    const camera = above();
    camera.position.y = -50;
    camera.lookAt(-200, -100, 0);
    made.move(500, road(450, { jump: true }), false, camera);
    expect(drawn(made.group, /./)).toBe(0);
    expect(made.busy, 'but it counts').toBe(true);
    made.dispose();
  });

  it('whoever is just out of the picture still throws a shadow into it', async () => {
    const made = (await people(figures(true), { value: 0 }, false, now))!;
    const from = thrownBy.from.value.clone();
    // Low in the north: the shadow of 1.8 m is 6 m long.
    thrownBy.from.value.set(0.96, 0.28, 0);
    made.move(500, road(450, { jump: true }), false, above());
    const shades = made.group.getObjectByName('people-shades') as InstancedMesh;
    const places = (): [number, number][] => Array.from({ length: shades.count }, (_, i) => [shades.instanceMatrix.array[i * 16 + 12]!, shades.instanceMatrix.array[i * 16 + 14]!]);
    const [x, z] = places()[0]!;
    const seen = (to: number): boolean => {
      const camera = new OrthographicCamera(-1, 1, 1, -1, 1, 400);
      camera.position.set(x + to, 200, z);
      camera.lookAt(x + to, 0, z);
      made.move(500, road(450), false, camera);
      return places().some(([a, b]) => Math.hypot(a - x, b - z) < 0.01);
    };
    expect([seen(-6.5), seen(-2), seen(4.5)], 'the tip of the shadow, its middle, the other side').toEqual([true, true, false]);
    thrownBy.from.value.copy(from);
    made.dispose();
  });

  it('comes in with one opacity, takes no part in picking and makes no phone load the finest figures', async () => {
    const made = (await people(figures(true), { value: 0 }, true, now))!;
    made.setOpacity(0.25);
    const meshes = made.group.children as InstancedMesh[];
    expect(new Set(meshes.filter(({ name }) => !name.startsWith('walk-')).map(({ material }) => (material as ShaderMaterial).uniforms?.['opacity']?.value ?? (material as MeshStandardMaterial).opacity))).toEqual(new Set([0.25]));
    for (const mesh of meshes) expect(mesh.raycast.length).toBe(0);
    made.move(500, road(450, { jump: true }), false, above());
    const { at } = PHONE.standing.find((p) => p.person)!;
    expect(closest(made.group, new Set(CROWD_IDS), new Vector3(at.x, 1, at.z))).toBeNull();
    made.dispose();
  });
});

it('no rider wears the green, orange or yellow of an operator', () => {
  const { h, s, l } = { h: 0, s: 0, l: 0 };
  for (const who of [DESKTOP, PHONE]) for (const { person } of who.motorcycles) {
    const jacket = new Color().copy(person.dress.shirt).getHSL({ h, s, l });
    expect(jacket.s < 0.25 || jacket.h > 0.5 || jacket.h < 0.03, person.dress.shirt.getHexString()).toBe(true);
  }
});
