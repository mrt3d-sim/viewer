import { BufferGeometry, Mesh, MeshStandardMaterial } from 'three';
import { expect, it } from 'vitest';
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
