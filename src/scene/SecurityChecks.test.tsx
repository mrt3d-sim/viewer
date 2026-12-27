import { act } from '@testing-library/react';
import type { ReactNode } from 'react';
import { Box3, BoxGeometry, Group, Mesh, MeshStandardMaterial, Raycaster, Vector3, type BufferAttribute, type BufferGeometry } from 'three';
import { afterEach, describe, expect, it } from 'vitest';
import type { Snapshot } from '../contracts/types';
import { createStationStore } from '../state/store';
import { StoreProvider } from '../state/StoreProvider';
import { makeSnapshot } from '../state/testMessages';
import { AMBIENT_FOOTPRINT, AMBIENT_PROPS, CONCOURSE_PUBLIC, CONCOURSE_Y, facilityRect, footprint, grow, HALL_COLUMNS, HALL_ROOMS, inRect, SECURITY_CHECKS, SECURITY_RECTS, SORTED_BIN_RECTS, type Rect } from './layout';
import { bagAt, ROUND_S, SecurityChecks, securityChecks } from './SecurityChecks';
import { mountScene, type TestRoot } from './testRoot';
import { COME_MS } from './warmUp';

const part = (name: string): Mesh<BoxGeometry, MeshStandardMaterial> => Object.assign(new Mesh(new BoxGeometry(), new MeshStandardMaterial({ roughness: 0.4 })), { name, castShadow: true, receiveShadow: true });
const [steel, top] = [part('ticket-gate-body'), part('ticket-gate-top')];
const cabinet = new Group().add(steel, top);
const meshes = securityChecks(cabinet);
const corners = meshes.flatMap(({ geometry: { attributes } }) => Array.from({ length: attributes['position']!.count }, (_, i) => new Vector3().fromBufferAttribute(attributes['position']!, i)));

/** The middle of each machine and which way along X one walks there. */
const ENDS = [['GATE-1', -42.9, 1], ['GATE-2', 34.9, -1]] as const;
/** What a line of `metres` meets from a point that many metres along the way, at that Z, that high over the floor. */
const meets = (x: number, way: number, [along, high, z]: [number, number, number], towards: [number, number, number], metres: number): number =>
  new Raycaster(new Vector3(x + way * along, CONCOURSE_Y + high, z), new Vector3(...towards).normalize(), 0, metres).intersectObjects(meshes).length;

it('is made of the steel of the gates and of their black without its shine, one mesh for each', () => {
  expect(meshes.map((m) => m.material)).toEqual([steel.material, expect.any(MeshStandardMaterial)]);
  expect((meshes[1]!.material as MeshStandardMaterial).roughness).toBeGreaterThan(top.material.roughness);
  for (const mesh of meshes) expect([mesh.castShadow, mesh.receiveShadow]).toEqual([true, true]);
});

