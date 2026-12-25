import { createRoot, extend } from '@react-three/fiber';
import { act } from '@testing-library/react';
import * as THREE from 'three';
import { expect, it, vi } from 'vitest';
import { createStationStore } from '../state/store';
import { StoreProvider } from '../state/StoreProvider';
import { Lighting } from './Lighting';

it('a thing that moves makes the light draw its shadows again', async () => {
  vi.spyOn(THREE.PMREMGenerator.prototype, 'fromScene').mockReturnValue({ texture: new THREE.Texture(), dispose() {} } as never);
  extend(THREE as never);
  const gl = { shadowMap: { autoUpdate: true }, xr: { addEventListener() {}, removeEventListener() {} }, render() {}, setSize() {}, setPixelRatio() {}, domElement: document.createElement('canvas') };
  const root = createRoot(gl.domElement);
  await root.configure({ gl: gl as never, frameloop: 'never', size: { width: 1, height: 1, top: 0, left: 0 } });
  const train = new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshBasicMaterial());
  train.castShadow = true;
  let scene!: THREE.Scene;
  await act(async () => {
    scene = root.render(<StoreProvider store={createStationStore()}><Lighting /><primitive object={train} /></StoreProvider>).getState().scene;
  });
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
