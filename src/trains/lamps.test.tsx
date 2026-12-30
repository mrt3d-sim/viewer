import { act } from '@testing-library/react';
import { AdditiveBlending, BoxGeometry, FrontSide, Group, Mesh, MeshStandardMaterial, Object3D, Vector3, type MeshBasicMaterial } from 'three';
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

/** Where the light is strongest: its colour, place and the way it shines. */
function lights() {
  const { scene } = root!.state;
  const glow = (scene.getObjectsByProperty('isMesh', true) as Mesh[]).find(({ material }) => (material as MeshBasicMaterial).blending === AdditiveBlending)!;
  const { position, color, normal } = glow.geometry.attributes as Record<string, Mesh['geometry']['attributes'][string]>;
  const found = new Map<string, { color: string; at: Vector3; way: number }>();
  for (let i = 0; i < position!.count; i++) {
    if (color!.getX(i) < 0.99) continue;
    const at = new Vector3().fromBufferAttribute(position!, i).applyMatrix4(glow.matrixWorld);
    found.set(at.toArray().map((v) => v.toFixed(2)).join(), {
      color: color!.getY(i) > 0.5 ? 'white' : 'red',
      at,
      way: Math.round(new Vector3().fromBufferAttribute(normal!, i).transformDirection(glow.matrixWorld).x),
    });
  }
  return { material: glow.material as MeshBasicMaterial, found: [...found.values()] };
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
    const { material, found } = lights();
    expect(found).toHaveLength(4);
    for (const { color, at, way } of found) {
      const end = color === 'white' ? ahead : -ahead;
      expect(way, color).toBe(end);
      expect(at.x * end, color).toBeCloseTo(50 + LENS.x + 0.05 + 0.2);
      expect(Math.abs(at.z - TRACK_Z[2]), color).toBeCloseTo(LENS[color as 'white' | 'red']);
    }
    expect(inside).toHaveLength(4);
    expect(material).toMatchObject({ side: FrontSide, depthWrite: false, transparent: true });
    expect(material.clippingPlanes).toHaveLength(2);
  });
});