describe.each(ENDS)('before %s', (_, x, way) => {
  const here = corners.filter((at) => Math.abs(at.x - x) < 10).map((at) => ({ along: (at.x - x) * way, high: at.y - CONCOURSE_Y, z: at.z }));

  it('has the machine and the detector where they were tried, in their measures', () => {
    const cabinetOf = here.filter(({ along, high, z }) => Math.abs(along) < 0.721 && high > 0.8 && Math.abs(z + 3.72) < 0.47);
    const size = (of: 'along' | 'high' | 'z', from: typeof here): [number, number] => [Math.min(...from.map((v) => v[of])), Math.max(...from.map((v) => v[of]))];
    expect(size('along', cabinetOf).map((v) => +v.toFixed(2))).toEqual([-0.72, 0.72]);
    expect(size('z', cabinetOf).map((v) => +v.toFixed(2))).toEqual([-4.18, -3.26]);
    expect(size('high', cabinetOf)[1]).toBeCloseTo(1.36);
    const belt = here.filter(({ high, z }) => high > 0.6 && high < 0.76 && Math.abs(z + 3.72) < 0.37);
    expect(size('along', belt).map((v) => +v.toFixed(2))).toEqual([-1.55, 1.75]);
    const detector = here.filter(({ along, high, z }) => high > 1.5 && Math.abs(along - 0.3) < 0.4 && z < -4.3);
    expect(size('high', detector)[1]).toBeCloseTo(2.24);
    // 0.72 m wide inside, and nothing in the way through it.
    for (const high of [0.05, 0.9, 1.9]) {
      for (const off of [-0.35, 0, 0.35]) expect(meets(x, way, [-0.1, high, -4.86 + off], [way, 0, 0], 1), `${high} ${off}`).toBe(0);
      for (const off of [-0.37, 0.37]) expect(meets(x, way, [-0.1, high, -4.86 + off], [way, 0, 0], 1), `${high} ${off}`).toBeGreaterThan(0);
    }
  });

  it('stands on the floor, 0.6 m off the guide strips, and nobody else stands on its place', () => {
    /** ../assets/params/shell.yaml floor_bands of the hall. */
    const strips: Rect[] = [[-138.3, -38.6, -6.25, -5.95], [-38.9, -38.6, -5.95, 5], [31, 31.3, -6.25, 5], [31.3, 39.5, -6.25, -5.95], [39.5, 39.8, -9.7, 9.7]].map(([x0, x1, z0, z1]) => ({ x: [x0!, x1!], z: [z0!, z1!] }));
    expect(Math.min(...here.map(({ high }) => high))).toBeCloseTo(0);
    for (const at of corners) {
      expect(strips.some((r) => inRect(r, at.x, at.z, -0.599)), at.toArray().join(' ')).toBe(false);
      expect(SECURITY_RECTS.some((r) => inRect(r, at.x, at.z)), at.toArray().join(' ')).toBe(true);
    }
  });
});

it('leaves a way 1.5 m wide to the ticket machines, the counters, the wide gates and every way out', () => {
  const machines = AMBIENT_PROPS.tvm.map(({ position: [x, , z], yaw }) => footprint(x, z, AMBIENT_FOOTPRINT.tvm, yaw));
  const taken = [...SECURITY_RECTS, ...SORTED_BIN_RECTS, ...HALL_COLUMNS, ...HALL_ROOMS, ...machines, facilityRect('GATE-1'), facilityRect('GATE-2')].map((r) => grow(r, 0.75));
  const round = Array.from({ length: 16 }, (_, i) => [0.75 * Math.cos((i * Math.PI) / 8), 0.75 * Math.sin((i * Math.PI) / 8)] as const);
  const free = (x: number, z: number): boolean => !taken.some((r) => inRect(r, x, z, 0.001)) && round.every(([dx, dz]) => CONCOURSE_PUBLIC.some((r) => inRect(r, x + dx, z + dz)));
  /** Where one gets from there in steps of 0.2 m, along 24 m of the hall. */
  const reached = (from: readonly [number, number]): [number, number][] => {
    const seen = new Set<string>();
    const places: [number, number][] = [];
    const next = [[0, 0]];
    for (let at = next.pop(); at; at = next.pop()) {
      const [i, j] = at as [number, number];
      const [x, z] = [from[0] + i * 0.2, from[1] + j * 0.2];
      if (seen.has(`${i} ${j}`) || Math.abs(i) > 120 || !free(x, z)) continue;
      seen.add(`${i} ${j}`);
      places.push([x, z]);
      next.push([i + 1, j], [i - 1, j], [i, j + 1], [i, j - 1]);
    }
    return places;
  };
  for (const [from, places] of [
    // From the corridor of Entrances A and C.
    [[-54, -6.2], { 'ticket machines': [-44.4, -7.95], 'the others': [-40.4, -7.95], 'the south office': [-46.1, -0.2], 'the office in the line': [-38.6, 0], 'the wide gate': [-37.1, 8.25], 'D and E': [-42, 8.9] }],
    // From the mouth of Entrance B.
    [[37, -8.9], { 'the north office': [48.4, -5], 'the office in the line': [31, 0], 'the wide gate': [29.5, 8.25], 'ticket machines': [46, 7.9], F: [39, 8.9] }],
  ] as const) {
    const ways = reached(from);
    for (const [name, to] of Object.entries(places)) expect(ways.some(([x, z]) => Math.hypot(x - to[0], z - to[1]) < 0.2), `${from.join(' ')} to ${name}`).toBe(true);
  }
});

