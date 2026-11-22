import { Raycaster, Vector3, type Group, type Mesh } from 'three';
import { afterEach, describe, expect, it } from 'vitest';
import { setCutawayActive } from '../scene/cutaway';
import { TRACK_Z, type Track, type Vec3 } from '../scene/layout';
import { choosePick } from '../scene/picking';
import { createPlaceholderAssets } from '../scene/Placeholders';
import { mountScene } from '../scene/testRoot';
import { Consist } from './Consist';

const cleanups: (() => void)[] = [];
afterEach(() => {
  while (cleanups.length) cleanups.pop()?.();
  setCutawayActive(false);
});

/** A consist centred at `centre`, hit by rays through Consist's own raycast. */
async function consistAt(track: Track, centre: number, doubleSided = false) {
  const { props } = createPlaceholderAssets();
  const [head, middle] = [props['ratangga-head'], props['ratangga-middle']];
  if (doubleSided) {
    for (const car of [head, middle]) {
      car.traverse((o) => {
        const { material } = o as Mesh;
        if (material && !Array.isArray(material)) material.side = 2;
      });
    }
  }
  let group: Group | null = null;
  const register = (_: string, g: Group | null): void => {
    group ??= g;
  };
  const root = await mountScene(
    <Consist id="TS-11" track={track} head={head} middle={middle} register={register} />,
    [0, 10, 60],
    [0, 0, 0],
  );
  cleanups.push(root.unmount);
  group!.position.x = centre;
  group!.visible = true;
  root.state.scene.updateMatrixWorld(true);
  return (from: Vec3, through: Vec3) => {
    const eye = new Vector3(...from);
    const ray = new Raycaster(eye, new Vector3(...through).sub(eye).normalize());
    return choosePick(ray.intersectObject(root.state.scene, true));
  };
}

const TRAIN = { kind: 'train', id: 'TS-11' };

describe.each([true, false])('Consist picking, cutaway %s', (cutaway) => {
  describe.each([1, 2] as const)('track %s', (track) => {
    const z = TRACK_Z[track];

    it.each([1, -1])('only the part drawn inside the end wall at %s x 150 is picked', async (end) => {
      setCutawayActive(cutaway);
      const pick = await consistAt(track, end * 150);
      // From both sides and from above, at places along the 120 m box.
      const views: ((x: number) => [Vec3, Vec3])[] = [
        (x) => [[x, 1, z + 40], [x, 1, z]],
        (x) => [[x, 1, z - 40], [x, 1, z]],
        (x) => [[x, 40, z], [x, 1, z]],
      ];
      for (const view of views) {
        for (const x of [92, 130, 149.5]) expect(pick(...view(end * x)), `drawn at ${end * x}`).toEqual(TRAIN);
        for (const x of [150.5, 160, 205]) expect(pick(...view(end * x)), `clipped at ${end * x}`).toBeNull();
      }
    });

    it('a consist wholly inside is picked along all of it', async () => {
      setCutawayActive(cutaway);
      const pick = await consistAt(track, 0);
      for (const x of [-59.5, 0, 59.5]) expect(pick([x, 40, z], [x, 1, z]), `${x}`).toEqual(TRAIN);
    });

    it('the cut end is picked only where the cars show their inside', async () => {
      setCutawayActive(cutaway);
      // Into the cut from beyond the wall, leaving through the far side inside the station.
      const ray: [Vec3, Vec3] = [[170, 1.5, z + 2], [148, 1.5, z - 0.2]];
      expect((await consistAt(track, 150, true))(...ray), 'double-sided cars').toEqual(TRAIN);
      while (cleanups.length) cleanups.pop()?.();
      expect((await consistAt(track, 150))(...ray), 'single-sided cars').toBeNull();
    });
  });
});
