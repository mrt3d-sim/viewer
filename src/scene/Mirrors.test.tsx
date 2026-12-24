import { act } from '@testing-library/react';
import { CubeCamera, Group, Mesh, MeshStandardMaterial, PlaneGeometry, Texture, WebGLCubeRenderTarget } from 'three';
import { describe, expect, it, vi } from 'vitest';
import { drawnOn, setShellView } from './cutaway';
import { mirrorCapture, Mirrors } from './Mirrors';
import { OnFloor } from './OnFloor';
import { mountScene } from './testRoot';

describe('mirrorCapture', () => {
  it('maps the mirror material to the cube and captures without trains, markers, partition or mirrors', () => {
    const scene = new Group();
    const env = new Texture();
    const material = new MeshStandardMaterial({ envMap: env });
    const mirrors = new Mesh(new PlaneGeometry(), material);
    const walls = new Mesh(new PlaneGeometry(), new MeshStandardMaterial());
    const parts = ['trains', 'crowd', 'outage-markers', 'escalators'].map((name) => Object.assign(new Group(), { name }));
    scene.add(mirrors, walls, ...parts);
    const target = new WebGLCubeRenderTarget(4);

    const mirror = mirrorCapture(mirrors, target, walls);
    expect(material.envMap, 'the environment until the capture').toBe(env);

    const seen: boolean[] = [];
    const version = target.texture.pmremVersion;
    mirror.capture(scene, () => seen.push(...[...parts, mirrors, walls].map((p) => p.visible)));
    // Trains and markers move; the camera inside the partition sees out once it and the mirrors are hidden.
    expect(seen).toEqual([false, true, false, true, false, false]);
    expect([...parts, mirrors, walls].every((p) => p.visible)).toBe(true);
    expect(target.texture.pmremVersion).toBe(version + 1);
    expect(material.envMap).toBe(target.texture);

    mirror.dispose();
    expect(material.envMap).toBe(env);
  });
});

describe('Mirrors', () => {
  const shellWithMirrors = () => new Group().add(Object.assign(new Mesh(new PlaneGeometry(), new MeshStandardMaterial()), { name: 'SHELL-mirrors' }));

  it('sees the platform once, also while the camera is on the street, where the platform is not drawn', async () => {
    const bench = new Group();
    const seen: boolean[] = [];
    const look = vi.spyOn(CubeCamera.prototype, 'update').mockImplementation(() => void seen.push(bench.parent!.visible));
    setShellView('street');
    const root = await mountScene(
      <>
        <OnFloor floors={['platform']}>
          <primitive object={bench} />
        </OnFloor>
        <Mirrors shell={shellWithMirrors()} whole />
      </>,
      [0, 20, 0],
      [10, 20, 0],
    );
    const drawn = [1, 2, 3, 4].map((frame) => {
      act(() => root.state.advance(frame));
      return bench.parent!.visible;
    });
    expect(seen).toEqual([true]);
    expect(drawn).toEqual([false, true, false, false]);
    root.unmount();
    look.mockRestore();
    setShellView('solid');
  });

  it('unmounted before its picture, it leaves the street without the platform', async () => {
    setShellView('street');
    const root = await mountScene(<Mirrors shell={shellWithMirrors()} whole />, [0, 20, 0], [10, 20, 0]);
    act(() => root.state.advance(1));
    expect(drawnOn(['platform']), 'asked for').toBe(true);
    root.unmount();
    expect(drawnOn(['platform'])).toBe(false);
    setShellView('solid');
  });
});
