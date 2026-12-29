import { createRoot, extend } from '@react-three/fiber';
import { act } from '@testing-library/react';
import * as THREE from 'three';
import { expect, it, vi } from 'vitest';
import { createStationStore } from '../state/store';
import { StoreProvider } from '../state/StoreProvider';
import { makeSnapshot } from '../state/testMessages';
import { setOutdoors, setShellView } from './cutaway';
import { HAZE, INTERIOR_BG, Lighting } from './Lighting';
import { skyUniforms } from './skyLook';

async function mount(...things: THREE.Object3D[]) {
  vi.spyOn(THREE.PMREMGenerator.prototype, 'fromScene').mockReturnValue({ texture: new THREE.Texture(), dispose() {} } as never);
  extend(THREE as never);
  const gl = { shadowMap: { autoUpdate: true }, xr: { addEventListener() {}, removeEventListener() {} }, render() {}, setSize() {}, setPixelRatio() {}, domElement: document.createElement('canvas') };
  const root = createRoot(gl.domElement);
  await root.configure({ gl: gl as never, frameloop: 'never', size: { width: 1, height: 1, top: 0, left: 0 } });
  const store = createStationStore();
  let r3f!: ReturnType<ReturnType<typeof root.render>['getState']>;
  await act(async () => {
    r3f = root.render(<StoreProvider store={store}><Lighting />{things.map((o) => <primitive key={o.uuid} object={o} />)}</StoreProvider>).getState();
  });
  return { gl, root, store, scene: r3f.scene, frame: () => act(() => r3f.advance(0)) };
}

it('a thing that moves makes the light draw its shadows again', async () => {
  const train = new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshBasicMaterial());
  train.castShadow = true;
  const { gl, root, scene } = await mount(train);
  const { shadow } = scene.getObjectByProperty('isDirectionalLight', true) as THREE.DirectionalLight;
  /** What three.js does before it draws a map. */
  const asks = () => {
    shadow.needsUpdate = false;
    scene.updateMatrixWorld();
    scene.onBeforeRender(gl as never, scene, null as never, null as never, null as never, null as never);
    return shadow.needsUpdate;
  };
  expect([asks(), asks()]).toEqual([true, false]);
  train.position.x += 1;
  expect(asks()).toBe(true);
  act(() => root.unmount());
});

it('the haze is there before the first picture, and has a strength only over the street, in the colour of the horizon', async () => {
  const { root, store, scene, frame } = await mount();
  const fog = scene.fog as THREE.FogExp2;
  const strength = () => (frame(), fog.density);
  expect(fog).toMatchObject({ isFogExp2: true, density: 0 });
  setOutdoors(true);
  expect(strength(), 'without a clock there is no sky either').toBe(0);
  store.receive(makeSnapshot(100, { sim_time: '12:00:00' }));
  expect(strength()).toBe(HAZE);
  const dome = scene.getObjectByProperty('renderOrder', -1) as THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial>;
  const noon = fog.color.getHex();
  expect(noon).toBe(dome.material.uniforms['skyHorizon']!.value.getHex());
  store.receive(makeSnapshot(101, { sim_time: '18:05:00' }));
  expect(strength()).toBe(HAZE);
  expect(fog.color.getHex()).toBe(dome.material.uniforms['skyHorizon']!.value.getHex());
  expect(fog.color.getHex()).not.toBe(noon);
  setOutdoors(false);
  expect(strength(), 'in the station').toBe(0);
  setShellView('all');
  expect(strength(), 'on "Semua"').toBe(0);
  setShellView('solid');
  expect(scene.fog, 'never another one: that would build every shader again').toBe(fog);
  act(() => root.unmount());
});

it('without a clock there is no sky, and the streets end in the plain background: at the start, and on the way back from a recording', async () => {
  const { root, store, frame } = await mount();
  const plain = new THREE.Color(INTERIOR_BG).getHexString();
  const ends = (): string[] => (frame(), Object.values(skyUniforms).map(({ value }) => value.getHexString()));
  setOutdoors(true);
  expect(ends()).toEqual([plain, plain]);
  store.receive(makeSnapshot(100, { sim_time: '20:00:00' }));
  expect(ends()).not.toContain(plain);
  store.restart(null);
  expect(ends()).toEqual([plain, plain]);
  setOutdoors(false);
  act(() => root.unmount());
});
