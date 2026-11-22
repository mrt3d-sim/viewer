import { BoxGeometry, Mesh, MeshBasicMaterial } from 'three';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createSelectionStore, SelectionContext, type SelectionTarget } from '../selection/selection';
import type { Vec3 } from './layout';
import { Pickable } from './Pickable';
import { blockerRoots } from './picking';
import { mountScene } from './testRoot';

const cleanups: (() => void)[] = [];
afterEach(() => {
  while (cleanups.length) cleanups.pop()?.();
});

const EYE: Vec3 = [0, 0, 30];
const CENTRE: Vec3 = [0, 0, 0];
const TRAIN: SelectionTarget = { kind: 'train', id: 'TS-11' };
const PLATFORM: SelectionTarget = { kind: 'platform', track: 2 };

interface Placed {
  target: SelectionTarget;
  at: Vec3;
  size: Vec3;
}

async function mount(placed: Placed[]) {
  const selection = createSelectionStore();
  const handlers = {
    onSelect: () => {},
    onHover: selection.hover,
    onHoverEnd: selection.hoverEnd,
  };
  const root = await mountScene(
    <SelectionContext.Provider value={handlers}>
      {placed.map(({ target, at, size }, i) => (
        <Pickable key={i} target={target}>
          <mesh position={at}>
            <boxGeometry args={size} />
            <meshBasicMaterial visible={false} />
          </mesh>
        </Pickable>
      ))}
    </SelectionContext.Provider>,
    EYE,
    CENTRE,
  );
  cleanups.push(root.unmount);
  return { selection, pointAt: root.pointAt, hovered: () => selection.getState().hovered };
}

/** An opaque shell part in front of the target; hiding it opens the cutaway. */
function slab(x = 0, width = 20): Mesh {
  const mesh = new Mesh(new BoxGeometry(width, 20, 1), new MeshBasicMaterial());
  mesh.position.set(x, 0, 10);
  mesh.updateMatrixWorld();
  blockerRoots.add(mesh);
  cleanups.push(() => blockerRoots.delete(mesh));
  return mesh;
}

const ONE: Placed[] = [{ target: TRAIN, at: CENTRE, size: [8, 8, 2] }];

describe('Pickable hover', () => {
  it('is highlighted again by a move on the same target after a switch cleared it', async () => {
    const { selection, pointAt, hovered } = await mount(ONE);
    pointAt([0, 0, 0]);
    expect(hovered()).toEqual(TRAIN);
    selection.hoverEnd(TRAIN); // SelectionOutline does this on every switch
    pointAt([0.2, 0, 0]);
    expect(hovered()).toEqual(TRAIN);
  });

  it('follows what blocks, across both switch directions, without leaving the target', async () => {
    const shell = slab();
    const { selection, pointAt, hovered } = await mount(ONE);
    pointAt([0, 0, 0]);
    expect(hovered(), 'solid').toBeNull();

    shell.visible = false;
    pointAt([0.2, 0, 0]);
    expect(hovered(), 'solid to cutaway').toEqual(TRAIN);

    shell.visible = true;
    selection.hoverEnd(TRAIN);
    pointAt([0.4, 0, 0]);
    expect(hovered(), 'cutaway to solid').toBeNull();

    shell.visible = false;
    pointAt([0.6, 0, 0]);
    expect(hovered(), 'and back').toEqual(TRAIN);
  });

  it('clears when the pointer moves behind something solid on the same target', async () => {
    slab(3, 2);
    const { pointAt, hovered } = await mount(ONE);
    pointAt([0, 0, 1]);
    expect(hovered()).toEqual(TRAIN);
    pointAt([3.4, 0, 1]);
    expect(hovered()).toBeNull();
  });

  it('writes nothing while the target stays the same', async () => {
    const { selection, pointAt } = await mount(ONE);
    pointAt([0, 0, 0]);
    const write = vi.fn();
    cleanups.push(selection.subscribe(write));
    for (const x of [0.1, 0.2, 0.3]) pointAt([x, 0, 0]);
    expect(write).not.toHaveBeenCalled();
  });

  it('ends on leaving the nearest volume, also when a target behind it won by rank', async () => {
    const { pointAt, hovered } = await mount([
      { target: PLATFORM, at: [0, 0, 1], size: [8, 8, 0.2] },
      { target: TRAIN, at: [0, 0, 0], size: [2, 2, 0.2] },
    ]);
    pointAt([0, 0, 1]);
    expect(hovered(), 'rank').toEqual(TRAIN);
    pointAt([3, 0, 1]);
    expect(hovered(), 'only the platform').toEqual(PLATFORM);
    pointAt([0.2, 0, 1]);
    expect(hovered(), 'rank again').toEqual(TRAIN);
    pointAt([9, 0, 1]);
    expect(hovered(), 'left').toBeNull();
  });
});