it('has a guard who looks at who comes, and people who stand clear of everything and of each other', () => {
  for (const [i, { people }] of SECURITY_CHECKS.entries()) {
    const way = ENDS[i]![2];
    const [, comer, collector, guard] = people;
    expect(people.map((p) => p.figure).filter((f) => f === 'guard')).toHaveLength(1);
    expect(new Set(people.map((p) => p.figure)).size).toBe(4);
    const looks = Math.atan2(comer!.position[0] - guard!.position[0], comer!.position[2] - guard!.position[2]);
    expect(Math.cos(guard!.yaw - looks)).toBeGreaterThan(0.99);
    // The one who waits for a bag stands at the end of the belt and looks along it.
    expect(meets(collector!.position[0], way, [0, 0.7, collector!.position[2]], [-way, 0, 0], 0.7)).toBeGreaterThan(0);
    for (const { figure, position: [x, , z] } of people) {
      expect(inRect(SECURITY_RECTS[i]!, x, z, 0.35), figure).toBe(true);
      for (const high of [0.1, 0.5, 0.7, 0.9, 1.4]) for (let k = 0; k < 12; k++) {
        const turn = (k * Math.PI) / 6;
        expect(meets(x, way, [0, high, z], [Math.cos(turn), 0, Math.sin(turn)], 0.3), `${figure} ${high} ${k}`).toBe(0);
      }
      for (const other of people) if (other.position[0] !== x) expect(Math.hypot(other.position[0] - x, other.position[2] - z), `${figure} ${other.figure}`).toBeGreaterThan(0.9);
    }
  }
});

