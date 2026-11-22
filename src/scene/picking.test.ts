import { afterEach, describe, expect, it } from 'vitest';
import { BoxGeometry, Group, Mesh, MeshBasicMaterial, type Object3D } from 'three';
import type { SelectionTarget } from '../selection/selection';
import {
  choosePick,
  outlineRegistryVersion,
  pickRegistry,
  pickRegistryVersion,
  registerOutline,
  registerPick,
} from './picking';

const cleanups: (() => void)[] = [];
afterEach(() => {
  while (cleanups.length) cleanups.pop()?.();
});

/** A Pickable-like group with an invisible hit box child, as in the scene. */
function pickable(target: SelectionTarget): Mesh {
  const g = new Group();
  const hit = new Mesh(new BoxGeometry(), new MeshBasicMaterial({ visible: false }));
  g.add(hit);
  cleanups.push(registerPick(target, g));
  return hit;
}

const slab = (): Mesh => new Mesh(new BoxGeometry(), new MeshBasicMaterial());
const hit = (object: Object3D, distance: number) => ({ object, distance });

const train: SelectionTarget = { kind: 'train', id: 'TS-07' };
const psd: SelectionTarget = { kind: 'facility', id: 'PSD-1' };
const esc: SelectionTarget = { kind: 'facility', id: 'ESC-P1' };
const platform: SelectionTarget = { kind: 'platform', track: 1 };

describe('choosePick', () => {
  it('prefers a train just behind the PSD box', () => {
    const p = pickable(psd);
    const t = pickable(train);
    expect(choosePick([hit(p, 10), hit(t, 11.6)])).toEqual(train);
  });

  it('keeps a near facility when the train is far behind it', () => {
    const e = pickable(esc);
    const t = pickable(train);
    expect(choosePick([hit(e, 8), hit(t, 25)])).toEqual(esc);
  });

  it('is blocked by a slab in front of the facility', () => {
    const e = pickable(esc);
    expect(choosePick([hit(slab(), 5), hit(e, 12)])).toBeNull();
  });

  it('ignores invisible or depth-less non-pickable meshes', () => {
    const e = pickable(esc);
    const ghost = new Mesh(new BoxGeometry(), new MeshBasicMaterial({ depthWrite: false }));
    const hidden = new Mesh(new BoxGeometry(), new MeshBasicMaterial({ visible: false }));
    expect(choosePick([hit(ghost, 2), hit(hidden, 3), hit(e, 12)])).toEqual(esc);
  });

  it('ignores a slab under a hidden parent', () => {
    const e = pickable(esc);
    const roof = new Group();
    const ceiling = slab();
    roof.add(ceiling);
    roof.visible = false;
    expect(choosePick([hit(ceiling, 2), hit(e, 12)])).toEqual(esc);
    roof.visible = true;
    expect(choosePick([hit(ceiling, 2), hit(e, 12)])).toBeNull();
  });

  it('a slab behind the pick does not block', () => {
    const e = pickable(esc);
    expect(choosePick([hit(e, 4), hit(slab(), 9)])).toEqual(esc);
  });

  it('keeps the platform floor when only the train behind it is under the slab', () => {
    const pl = pickable(platform);
    const t = pickable(train);
    expect(choosePick([hit(pl, 8.9), hit(slab(), 9.1), hit(t, 10.3)])).toEqual(platform);
  });

  it('does not let a blocked pick win over the visible one by rank', () => {
    const pl = pickable(platform);
    const e = pickable(esc);
    const t = pickable(train);
    expect(choosePick([hit(pl, 8), hit(e, 8.5), hit(slab(), 9), hit(t, 10)])).toEqual(esc);
  });

  it('platform only', () => {
    const pl = pickable(platform);
    expect(choosePick([hit(pl, 20)])).toEqual(platform);
  });

  it('a facility beats the platform under it within the window; nearest wins otherwise', () => {
    const pl = pickable(platform);
    const e = pickable(esc);
    expect(choosePick([hit(pl, 20), hit(e, 21)])).toEqual(esc);
    expect(choosePick([hit(pl, 20), hit(e, 30)])).toEqual(platform);
  });

  it('resolves through descendants and returns null without pickables', () => {
    const t = pickable(train);
    const child = new Mesh(new BoxGeometry(), new MeshBasicMaterial({ visible: false }));
    t.add(child);
    expect(choosePick([hit(child, 3)])).toEqual(train);
    expect(choosePick([])).toBeNull();
  });
});

describe('registries', () => {
  it('bump their versions on set and delete', () => {
    const v0 = pickRegistryVersion();
    pickable(train);
    expect(pickRegistry.has('train:TS-07')).toBe(true);
    expect(pickRegistryVersion()).toBe(v0 + 1);
    cleanups.pop()?.();
    expect(pickRegistry.has('train:TS-07')).toBe(false);
    expect(pickRegistryVersion()).toBe(v0 + 2);

    const o0 = outlineRegistryVersion();
    const off = registerOutline('facility:ESC-P1', [new Group()]);
    expect(outlineRegistryVersion()).toBe(o0 + 1);
    off();
    expect(outlineRegistryVersion()).toBe(o0 + 2);
  });
});
