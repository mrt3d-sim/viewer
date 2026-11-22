import { BoxGeometry, Mesh, MeshBasicMaterial, Vector3 } from 'three';
import { afterEach, describe, expect, it } from 'vitest';
import { createSelectionStore, SelectionContext, type SelectionTarget } from '../selection/selection';
import { setCutawayActive } from './cutaway';
import { PLATFORM_HALVES, type Vec3 } from './layout';
import { Pickable } from './Pickable';
import { blockerRoots, pickRegistry } from './picking';
import { projectPickPoint } from './pickPoint';
import { PlatformVolumes } from './PlatformVolumes';
import { mountScene } from './testRoot';

const cleanups: (() => void)[] = [];
afterEach(() => {
  while (cleanups.length) cleanups.pop()?.();
  setCutawayActive(false);
});

const EYE: Vec3 = [0, 30, 30];
const FLOOR: Vec3 = [0, 0, 2];
/** On this ray the screen-door rail stands inside the raised volume and over the floor. */
const RAIL: Vec3 = [0, 1.5, 3.4];
/** From LOW_EYE this ray crosses the raised volume and misses both floor halves. */
const LOW_EYE: Vec3 = [0, 4, 30];
const PAST_FLOOR: Vec3 = [0, 0, -8];
const OUTSIDE: Vec3 = [0, 0, -14];
const PLATFORM_2: SelectionTarget = { kind: 'platform', track: 2 };
const GATE: SelectionTarget = { kind: 'facility', id: 'GATE-1' };

async function mount(eye: Vec3 = EYE, behind?: Vec3) {
  const selection = createSelectionStore();
  const handlers = { onSelect: () => {}, onHover: selection.hover, onHoverEnd: selection.hoverEnd };
  const root = await mountScene(
    <SelectionContext.Provider value={handlers}>
      <PlatformVolumes />
      {behind ? (
        <Pickable target={GATE}>
          <mesh position={behind}>
            <boxGeometry args={[1, 1, 1]} />
            <meshBasicMaterial visible={false} />
          </mesh>
        </Pickable>
      ) : null}
    </SelectionContext.Provider>,
    eye,
    FLOOR,
  );
  cleanups.push(root.unmount);
  return { root, hovered: () => selection.getState().hovered };
}

function rail(): void {
  const mesh = new Mesh(new BoxGeometry(4, 0.4, 0.4), new MeshBasicMaterial());
  mesh.position.set(...RAIL);
  mesh.updateMatrixWorld();
  blockerRoots.add(mesh);
  cleanups.push(() => blockerRoots.delete(mesh));
}

describe('platform 2 raised volume', () => {
  it('picks the platform over the screen-door rail in the cutaway', async () => {
    setCutawayActive(true);
    rail();
    const { root, hovered } = await mount();
    root.pointAt(FLOOR);
    expect(hovered()).toEqual(PLATFORM_2);
  });

  it('picks nothing there in solid', async () => {
    rail();
    const { root, hovered } = await mount();
    root.pointAt(FLOOR);
    expect(hovered()).toBeNull();
  });

  it('picks beside the floor only in the cutaway', async () => {
    const { root, hovered } = await mount(LOW_EYE);
    root.pointAt(PAST_FLOOR);
    expect(hovered(), 'solid').toBeNull();
    setCutawayActive(true);
    root.pointAt(PAST_FLOOR);
    expect(hovered(), 'cutaway').toEqual(PLATFORM_2);
  });

  it('gives way to a real target more than 3 m behind it', async () => {
    setCutawayActive(true);
    const { root, hovered } = await mount(LOW_EYE, [0, 0.105, -7]);
    root.pointAt(PAST_FLOOR);
    expect(hovered()).toEqual(GATE);
  });

  it('keeps the popup anchor on the centre of the floor half', async () => {
    setCutawayActive(true);
    const { root } = await mount();
    const { camera, scene, size } = root.state;
    scene.updateMatrixWorld(true);
    const want = new Vector3(...PLATFORM_HALVES[2].centre).project(camera);
    const got = projectPickPoint(pickRegistry.get('platform:2')!, camera, size)!;
    expect(got.x).toBeCloseTo(((want.x + 1) / 2) * size.width, 4);
    expect(got.y).toBeCloseTo(((1 - want.y) / 2) * size.height, 4);
  });

  it('ends hover when the pointer leaves right after it took over from the floor', async () => {
    const { root, hovered } = await mount();
    root.pointAt(FLOOR);
    expect(hovered(), 'solid floor').toEqual(PLATFORM_2);
    setCutawayActive(true);
    root.pointAt(FLOOR);
    expect(hovered(), 'raised volume').toEqual(PLATFORM_2);
    root.pointAt(OUTSIDE);
    expect(hovered(), 'left').toBeNull();
  });
});
