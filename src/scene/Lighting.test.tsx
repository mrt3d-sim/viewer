import { createRoot, extend } from '@react-three/fiber';
import { act } from '@testing-library/react';
import { readFileSync } from 'node:fs';
import * as THREE from 'three';
import { expect, it, vi } from 'vitest';
import { dayOfYear } from '../state/simTime';
import { createStationStore } from '../state/store';
import { StoreProvider } from '../state/StoreProvider';
import { makeSnapshot } from '../state/testMessages';
import { STANDS } from '../world/shopWindows';
import { setOutdoors, setShellView } from './cutaway';
import { setFloor } from './floors';
import { ENV_INTENSITY, HAZE, INTERIOR_BG, Lighting } from './Lighting';
import { SHADOW_LAYER } from './nearAndFar';
import { skyUniforms } from './skyLook';
import { isAside, SUN_MAPS } from './sunMaps';
import { thrownBy } from './thrown';
import { hazeAt, lightFrom, skyAt } from './timeOfDay';

async function mount(...things: THREE.Object3D[]) {
  vi.spyOn(THREE.PMREMGenerator.prototype, 'fromScene').mockReturnValue({ texture: new THREE.Texture(), dispose() {} } as never);
  extend(THREE as never);
  const gl = { shadowMap: { autoUpdate: true }, xr: { addEventListener() {}, removeEventListener() {} }, render() {}, setSize() {}, setPixelRatio() {}, domElement: document.createElement('canvas') };
  const root = createRoot(gl.domElement);
  await root.configure({ gl: gl as never, frameloop: 'never', size: { width: 1, height: 1, top: 0, left: 0 } });
  const store = createStationStore();
  let r3f!: ReturnType<ReturnType<typeof root.render>['getState']>;
  await act(async () => {
    r3f = root.render(<StoreProvider store={store}><Lighting phone={false} />{things.map((o) => <primitive key={o.uuid} object={o} />)}</StoreProvider>).getState();
  });
  return { gl, root, store, scene: r3f.scene, camera: r3f.camera, frame: () => act(() => r3f.advance(0)) };
}

