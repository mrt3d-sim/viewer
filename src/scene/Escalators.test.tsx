import { act, renderHook } from '@testing-library/react';
import { Group, Matrix4, Vector3, type Object3D } from 'three';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { FacilityState } from '../contracts/types';
import { StoreProvider } from '../state/StoreProvider';
import { createStationStore } from '../state/store';
import { makeSnapshot } from '../state/testMessages';
import { Escalators, escalatorSteps, placeSteps, stepPath } from './Escalators';
import { ESCALATOR_CONCOURSE_IDS, ESCALATOR_PROP_IDS } from './layout';
import { createPlaceholderAssets } from './Placeholders';

const loop = vi.hoisted((): { frame: (state: unknown, delta: number) => void } => ({ frame: () => {} }));

vi.mock('@react-three/fiber', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  useFrame: (cb: typeof loop.frame) => {
    loop.frame = cb;
  },
}));

let reduced = false;
let listeners: (() => void)[] = [];

beforeEach(() => {
  reduced = false;
  listeners = [];
  vi.stubGlobal('matchMedia', () => ({
    get matches() {
      return reduced;
    },
    addEventListener: (_: string, fn: () => void) => listeners.push(fn),
    removeEventListener: (_: string, fn: () => void) => {
      listeners = listeners.filter((l) => l !== fn);
    },
  }));
});

afterEach(() => {
  vi.unstubAllGlobals();
});

function setReduced(value: boolean): void {
  act(() => {
    reduced = value;
    for (const fn of listeners) fn();
  });
}

/** Runs the component's hooks without a WebGL root; returns a reader of the escalator's step phase. */
function mount(status: FacilityState['status'], id: 'ESC-P2' | 'ESC-C3' = 'ESC-P2'): () => number {
  const store = createStationStore();
  store.receive(makeSnapshot(1, { facilities: [{ id, status }] }));
  const { props, anchors } = createPlaceholderAssets();
  // Like GLTFLoader's gltf.scene: an unnamed group above the node named after the prop.
  const asLoaded = (o: Object3D) => new Group().add(o);
  const platform = asLoaded(props.escalator);
  const concourse = asLoaded(props['escalator-concourse']);
  renderHook(() => Escalators({ platform, concourse, anchors }), {
    wrapper: ({ children }) => <StoreProvider store={store}>{children}</StoreProvider>,
  });
  return () => escalatorSteps.get(id)?.phase ?? NaN;
}

describe('stepPath', () => {
  it('reads the -steps extras in the prop frame', () => {
    const node = new Group();
    node.userData = { pathStart: [0, 0, 0], pathEnd: [10, 5.77, 0], stepPitch: 0.4, stepCount: 28 };
    const p = stepPath(node);
    expect(p.start.toArray()).toEqual([0, 0, 0]);
    expect(p.length).toBeCloseTo(Math.hypot(10, 5.77));
    expect(p.dir.x).toBeCloseTo(10 / p.length);
    expect(p.dir.y).toBeCloseTo(5.77 / p.length);
    expect(p.pitch).toBe(0.4);
    expect(p.count).toBe(28);
  });
});

describe('placeSteps', () => {
  it('instances every ESC-P step in one mesh and hides the template', () => {
    const { props, anchors } = createPlaceholderAssets();
    const steps = props.escalator.getObjectByName('escalator-steps');
    if (!steps) throw new Error('no steps node');
    const { mesh, objects, runs } = placeSteps(props.escalator, 'escalator', ESCALATOR_PROP_IDS, anchors);
    expect(objects).toHaveLength(4);
    expect(mesh?.count).toBe(4 * stepPath(steps).count);
    expect(runs.map((r) => r.first)).toEqual([0, 1, 2, 3].map((i) => i * stepPath(steps).count));
    for (const { object } of objects) expect(object.getObjectByName('escalator-step')?.visible).toBe(false);
  });

  it('puts step k one pitch further along the path, the first on the template step', () => {
    const { props, anchors } = createPlaceholderAssets();
    const { mesh, objects } = placeSteps(props.escalator, 'escalator', ESCALATOR_PROP_IDS, anchors);
    const at = (i: number) => new Vector3().setFromMatrixPosition(mesh?.getMatrixAt(i, new Matrix4()) ?? new Matrix4());
    const template = objects[0]?.object.getObjectByName('escalator-step');
    expect(at(0).distanceTo(template?.getWorldPosition(new Vector3()) ?? new Vector3())).toBeLessThan(1e-6);
    expect(at(1).distanceTo(at(0))).toBeCloseTo(0.4);
    expect(at(1).y - at(0).y).toBeGreaterThan(0);
  });
});

describe('placeSteps on a turned escalator', () => {
  it.each(['ESC-C1', 'ESC-C2'] as const)('%s: step k+1 lies one pitch along the path turned by the anchor', (id) => {
    const { props, anchors } = createPlaceholderAssets();
    const prop = props['escalator-concourse'];
    const { mesh, objects } = placeSteps(prop, 'escalator-concourse', ESCALATOR_CONCOURSE_IDS, anchors);
    const run = objects.findIndex((o) => o.id === id);
    const steps = prop.getObjectByName('escalator-concourse-steps');
    const anchor = anchors.get(id);
    if (!steps || !anchor || !mesh) throw new Error('missing steps, anchor or mesh');
    const path = stepPath(steps);
    const at = (i: number) => new Vector3().setFromMatrixPosition(mesh.getMatrixAt(run * path.count + i, new Matrix4()));
    const expected = path.dir.clone().transformDirection(anchor).multiplyScalar(path.pitch);
    expect(at(1).sub(at(0)).distanceTo(expected)).toBeLessThan(1e-5);
  });
});

describe('Escalators steps', () => {
  it('advance while in service with normal motion', () => {
    const phase = mount('in_service');
    loop.frame({}, 1);
    expect(phase()).toBeCloseTo(0.1);
  });

  it('stand still while in service under reduced motion', () => {
    reduced = true;
    const phase = mount('in_service');
    loop.frame({}, 1);
    expect(phase()).toBe(0);
  });

  it('stand still while out of service', () => {
    const phase = mount('out_of_service');
    loop.frame({}, 1);
    expect(phase()).toBe(0);
  });

  it('stand still on a concourse escalator out of service, like ESC-P', () => {
    const stopped = mount('out_of_service', 'ESC-C3');
    loop.frame({}, 1);
    expect(stopped()).toBe(0);
  });

  it('advance on a concourse escalator in service', () => {
    const phase = mount('in_service', 'ESC-C3');
    loop.frame({}, 1);
    expect(phase()).toBeCloseTo(0.1);
  });

  it('follow a change of the reduced-motion setting', () => {
    const phase = mount('in_service');
    setReduced(true);
    loop.frame({}, 1);
    expect(phase()).toBe(0);
    setReduced(false);
    loop.frame({}, 1);
    expect(phase()).toBeCloseTo(0.1);
  });
});
