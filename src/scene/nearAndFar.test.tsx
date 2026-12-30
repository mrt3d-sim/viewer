import { act } from '@testing-library/react';
import { BoxGeometry, Group, Mesh, MeshBasicMaterial, PerspectiveCamera, type Vector2 } from 'three';
import { afterEach, describe, expect, it } from 'vitest';
import { fineness, isNear, MOST_M, NEAR_M, SHADOW_LAYER, standing, useNearAndFar, type NearKind, type Pair } from './nearAndFar';
import { shadowWatch } from './shadowWatch';
import { mountScene, type TestRoot } from './testRoot';

const KINDS = Object.entries(NEAR_M) as [NearKind, number][];

describe('isNear', () => {
  it.each(KINDS)('%s: the model for close by comes within %d m and goes a little farther off', (kind, metres) => {
    expect([metres - 0.01, metres + 0.01].map((m) => isNear(kind, m, false, 1))).toEqual([true, false]);
    // Who stands at the border and looks round sees no change to and fro.
    expect([metres * 1.1, metres * 1.2].map((m) => isNear(kind, m, true, 1))).toEqual([true, false]);
  });

  it('comes from farther off in a finer picture, and never from farther than 25 m', () => {
    expect([1, 2].map((fine) => isNear('car', 20, false, fine))).toEqual([false, true]);
    expect(MOST_M).toBe(25);
    for (const [kind] of KINDS) for (const now of [false, true]) expect(isNear(kind, 25.01, now, 10), kind).toBe(false);
  });
});

it('a picture is finer with more pixels and with a longer lens', () => {
  const of = (fov: number, high: number) => fineness({ camera: new PerspectiveCamera(fov, 1.6), gl: { getDrawingBufferSize: (size: Vector2) => size.set(1440, high) } } as unknown as Parameters<typeof fineness>[0]);
  expect(of(50, 900)).toBeCloseTo(1, 6);
  expect(of(50, 1800)).toBeCloseTo(2, 6);
  expect(of(25, 900)).toBeGreaterThan(2);
});

describe('a thing with two models', () => {
  let root: TestRoot;
  afterEach(() => root.unmount());

  const model = (name: string, castShadow: boolean) => Object.assign(new Mesh(new BoxGeometry(2, 2, 2), new MeshBasicMaterial()), { name, castShadow });
  const [far, near] = [new Group().add(model('far', true)), new Group().add(model('near', false))];
  const pairs = [standing(far, near)];
  function Thing({ of }: { of: readonly Pair[] }) {
    useNearAndFar('lift', of);
    return [far, near].map((o) => <primitive key={o.uuid} object={o} />);
  }
  const drawn = () => [far, near].filter((o) => o.visible && o.children[0]!.layers.isEnabled(0)).map((o) => o.children[0]!.name);
  /** The next picture, with the camera so far from the thing. */
  const from = (metres: number) => {
    root.state.camera.position.set(0, 0, 1 + metres);
    act(() => root.state.advance(0.01));
    return drawn();
  };
  /** The picture has 800 pixels from top to bottom. */
  const border = (NEAR_M.lift * 800) / 900;

  it('is drawn with one of them at any distance, and its shadow is not drawn again when that changes', async () => {
    root = await mountScene(<Thing of={pairs} />, [0, 0, 30], [0, 0, 0]);
    expect(from(30)).toEqual(['far']);
    const changed = shadowWatch();
    const shadows = () => (root.state.scene.updateMatrixWorld(), changed(root.state.scene, [-Infinity, Infinity]));
    shadows();
    for (const [metres, name] of [[border + 0.1, 'far'], [border - 0.1, 'near'], [border + 0.1, 'near'], [border * 1.2, 'far'], [border + 0.1, 'far']] as const) {
      expect(from(metres), `${metres}`).toEqual([name]);
      expect(far.children[0]!.layers.isEnabled(SHADOW_LAYER), 'only the lights see it').toBe(name === 'near');
      expect(shadows(), `${metres}`).toBe(false);
    }
  });

  it('waits for its programs: drawn before that it would hold up a frame', async () => {
    root = await mountScene(<Thing of={[]} />, [0, 0, 30], [0, 0, 0]);
    let compiled = false;
    Object.assign(root.state.gl.info, { programs: [{ isReady: () => compiled }] });
    root.render(<Thing of={pairs} />);
    expect(from(1)).toEqual(['far']);
    compiled = true;
    await act(() => new Promise((resolve) => setTimeout(resolve, 50)));
    expect(from(1)).toEqual(['near']);
    root.render(<Thing of={[]} />);
    expect(drawn(), 'without the hook as it was').toEqual(['far']);
  });
});