it('a thing that moves makes the light draw its shadows again', async () => {
  const train = new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshBasicMaterial());
  train.castShadow = true;
  train.position.y = 20;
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

it('every light throws the shadow of what is drawn, and of what is there for its shadow alone', async () => {
  const { root, scene } = await mount();
  const lights = scene.getObjectsByProperty('isDirectionalLight', true) as THREE.DirectionalLight[];
  expect(lights.map(({ shadow }) => [0, SHADOW_LAYER].map((layer) => shadow.camera.layers.isEnabled(layer)))).toEqual(Array(3).fill([true, true]));
  // three.js leaves out what the camera of the picture does not see, unless the one of the light has layers of its own.
  expect(readFileSync('node_modules/three/src/renderers/webgl/WebGLShadowMap.js', 'utf8')).toContain('? shadow.camera.layers : camera.layers');
  act(() => root.unmount());
});

it('the map of the platform lies along the tracks: the shadow of a train has straight edges', async () => {
  const { root, scene, frame } = await mount();
  const light = scene.getObjectByProperty('isDirectionalLight', true) as THREE.DirectionalLight;
  /** How much of a metre along the tracks goes across the map. */
  const across = () => (frame(), light.shadow.updateMatrices(light), Math.abs(light.shadow.camera.matrixWorld.elements[0]!));
  expect(across()).toBeCloseTo(0);
  setFloor('concourse');
  expect(across(), 'the hall is longer than the map').toBeCloseTo(0.6);
  setFloor('street');
  setOutdoors(true);
  expect(across(), 'the sun has its own way to lay them').toBeCloseTo(0.6);
  setOutdoors(false);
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
  expect(strength()).toBeCloseTo(HAZE, 6);
  const dome = scene.getObjectByProperty('renderOrder', -1) as THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial>;
  expect(dome.name, 'by it the tall panes find it').toMatch(STANDS);
  const noon = fog.color.getHex();
  expect(noon).toBe(dome.material.uniforms['skyHorizon']!.value.getHex());
  store.receive(makeSnapshot(101, { sim_time: '18:05:00' }));
  expect(strength(), 'thicker in the rush hour').toBeCloseTo(HAZE * hazeAt(1085, false), 6);
  expect(fog.density).toBeGreaterThan(1.3 * HAZE);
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

it('on the way down to a passage the light from all sides turns into that of the station, without a jump', async () => {
  const { root, store, scene, camera, frame } = await mount();
  setOutdoors(true);
  store.receive(makeSnapshot(100, { sim_time: '12:00:00' }));
  const hemi = scene.getObjectByProperty('isHemisphereLight', true) as THREE.HemisphereLight;
  const at = (y: number) => (camera.position.setY(y), frame(), [scene.environmentIntensity, hemi.intensity] as const);
  const street = at(19.6);
  const { env, hemiIntensity } = skyAt(720);
  expect(street).toEqual([expect.closeTo(env * ENV_INTENSITY), expect.closeTo(hemiIntensity)]);
  let last = street;
  for (let y = 19.5; y > 9.5; y -= 0.1) {
    const next = at(y);
    expect(Math.abs(next[0] - last[0]), `${y}`).toBeLessThan(0.02);
    expect(Math.abs(next[1] - last[1]), `${y}`).toBeLessThan(0.03);
    last = next;
  }
  setOutdoors(false);
  expect(at(9.6), 'the hall begins as the passage ends').toEqual(last.map((v) => expect.closeTo(v)));
  act(() => root.unmount());
});

it('without a clock there is no sky, and the streets end in the plain background: at the start, and on the way back from a recording', async () => {
  const { root, store, frame } = await mount();
  const plain = new THREE.Color(INTERIOR_BG).getHexString();
  const { skyZenith, skyHorizon, skySunColor } = skyUniforms;
  const ends = (): string[] => (frame(), [skyZenith, skyHorizon, skySunColor].map(({ value }) => value.getHexString()));
  setOutdoors(true);
  expect(ends()).toEqual([plain, plain, '000000']);
  store.receive(makeSnapshot(100, { sim_time: '12:00:00' }));
  for (const colour of ends()) expect([plain, '000000']).not.toContain(colour);
  store.restart(null);
  expect(ends()).toEqual([plain, plain, '000000']);
  setOutdoors(false);
  act(() => root.unmount());
});

it('the light and the sky follow the day of the message, the hour, the day off and the cutaway; with less motion the clouds stand still', async () => {
  const { root, store, scene, frame } = await mount();
  const light = scene.getObjectByProperty('isDirectionalLight', true) as THREE.DirectionalLight;
  const { skySun, skyDay, skySunColor, skyHorizon, skyTime } = skyUniforms;
  let seq = 100;
  const at = (emitted_at: string, sim_time: string, day_type: 'weekday' | 'weekend_holiday' = 'weekday') => {
    store.receive(makeSnapshot(seq++, { emitted_at, sim_time, clock: { ...makeSnapshot().clock, day_type } }));
    frame();
    return [Math.sign(light.position.x - light.target.position.x), Math.sign(skySun.value.x)];
  };
  setOutdoors(true);
  expect(at('2026-06-21T05:00:00Z', '12:00:00'), 'from the north in June').toEqual([1, 1]);
  expect(at('2026-12-21T05:00:00Z', '12:00:00'), 'from the south in December').toEqual([-1, -1]);
  expect(skyDay.value).toBe(1);
  at('2026-12-27T05:00:00Z', '12:00:00', 'weekend_holiday');
  expect((scene.fog as THREE.FogExp2).density, 'on a day off').toBeCloseTo(0.85 * HAZE, 6);
  at('2026-12-21T13:00:00Z', '20:00:00');
  expect([skyDay.value, skySunColor.value.getHexString()], 'hardly a cloud and no glow at night').toEqual([0, '000000']);
  setOutdoors(false);
  setShellView('all');
  at('2026-12-21T05:00:00Z', '12:01:00');
  expect(skyHorizon.value.getHexString(), 'the backdrop').toBe(skyAt(721).backdrop.horizon.getHexString());
  setShellView('solid');
  act(() => root.unmount());
  document.documentElement.dataset['motion'] = 'less';
  const again = await mount();
  skyTime.value = 7;
  again.frame();
  expect(skyTime.value).toBe(7);
  delete document.documentElement.dataset['motion'];
  act(() => again.root.unmount());
});

it('on the street the small maps go with the camera, and all three follow the hour and what stands there; in the station there is the first one alone', async () => {
  const box = (y: number): THREE.Mesh => {
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshBasicMaterial());
    mesh.castShadow = true;
    mesh.position.y = y;
    return mesh;
  };
  const [house, train] = [box(20), box(1)];
  const { gl, root, store, scene, camera, frame } = await mount(house, train);
  const lights = scene.getObjectsByProperty('isDirectionalLight', true) as THREE.DirectionalLight[];
  /** Which maps the next picture draws, and what three.js does with them then. */
  const asks = (): boolean[] => {
    frame();
    scene.updateMatrixWorld();
    scene.onBeforeRender(gl as never, scene, null as never, null as never, null as never, null as never);
    return lights.map((light) => {
      const { shadow } = light;
      const asked = shadow.needsUpdate;
      if (asked) shadow.updateMatrices(light);
      shadow.needsUpdate = false;
      shadow.map ??= {} as never;
      return asked;
    });
  };
  camera.position.set(-192, 19.7, -21.6);
  camera.lookAt(-173, 18.1, -23.1);
  setOutdoors(true);
  store.receive(makeSnapshot(100, { sim_time: '12:00:00' }));
  asks();
  asks();
  expect(asks(), 'nothing changes').toEqual([false, false, false]);
  expect(lights.map(({ shadow }) => [shadow.camera.right, shadow.mapSize.x])).toEqual(SUN_MAPS.map(({ half, size: [desktop] }) => [half, desktop]));
  camera.position.x += 10;
  expect(asks(), 'one walks').toEqual([false, true, true]);
  train.position.x += 1;
  expect(asks(), 'a train moves under the hall').toEqual([false, false, false]);
  house.position.x += 1;
  expect(asks(), 'something moves on the street').toEqual([true, true, true]);
  store.receive(makeSnapshot(101, { sim_time: '12:01:00' }));
  expect(asks(), 'the sun moves on').toEqual([true, true, true]);
  expect(lights.map(isAside)).toEqual([false, false, false]);
  expect(thrownBy.from.value.toArray()).toEqual(lightFrom(721, dayOfYear(makeSnapshot())).map((v) => expect.closeTo(v, 5)));
  expect(thrownBy.shade.value.g).toBeGreaterThan(0.3);
  expect(thrownBy.shade.value.g).toBeLessThan(0.7);
  expect(thrownBy.sun.value.g, 'at noon the sun is brighter than all the rest').toBeGreaterThan(thrownBy.around.value.g);
  setOutdoors(false);
  expect(asks(), 'the station has one').toEqual([true, false, false]);
  expect(lights.map(isAside)).toEqual([false, true, true]);
  expect([thrownBy.from.value.toArray(), thrownBy.shade.value.toArray()]).toEqual([[0, 1, 0], [1, 1, 1]]);
  setOutdoors(true);
  expect(asks(), 'back on the street, at the same place and minute').toEqual([true, true, true]);
  expect(lights.map(isAside)).toEqual([false, false, false]);
  setOutdoors(false);
  act(() => root.unmount());
});
