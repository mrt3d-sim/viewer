import { act, renderHook } from '@testing-library/react';
import type { ReactElement } from 'react';
import { Group, Matrix4, Raycaster, Texture, Vector3, type InstancedMesh, type Material, type Mesh, type MeshStandardMaterial, type Object3D } from 'three';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { FacilityState } from '../contracts/types';
import { StoreProvider } from '../state/StoreProvider';
import { createStationStore } from '../state/store';
import { makeSnapshot } from '../state/testMessages';
import { glowOn } from '../alerts/OutageMarkers';
import { Escalators, escalatorSteps, placeSteps, stepPath } from './Escalators';
import { ESCALATOR_CONCOURSE_IDS, ESCALATOR_PROP_IDS } from './layout';
import { OUTLINE_PROXY_LAYER } from './picking';
import { createPlaceholderAssets } from './Placeholders';
import { rootsFor } from './SelectionOutline';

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

/** A platform escalator with two pitches level, then three up a slope of 3 : 4. Its step has a scale, as in the packed model. */
function bentEscalator(): ReturnType<typeof createPlaceholderAssets> {
  const assets = createPlaceholderAssets();
  const steps = assets.props.escalator.getObjectByName('escalator-steps');
  const template = assets.props.escalator.getObjectByName('escalator-step');
  if (!steps || !template) throw new Error('no steps');
  steps.userData = { path: [0, 0, 0.8, 0, 1.76, 0.72], stepPitch: 0.4 };
  template.position.set(1.76, 0.72, 0);
  template.scale.setScalar(0.65);
  return assets;
}

/** Runs the component's hooks without a WebGL root; returns a reader of the escalator's step phase. */
function mount(
  status: FacilityState['status'],
  id: 'ESC-P2' | 'ESC-C3' = 'ESC-P2',
  { props, anchors } = createPlaceholderAssets(),
): (() => number) & { rail(): number; step(k: number): Matrix4; become(status: FacilityState['status']): void; unmount(): void } {
  const store = createStationStore();
  store.receive(makeSnapshot(1, { facilities: [{ id, status }] }));
  // Like GLTFLoader's gltf.scene: an unnamed group above the node named after the prop.
  const asLoaded = (o: Object3D) => new Group().add(o);
  const platform = asLoaded(props.escalator);
  const concourse = asLoaded(props['escalator-concourse']);
  const { result, unmount } = renderHook(() => Escalators({ platform, concourse, anchors }), {
    wrapper: ({ children }) => <StoreProvider store={store}>{children}</StoreProvider>,
  });
  const placed = (result.current.props as { children: ReactElement<{ children: ReactElement<{ object: Object3D }> }>[] }).children.find((c) => c.key === id)?.props.children;
  return Object.assign(() => escalatorSteps.get(id)?.phase ?? NaN, {
    rail: () => escalatorSteps.get(id)?.rail ?? NaN,
    step: (k: number) => (placed?.props.object.getObjectByName('escalator-steps-instanced') as InstancedMesh).getMatrixAt(k, new Matrix4()),
    become: (next: FacilityState['status']) => store.receive(makeSnapshot(store.getVersion() + 2, { facilities: [{ id, status: next }] })),
    unmount,
  });
}

describe('stepPath', () => {
  it('reads the -steps extras: a line through every x, y, and as many steps as pitches', () => {
    const node = new Group();
    node.userData = { path: [0, 0.01, 0.8, 0.01, 1.76, 0.73], stepPitch: 0.4 };
    const { path, pitch, count } = stepPath(node);
    expect(path.getPoints(1).map((p) => p.toArray())).toEqual([[0, 0.01], [0.8, 0.01], [1.76, 0.73]]);
    expect([pitch, count]).toEqual([0.4, 5]);
  });
});

describe('placeSteps', () => {
  it('gives every ESC-P clone its own instanced steps in place of the template', () => {
    const { props, anchors } = createPlaceholderAssets();
    const steps = props.escalator.getObjectByName('escalator-steps');
    if (!steps) throw new Error('no steps node');
    const { objects, runs } = placeSteps(props.escalator, 'escalator', ESCALATOR_PROP_IDS, anchors);
    expect(objects).toHaveLength(2);
    expect(runs.map((r) => r.mesh.count)).toEqual([0, 1].map(() => stepPath(steps).count));
    objects.forEach(({ object }, i) => {
      expect(object.getObjectByName('escalator-step')).toBeUndefined();
      // In the clone: the outage glow traverses it with the prop.
      expect(object.getObjectByName('escalator-steps')).toBe(runs[i]?.mesh.parent);
    });
  });
});

describe('placeSteps handrails', () => {
  it('gives each escalator its own handrail map, offset by the run', () => {
    const { props, anchors } = createPlaceholderAssets();
    const rail = props.escalator.getObjectByName('escalator-handrail-l') as Mesh;
    const shared = rail.material as MeshStandardMaterial;
    shared.map = new Texture();
    const { runs, objects } = placeSteps(props.escalator, 'escalator', ESCALATOR_PROP_IDS, anchors);
    expect(runs.map((r) => r.uPerMetre)).toEqual([4, 4]);
    const maps = runs.flatMap((r) => r.rails);
    // Two rails per escalator, each a clone of the shared map.
    expect(maps).toHaveLength(4);
    expect(new Set(maps).size).toBe(4);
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
    const { x, y } = path.path.getPoint(1 / path.count).sub(path.path.getPoint(0));
    const expected = new Vector3(x, y, 0).transformDirection(anchor).multiplyScalar(path.pitch);
    expect(at(1).sub(at(0)).distanceTo(expected)).toBeLessThan(1e-5);
  });
});

