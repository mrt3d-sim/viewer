import { PerspectiveCamera, type InstancedBufferAttribute, type Mesh } from 'three';
import { expect, it } from 'vitest';
import { presetPose, type PresetId } from '../camera/presets';
import { LABELS } from './labelPlaces';
import { createLabels } from './Labels';

it('looks for the places of the names ten times a second, and at once after a cut', () => {
  const labels = createLabels(LABELS, 'id', 1440);
  const camera = new PerspectiveCamera(50, 1.6, 0.1, 2000);
  const place = (labels.mesh as Mesh).geometry.getAttribute('place') as InstancedBufferAttribute;
  const frame = (view: PresetId, north: number, k = 1, gone = false): number[] => {
    const { eye, target } = presetPose(view, false);
    camera.position.set(eye[0] + north, eye[1], eye[2]);
    camera.lookAt(...target);
    camera.updateMatrixWorld();
    labels.update(camera, 1440, 900, 0.016, k, gone);
    return [...place.array];
  };
  const shown = (all: number[]): string => all.filter((_, i) => i % 4 === 3).join('');
  const first = frame('roundabout', 0);
  expect(shown(first)).toContain('1');
  expect(frame('roundabout', 8), 'too soon to look again').toEqual(first);
  for (let i = 0; i < 6; i++) frame('roundabout', 8);
  expect(frame('roundabout', 8)).not.toEqual(first);
  const cut = frame('street-a', 0, 0.25);
  expect(Math.max(...cut.filter((_, i) => i % 4 === 3)), 'no name of the old picture stays').toBe(0.25);
  const going = frame('street-a', 1, 0.5, true);
  expect(going, 'with the page they go where they are').toEqual(cut.map((v, i) => (i % 4 === 3 ? v / 2 : v)));
  labels.dispose();
});
