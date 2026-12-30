import { act } from '@testing-library/react';
import { BoxGeometry, CustomBlending, FrontSide, Group, Mesh, MeshStandardMaterial, Object3D, OneFactor, OneMinusSrcAlphaFactor, Vector3, type MeshBasicMaterial } from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Train } from '../contracts/types';
import { I18nProvider } from '../i18n/I18nProvider';
import { TRACK_Z, type Track } from '../scene/layout';
import { mountScene, type TestRoot } from '../scene/testRoot';
import { StoreProvider } from '../state/StoreProvider';
import { createStationStore } from '../state/store';
import { makeDelta, makeSnapshot } from '../state/testMessages';
import { Trains } from './Trains';

const LENS = { x: 9.6, white: 0.72, red: 0.92 };

/** A head car as the files have it: the white lenses lit and the red ones dark, each colour in one mesh for both sides. */
function head(): Object3D {
  const lens = (name: string, z: number, lit: number) =>
    new Mesh(
      mergeGeometries([z, -z].map((side) => new BoxGeometry(0.1, 0.1, 0.1).translate(LENS.x, 3, side))),
      new MeshStandardMaterial({ name, color: '#808080', emissive: '#ffffff', emissiveIntensity: lit }),
    );
  return new Group().add(lens('livery.headlight', LENS.white, 1), lens('livery.taillight', LENS.red, 0));
}

let root: TestRoot | undefined;
afterEach(() => {
  root?.unmount();
  root = undefined;
  vi.unstubAllGlobals();
});

const train = (track: Track, state: Train['state']) => ({ id: 'TS-01', track, state, position_m: 150, load: 0, delay_s: 0 }) as Train;

async function mount(track: Track, state: Train['state']) {
  vi.stubGlobal('matchMedia', () => ({ matches: false, addEventListener: () => {}, removeEventListener: () => {} }));
  const store = createStationStore();
  store.receive(makeSnapshot(1, { trains: [train(track, state)] }));
  root = await mountScene(
    <I18nProvider initialLang="id">
      <StoreProvider store={store}>
        <Trains head={head()} middle={new Group()} nearHead={head()} nearMiddle={new Group()} />
      </StoreProvider>
    </I18nProvider>,
    [0, 10, 60],
    [0, 0, 0],
  );
  return store;
}

/** `<colour> <end by the world's x>` of each lit lens. */
function lit(): string[] {
  const { scene } = root!.state;
  scene.updateMatrixWorld(true);
  return (scene.getObjectsByProperty('isMesh', true) as Mesh<BoxGeometry, MeshStandardMaterial>[])
    .filter(({ material }) => material.name.startsWith('livery.') && material.emissive.getHex() !== 0)
    .map(({ matrixWorld, material }) => `${material.name === 'livery.headlight' ? 'white' : 'red'} ${new Vector3(LENS.x, 0, 0).applyMatrix4(matrixWorld).x > 0 ? '+' : '-'}`)
    .sort();
}

/** What is painted round the train, corner by corner: its place, the way it looks, the light that it adds and how much it darkens. */
function painted() {
  const { scene } = root!.state;
  scene.updateMatrixWorld(true);
  const paint = (scene.getObjectsByProperty('isMesh', true) as Mesh<BoxGeometry, MeshBasicMaterial>[]).find(({ material }) => material.blending === CustomBlending)!;
  const { position, color, normal } = paint.geometry.attributes as Record<string, Mesh['geometry']['attributes'][string]>;
  const corners = Array.from({ length: position!.count }, (_, i) => ({
    at: new Vector3().fromBufferAttribute(position!, i).applyMatrix4(paint.matrixWorld),
    way: new Vector3().fromBufferAttribute(normal!, i).transformDirection(paint.matrixWorld).round(),
    light: color!.getX(i),
    color: color!.getY(i) > color!.getX(i) / 2 ? 'white' : 'red',
    dark: color!.getW(i),
  }));
  return { paint, corners };
}

describe('a train comes from -x, stops at the end of the line and leaves the way it came', () => {
  it.each([1, 2] as const)('track %i: white lamps lead and red ones follow, from afar and from close by', async (track) => {
    const store = await mount(track, 'approaching');
    const at = (state: Train['state'], seq: number) => {
      act(() => store.receive(makeDelta(seq, { trains: [train(track, state)] })));
      return lit();
    };
    const [comes, leaves] = [['red -', 'red -', 'white +', 'white +'], ['red +', 'red +', 'white -', 'white -']];
    expect(lit()).toEqual(comes);
    const states = ['arriving', 'doors_open', 'boarding', 'doors_closed', 'departing', 'departed'] as const;
    const seen = states.map((state, i) => [state, at(state, i + 2)] as const);
    expect(Object.fromEntries(seen)).toEqual({ arriving: comes, doors_open: comes, boarding: leaves, doors_closed: leaves, departing: leaves, departed: leaves });
  });

  it.each([['arriving', 1], ['departing', -1]] as const)('%s: each lit lamp has its light before it, which shines away from the train and ends at the walls with it', async (state, ahead) => {
    await mount(2, state);
    const inside = lit();
    const { paint: { material }, corners } = painted();
    // The middle of a disc has many corners.
    const found = [...new Map(corners.filter(({ light }) => light > 1.99).map((corner) => [corner.at.toArray().map((v) => v.toFixed(2)).join(), corner])).values()];
    expect(found).toHaveLength(4);
    for (const { color, at, way } of found) {
      const end = color === 'white' ? ahead : -ahead;
      expect(way.x, color).toBe(end);
      expect(at.x * end, color).toBeCloseTo(50 + LENS.x + 0.05 + 0.2);
      expect(Math.abs(at.z - TRACK_Z[2]), color).toBeCloseTo(LENS[color as 'white' | 'red']);
    }
    expect(inside).toHaveLength(4);
    expect(material).toMatchObject({ side: FrontSide, depthWrite: false, transparent: true, blendSrc: OneFactor, blendDst: OneMinusSrcAlphaFactor });
    expect(material.clippingPlanes).toHaveLength(2);
  });

  it.each([['arriving', 1], ['departing', -1]] as const)('%s: the lamps light the track before them, white where it goes and red behind it, and under the train it is dark', async (state, ahead) => {
    await mount(1, state);
    const { paint, corners } = painted();
    expect(paint.renderOrder, 'before the thin walls of the overview').toBeLessThan(0);
    const track = corners.filter(({ way }) => way.y === 1);
    const from = (color: string) => track.filter((corner) => corner.light > 0.02 && corner.color === color).map(({ at }) => at.x * (color === 'white' ? ahead : -ahead));
    for (const color of ['white', 'red']) expect(Math.min(...from(color)), color).toBeGreaterThan(60);
    const [white, red] = [Math.max(...from('white')), Math.max(...from('red'))];
    expect([white > 68, red > 63, red < 66], 'the weak ones less far').toEqual([true, true, true]);
    const dark = (from: number, to: number) => track.filter(({ at, light }) => light === 0 && Math.abs(at.x) > from && Math.abs(at.x) < to && Math.abs(at.z - TRACK_Z[1]) < 1.3).map((corner) => corner.dark);
    expect(Math.min(...dark(0, 58.9))).toBeCloseTo(0.8);
    expect(Math.max(...dark(59.9, 70)), 'and it ends softly with the nose').toBeLessThan(0.1);
    const top = -1.15;
    for (const { at } of track.filter((corner) => corner.dark > 0)) expect([at.y > top - 0.174, at.y < top - 0.05], 'on the slab: the rails stand out of it').toEqual([true, true]);
  });
});
