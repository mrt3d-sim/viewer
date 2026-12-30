import { BufferGeometry, Mesh, MeshStandardMaterial, Texture } from 'three';
import { expect, it } from 'vitest';
import { mirrorPlatform, ROOMS } from '../scene/FloorMirror';
import { mirrorWhole } from '../scene/glass';
import { glowOn } from './OutageMarkers';

it('the red copy of a lift out of order still mirrors, so it takes no program of its own', () => {
  const glass = Object.assign(new MeshStandardMaterial({ name: 'mat.psd-glass', color: '#ffffff' }), { onBeforeCompile: mirrorWhole });
  const pane = new Mesh(new BufferGeometry(), glass);
  const glow = glowOn([pane]);
  expect(pane.material).not.toBe(glass);
  expect(pane.material.color.g).toBeLessThan(0.5);
  expect(pane.material.customProgramCacheKey()).toBe(glass.customProgramCacheKey());
  glow.restore();
  expect(pane.material).toBe(glass);
});

it('the red copy of a screen door mirrors the platform too, when the picture of that comes after it', () => {
  const steel = new MeshStandardMaterial();
  mirrorPlatform(steel);
  const door = new Mesh(new BufferGeometry(), steel);
  const glow = glowOn([door]);
  expect([door.material === steel, door.material.envMap]).toEqual([false, null]);
  const { picture } = ROOMS[1]!;
  picture.value = new Texture();
  expect(door.material.envMap).toBe(picture.value);
  picture.value = null;
  glow.restore();
});
