import { act, renderHook } from '@testing-library/react';
import { Group, Matrix4, Texture, Vector3, type Mesh, type MeshStandardMaterial, type Object3D } from 'three';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { FacilityState } from '../contracts/types';
import { StoreProvider } from '../state/StoreProvider';
import { createStationStore } from '../state/store';
import { makeSnapshot } from '../state/testMessages';
import { glowOn } from '../alerts/OutageMarkers';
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
function mount(status: FacilityState['status'], id: 'ESC-P2' | 'ESC-C3' = 'ESC-P2'): (() => number) & { rail(): number } {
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
  return Object.assign(() => escalatorSteps.get(id)?.phase ?? NaN, { rail: () => escalatorSteps.get(id)?.rail ?? NaN });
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
  it('gives every ESC-P clone its own instanced steps and hides the template', () => {
    const { props, anchors } = createPlaceholderAssets();
    const steps = props.escalator.getObjectByName('escalator-steps');
    if (!steps) throw new Error('no steps node');
    const { objects, runs } = placeSteps(props.escalator, 'escalator', ESCALATOR_PROP_IDS, anchors);
    expect(objects).toHaveLength(4);
    expect(runs.map((r) => r.mesh.count)).toEqual([0, 1, 2, 3].map(() => stepPath(steps).count));
    objects.forEach(({ object }, i) => {
      expect(object.getObjectByName('escalator-step')?.visible).toBe(false);
      // A child of the clone: the outline and the outage glow traverse it with the prop.
      expect(runs[i]?.mesh.parent).toBe(object);
    });
  });

  it('puts step k one pitch further along the path, the first on the template step', () => {
    const { props, anchors } = createPlaceholderAssets();
    const { objects, runs } = placeSteps(props.escalator, 'escalator', ESCALATOR_PROP_IDS, anchors);
    const run = runs[0];
    if (!run) throw new Error('no run');
    run.mesh.updateMatrixWorld(true);
    const at = (i: number) =>
      new Vector3().setFromMatrixPosition(run.mesh.getMatrixAt(i, new Matrix4()).premultiply(run.mesh.matrixWorld));
    const template = objects[0]?.object.getObjectByName('escalator-step');
    expect(at(0).distanceTo(template?.getWorldPosition(new Vector3()) ?? new Vector3())).toBeLessThan(1e-6);
    expect(at(1).distanceTo(at(0))).toBeCloseTo(0.4);
    expect(at(1).y - at(0).y).toBeGreaterThan(0);
  });
});

describe('placeSteps handrails', () => {
  it('gives each escalator its own handrail map, offset by the run', () => {
    const { props, anchors } = createPlaceholderAssets();
    const rail = props.escalator.getObjectByName('escalator-handrail-l') as Mesh;
    const shared = rail.material as MeshStandardMaterial;
    shared.map = new Texture();
    const { runs, objects } = placeSteps(props.escalator, 'escalator', ESCALATOR_PROP_IDS, anchors);
    expect(runs.map((r) => r.uPerMetre)).toEqual([4, 4, 4, 4]);
    const maps = runs.flatMap((r) => r.rails);
    // Two rails per escalator, each a clone of the shared map.
    expect(maps).toHaveLength(8);
    expect(new Set(maps).size).toBe(8);
    expect(maps.every((m) => m !== shared.map)).toBe(true);
    const own = objects[0]?.object.getObjectByName('escalator-handrail-l') as Mesh;
    expect((own.material as MeshStandardMaterial).map).toBe(runs[0]?.rails[0]);
  });
});

describe('placeSteps under the outage glow', () => {
  it("tints the escalator's own steps and handrails, not its neighbours'", () => {
    const { props, anchors } = createPlaceholderAssets();
    const rail = props.escalator.getObjectByName('escalator-handrail-l') as Mesh;
    (rail.material as MeshStandardMaterial).map = new Texture();
    const { objects, runs } = placeSteps(props.escalator, 'escalator', ESCALATOR_PROP_IDS, anchors);
    const [first, second] = runs;
    const root = objects[0]?.object;
    if (!first || !second || !root) throw new Error('no runs');
    const before = second.mesh.material;
    const glow = glowOn([root]);
    const tinted = (o: Object3D | undefined) => ((o as Mesh).material as MeshStandardMaterial).emissive.getHex() !== 0;
    expect(tinted(first.mesh)).toBe(true);
    expect(tinted(root.getObjectByName('escalator-handrail-l'))).toBe(true);
    // The tinted handrail keeps this escalator's scrolling map.
    expect(((root.getObjectByName('escalator-handrail-l') as Mesh).material as MeshStandardMaterial).map).toBe(first.rails[0]);
    expect(second.mesh.material).toBe(before);
    glow.restore();
    expect(tinted(first.mesh)).toBe(false);
  });
});

describe('placeSteps on a turned escalator', () => {
  it.each(['ESC-C1', 'ESC-C2'] as const)('%s: step k+1 lies one pitch along the path turned by the anchor', (id) => {
    const { props, anchors } = createPlaceholderAssets();
    const prop = props['escalator-concourse'];
    const { runs } = placeSteps(prop, 'escalator-concourse', ESCALATOR_CONCOURSE_IDS, anchors);
    const run = runs.find((r) => r.id === id);
    const steps = prop.getObjectByName('escalator-concourse-steps');
    const anchor = anchors.get(id);
    if (!steps || !anchor || !run) throw new Error('missing steps, anchor or run');
    run.mesh.updateMatrixWorld(true);
    const path = stepPath(steps);
    const at = (i: number) =>
      new Vector3().setFromMatrixPosition(run.mesh.getMatrixAt(i, new Matrix4()).premultiply(run.mesh.matrixWorld));
    const expected = path.dir.clone().transformDirection(anchor).multiplyScalar(path.pitch);
    expect(at(1).sub(at(0)).distanceTo(expected)).toBeLessThan(1e-5);
  });
});

describe('Escalators steps', () => {
  it('advance while in service with normal motion, the handrail U with them', () => {
    const phase = mount('in_service');
    loop.frame({}, 0.1);
    expect(phase()).toBeCloseTo(0.05);
    // 0.5 m/s × 4 U per metre × 0.1 s, toward −U so the pattern rides +X.
    expect(phase.rail()).toBeCloseTo(-0.2);
  });

  it('stand still while in service under reduced motion', () => {
    reduced = true;
    const phase = mount('in_service');
    loop.frame({}, 1);
    expect(phase()).toBe(0);
    expect(phase.rail()).toBe(0);
  });

  it('stand still while out of service', () => {
    const phase = mount('out_of_service');
    loop.frame({}, 1);
    expect(phase()).toBe(0);
    expect(phase.rail()).toBe(0);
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