describe('the bag', () => {
  it('comes softly, goes through the tunnel at the pace of the belt, waits and goes softly, again and again without a jump', () => {
    const frames = Array.from({ length: Math.ceil(ROUND_S * 60 * 2.5) }, (_, i) => bagAt(i / 60));
    expect(new Set(frames.map(({ there }) => there > 0))).toEqual(new Set([false, true]));
    frames.slice(1).forEach(({ along, there }, i) => {
      const before = frames[i]!;
      expect(Math.abs(there - before.there)).toBeLessThan(0.03);
      if (there > 0.03) expect(along - before.along).toBeGreaterThanOrEqual(0);
      if (there > 0.03) expect(along - before.along).toBeLessThan(0.2 / 60 + 1e-6);
      // Half see-through only before and behind the machine.
      if (there < 1) expect(Math.abs(along)).toBeGreaterThan(1.1);
    });
  });

  let root: TestRoot | undefined;
  afterEach(() => {
    root?.unmount();
    delete document.documentElement.dataset['motion'];
  });
  function checks(over: Partial<Snapshot>, covered = false): ReactNode {
    const store = createStationStore();
    store.receive(makeSnapshot(1, over));
    return (
      <StoreProvider store={store}>
        <SecurityChecks cabinet={cabinet} covered={covered} />
      </StoreProvider>
    );
  }
  /** The first of the two meshes of a bag. */
  const cloth = (kind: string): Mesh<BufferGeometry, MeshStandardMaterial> => root!.state.scene.getObjectByName(kind)!.children[0] as Mesh<BufferGeometry, MeshStandardMaterial>;
  /** Where the bags are on their belts, and which of the two one sees, that many seconds later. */
  async function after(seconds: number, over: Partial<Snapshot> = {}): Promise<[along: number, seen: string][]> {
    root = await mountScene(checks(over), [0, 10, 0], [-40, 9, -4]);
    act(() => root!.state.advance(seconds));
    return root.state.scene.getObjectsByProperty('name', 'bag').map((bag) => [+bag.position.x.toFixed(3), bag.children.filter(({ visible }) => visible && bag.visible).map(({ name }) => name).join()]);
  }
  const clock = { day_type: 'weekday', multiplier: 1, paused: false, seed: 42 } as const;
  /** The same, counted from the first bag, which lies on the belt when the page opens. */
  const both = (seconds: number): [number, string][] => ['suitcase', 'backpack'].map((kind) => [+bagAt(COME_MS / 1000 + seconds).along.toFixed(3), kind]);

  it('moves at both ends in real time, also when the simulation runs faster', async () => {
    expect(await after(5, { clock })).toEqual(both(5));
    root!.unmount();
    expect(await after(5, { clock: { ...clock, multiplier: 60 } })).toEqual(both(5));
    expect(both(5)).not.toEqual(both(6));
  });

  it('is a suitcase and a backpack in turn, and never the same one at both checks', async () => {
    const seen: string[][] = [];
    for (const round of [0, 1, 2]) {
      seen.push((await after(round * ROUND_S + 5, { clock })).map(([, kind]) => kind));
      root!.unmount();
    }
    expect(seen).toEqual([['suitcase', 'backpack'], ['backpack', 'suitcase'], ['suitcase', 'backpack']]);
  });

  it('is there at once, and goes softly', async () => {
    await after(ROUND_S / 2, { clock });
    expect(cloth('suitcase').material.opacity).toBe(1);
    act(() => root!.state.advance(ROUND_S - 1.5 * (COME_MS / 1000)));
    expect(cloth('suitcase').material.opacity).toBeCloseTo(0.5, 5);
  });

  it('is made when the loading screen goes; before that a speck in its materials stands for it', async () => {
    const long = (kind: string): number => new Box3().setFromBufferAttribute(cloth(kind).geometry.attributes['position'] as BufferAttribute).getSize(new Vector3()).x;
    root = await mountScene(checks({ clock }, true), [0, 10, 0], [-40, 9, -4]);
    const before = ['suitcase', 'backpack'].map((kind) => cloth(kind).material);
    for (const kind of ['suitcase', 'backpack']) {
      expect(long(kind)).toBeCloseTo(0.01, 5);
      expect(cloth(kind).geometry.attributes['normal']).toBeDefined();
    }
    root.render(checks({ clock }));
    for (const kind of ['suitcase', 'backpack']) expect(long(kind)).toBeGreaterThan(0.4);
    expect(['suitcase', 'backpack'].map((kind) => cloth(kind).material)).toEqual(before);
  });

  it.each(['suitcase', 'backpack'])('a %s lies on the belt and goes through the tunnel with room to spare', async (kind) => {
    const [{ machine: { position: [x, , z] } }] = SECURITY_CHECKS as [(typeof SECURITY_CHECKS)[number]];
    await after(0, { clock });
    const box = (): Box3 => {
      root!.state.scene.updateMatrixWorld();
      return new Box3().setFromObject(root!.state.scene.getObjectByName(kind)!).translate(new Vector3(-x, -CONCOURSE_Y - 0.72, -z));
    };
    const laid = box();
    expect(laid.min.y).toBeCloseTo(0, 2);
    // The tunnel is 0.64 m wide and 0.43 m high over the belt, the belt itself 0.6 m wide.
    expect(laid.max.y).toBeLessThan(0.33);
    expect(Math.max(-laid.min.z, laid.max.z)).toBeLessThan(0.27);
    // Whole on the belt before the machine, and behind it.
    expect(laid.min.x).toBeGreaterThan(-1.55);
    expect(laid.max.x).toBeLessThan(-0.72);
    act(() => root!.state.advance(ROUND_S - 1.5));
    expect(box().min.x).toBeGreaterThan(0.72);
    expect(box().max.x).toBeLessThan(1.75);
  });

  it('stands on the belt while the simulation is paused, also when the page opens then', async () => {
    expect(await after(5, { clock: { ...clock, paused: true } })).toEqual(both(0));
  });

  it('with less motion one of each waits at the end of the belts', async () => {
    document.documentElement.dataset['motion'] = 'less';
    const waits = await after(5, { clock });
    expect(waits).toEqual(both(ROUND_S - 1));
    root!.unmount();
    expect(await after(9, { clock })).toEqual(waits);
  });

  it('is not there while the station is closed, and the screens are dark', async () => {
    const pictures = (): boolean[] => root!.state.scene.getObjectsByProperty('name', 'scan').map(({ visible }) => visible);
    await after(5);
    expect(pictures()).toEqual([true, true]);
    root!.unmount();
    expect((await after(5, { platforms: [{ track: 1, occupancy: 0, crowd_level: 'normal', waiting: 0 }] })).map(([, seen]) => seen)).toEqual(['', '']);
    expect(pictures()).toEqual([false, false]);
  });
});
