import { Group, Mesh, MeshStandardMaterial, PlaneGeometry, Texture, WebGLCubeRenderTarget } from 'three';
import { describe, expect, it } from 'vitest';
import { mirrorCapture } from './Mirrors';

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
