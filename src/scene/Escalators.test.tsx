import { act, renderHook } from '@testing-library/react';
import { Group, type Mesh, type Object3D, type WebGLProgramParametersWithUniforms, type WebGLRenderer } from 'three';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { FacilityState } from '../contracts/types';
import { StoreProvider } from '../state/StoreProvider';
import { createStationStore } from '../state/store';
import { makeSnapshot } from '../state/testMessages';
import { Escalators, escalatorSteps } from './Escalators';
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
  const mesh = escalatorSteps.get(id) as Mesh;
  const shader = { uniforms: {}, vertexShader: '', fragmentShader: '' } as WebGLProgramParametersWithUniforms;
  const material = Array.isArray(mesh.material) ? mesh.material[0] : mesh.material;
  material?.onBeforeCompile(shader, {} as WebGLRenderer);
  return () => shader.uniforms['uPhase']?.value as number;
}

describe('Escalators steps', () => {
  it('advance while in service with normal motion', () => {
    const phase = mount('in_service');
    loop.frame({}, 0.1);
    expect(phase()).toBeCloseTo(0.05);
  });

  it('stand still while in service under reduced motion', () => {
    reduced = true;
    const phase = mount('in_service');
    loop.frame({}, 0.1);
    expect(phase()).toBe(0);
  });

  it('stand still while out of service', () => {
    const phase = mount('out_of_service');
    loop.frame({}, 0.1);
    expect(phase()).toBe(0);
  });

  it('stand still on a concourse escalator out of service, like ESC-P', () => {
    const stopped = mount('out_of_service', 'ESC-C3');
    loop.frame({}, 0.1);
    expect(stopped()).toBe(0);
  });

  it('advance on a concourse escalator in service', () => {
    const phase = mount('in_service', 'ESC-C3');
    loop.frame({}, 0.1);
    expect(phase()).toBeCloseTo(0.05);
  });

  it('follow a change of the reduced-motion setting', () => {
    const phase = mount('in_service');
    setReduced(true);
    loop.frame({}, 0.1);
    expect(phase()).toBe(0);
    setReduced(false);
    loop.frame({}, 0.1);
    expect(phase()).toBeCloseTo(0.05);
  });
});