describe('Escalators steps', () => {
  /** A picture at this second of the clock. Every 0.8 s a step is where another one was. */
  const at = (seconds: number): void => {
    vi.spyOn(performance, 'now').mockReturnValue(seconds * 1000);
    loop.frame({}, 0);
  };
  afterEach(() => vi.restoreAllMocks());

  it('go by the clock while in service, the handrail U with them', () => {
    const phase = mount('in_service');
    at(80.02);
    expect(phase()).toBeCloseTo(0.01);
    at(80.1);
    expect(phase()).toBeCloseTo(0.05);
    // 0.5 m/s × 4 U per metre × 0.1 s, toward −U so the pattern rides +X.
    expect(phase.rail()).toBeCloseTo(-0.2);
    at(80.9);
    expect(phase()).toBeCloseTo(0.05);
  });

  it('ride round the bends unturned, one pitch apart, to where the template step is', () => {
    const { step } = mount('in_service', 'ESC-P2', bentEscalator());
    const expectAt = (...places: [number, number][]) =>
      places.forEach(([x, y], k) => {
        const { elements } = new Matrix4().makeScale(0.65, 0.65, 0.65).setPosition(x, y, 0);
        step(k).elements.forEach((v, i) => expect(v).toBeCloseTo(elements[i] ?? NaN));
      });
    expectAt([0, 0], [0.4, 0], [0.8, 0], [1.12, 0.24], [1.44, 0.48]);
    at(80.4);
    expectAt([0.2, 0], [0.6, 0], [0.96, 0.12], [1.28, 0.36], [1.6, 0.6]);
  });

  it('leave the outline to a band along their path, as wide as they are: the risers of the level ones reach under the floor', () => {
    const { unmount } = mount('in_service', 'ESC-P2', bentEscalator());
    const outlined = rootsFor('facility:ESC-P2').flatMap(({ meshes }) => meshes);
    expect(outlined.filter((mesh) => mesh.name === 'escalator-steps-instanced')).toEqual([]);
    const band = outlined.find((mesh) => mesh.parent?.name === 'escalator-steps');
    if (!band) throw new Error('no band');
    expect(band.layers.isEnabled(0), 'drawn by the camera').toBe(false);
    band.removeFromParent();
    const ray = new Raycaster();
    ray.layers.set(OUTLINE_PROXY_LAYER);
    const heightAt = (x: number, z: number): number | undefined => {
      ray.set(new Vector3(x, 9, z), new Vector3(0, -1, 0));
      return ray.intersectObject(band)[0]?.point.y;
    };
    band.updateMatrixWorld();
    for (const z of [-0.32, 0.32]) {
      expect(heightAt(0.01, z)).toBeCloseTo(0);
      expect(heightAt(0.79, z)).toBeCloseTo(0);
      expect(heightAt(1.28, z)).toBeCloseTo(0.36);
      expect(heightAt(1.75, z)).toBeCloseTo(0.7125);
    }
    expect([heightAt(-0.01, 0), heightAt(1.77, 0), heightAt(1.28, -0.33), heightAt(1.28, 0.33)]).toEqual(Array(4).fill(undefined));
    const freed = vi.fn();
    band.geometry.addEventListener('dispose', freed);
    (band.material as Material).addEventListener('dispose', freed);
    unmount();
    expect(freed).toHaveBeenCalledTimes(2);
  });

  it('stand still while in service under reduced motion', () => {
    reduced = true;
    const phase = mount('in_service');
    at(80.3);
    expect(phase()).toBe(0);
    expect(phase.rail()).toBe(0);
  });

  it.each(['ESC-P2', 'ESC-C3'] as const)('stand still while out of service: %s', (id) => {
    const phase = mount('out_of_service', id);
    at(80.3);
    expect(phase()).toBe(0);
    expect(phase.rail()).toBe(0);
  });

  it('advance on a concourse escalator in service', () => {
    const phase = mount('in_service', 'ESC-C3');
    at(80.2);
    expect(phase()).toBeCloseTo(0.1);
  });

  it('stop and start where a step is where another one was, in step with the clock', () => {
    const phase = mount('in_service');
    at(80.3);
    phase.become('out_of_service');
    at(80.5);
    expect(phase(), 'on to the end of its way').toBeCloseTo(0.25);
    at(80.9);
    expect(phase()).toBe(0);
    phase.become('in_service');
    at(81.1);
    expect(phase()).toBe(0);
    at(81.7);
    expect(phase()).toBeCloseTo(0.05);
  });

  it('follow a change of the reduced-motion setting', () => {
    const phase = mount('in_service');
    setReduced(true);
    at(80.2);
    expect(phase()).toBe(0);
    setReduced(false);
    at(80.2);
    expect(phase()).toBeCloseTo(0.1);
  });
});
