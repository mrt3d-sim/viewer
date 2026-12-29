import { BoxGeometry, Group, InstancedMesh, Matrix4, Mesh, MeshBasicMaterial } from 'three';
import { describe, expect, it } from 'vitest';
import { shadowWatch } from './shadowWatch';

const PLATFORM = [-2, 7.9] as const;
const CONCOURSE = [5, 18] as const;

function scene() {
  const root = new Group();
  const material = new MeshBasicMaterial();
  /** A car: long, so that a sphere round it would reach the next floor. */
  const train = new Mesh(new BoxGeometry(20, 3.7, 3), material);
  train.position.y = 0.7;
  const people = new InstancedMesh(new BoxGeometry(0.5, 1.7, 0.5), material, 4);
  const lamp = new Mesh(new BoxGeometry(1, 1, 1), material);
  train.castShadow = people.castShadow = true;
  root.add(new Group().add(train), people, lamp);
  const changed = shadowWatch();
  return { root, train, people, lamp, changed: (heights: readonly [number, number] = [-Infinity, Infinity]) => (root.updateMatrixWorld(), changed(root, heights)) };
}

describe('shadowWatch', () => {
  it('wants the shadows once, and then only when something that throws one has changed', () => {
    const { root, train, people, lamp, changed } = scene();
    expect([changed(), changed(), changed()]).toEqual([true, false, false]);
    const each: Record<string, () => void> = {
      moved: () => (train.position.x += 0.01),
      'moved with what holds it': () => (train.parent!.position.x += 1),
      hidden: () => (train.visible = false),
      'shown again': () => (train.visible = true),
      'hidden with what holds it': () => (train.parent!.visible = false),
      'one of many moved': () => {
        people.setMatrixAt(1, new Matrix4().makeTranslation(3, 0, 0));
        people.instanceMatrix.needsUpdate = true;
      },
      'fewer of them': () => (people.count = 2),
      'another shape': () => (people.geometry = new BoxGeometry(0.4, 1.7, 0.4)),
      'throws one now': () => (lamp.castShadow = true),
      gone: () => root.remove(lamp),
    };
    for (const [what, change] of Object.entries(each)) {
      change();
      expect([changed(), changed()], what).toEqual([true, false]);
    }
  });

  it('what throws none may move', () => {
    const { lamp, changed } = scene();
    changed();
    lamp.position.x += 1;
    expect(changed()).toBe(false);
  });

  it('a train under the hall changes the shadows of the platform, not those of the hall', () => {
    const { train, changed } = scene();
    changed(CONCOURSE);
    train.position.x += 1;
    expect(changed(CONCOURSE)).toBe(false);
    changed(PLATFORM);
    train.position.x += 1;
    expect(changed(PLATFORM)).toBe(true);
  });
});
