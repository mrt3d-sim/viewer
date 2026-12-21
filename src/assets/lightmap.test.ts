import { BoxGeometry, Mesh, MeshStandardMaterial, NoColorSpace, Object3D, SRGBColorSpace, Texture } from 'three';
import { describe, expect, it } from 'vitest';
import { applyLightmaps, LIGHTMAP_INTENSITY, setLightmaps } from './lightmap';

describe('applyLightmaps', () => {
  it('moves the baked aoMap into lightMap on materials with lightMap extras', () => {
    const ao = new Texture();
    ao.colorSpace = SRGBColorSpace;
    const baked = new MeshStandardMaterial({ aoMap: ao });
    baked.userData = { lightMap: 'lightmap-platform', lightMapTexCoord: 1 };
    const versionBefore = baked.version;
    const plain = new MeshStandardMaterial({ aoMap: new Texture() });

    const root = new Object3D();
    root.add(new Mesh(new BoxGeometry(), baked));
    root.add(new Mesh(new BoxGeometry(), plain));

    expect(applyLightmaps(root)).toEqual([baked]);
    expect(baked.lightMap).toBe(ao);
    expect(ao.channel).toBe(1);
    expect(ao.colorSpace).toBe(NoColorSpace);
    expect(baked.aoMap).toBeNull();
    expect(baked.lightMapIntensity).toBe(LIGHTMAP_INTENSITY);
    expect(baked.version).toBeGreaterThan(versionBefore);
    expect(plain.lightMap).toBeNull();
    expect(plain.aoMap).not.toBeNull();
  });

  it('lights a material evenly until its lightmap comes, without a new shader', () => {
    const wall = new MeshStandardMaterial();
    wall.userData = { lightMap: 'lightmap-platform' };
    const hall = new MeshStandardMaterial();
    hall.userData = { lightMap: 'lightmap-concourse' };
    const root = new Object3D();
    root.add(new Mesh(new BoxGeometry(), [wall, hall]));
    const lit = applyLightmaps(root);
    expect(wall.lightMap?.channel).toBe(1);
    const version = wall.version;
    const real = new Texture();
    setLightmaps(lit, { 'lightmap-platform': real });
    expect(wall.lightMap).toBe(real);
    expect(wall.version).toBe(version);
    expect(hall.lightMap, 'still waiting for its own').not.toBeNull();
  });

  it('counts a shared material once', () => {
    const mat = new MeshStandardMaterial({ aoMap: new Texture() });
    mat.userData = { lightMap: 'x' };
    const root = new Object3D();
    root.add(new Mesh(new BoxGeometry(), mat), new Mesh(new BoxGeometry(), mat));
    expect(applyLightmaps(root)).toHaveLength(1);
  });

  it('zeroes the scene env on non-metal lightmapped materials, keeps it on metallic ones', () => {
    const env = new Texture();
    const floor = new MeshStandardMaterial({ aoMap: new Texture(), metalness: 0 });
    floor.userData = { lightMap: 'x' };
    const panel = new MeshStandardMaterial({ aoMap: new Texture(), metalness: 0.6 });
    panel.userData = { lightMap: 'x' };
    const root = new Object3D();
    root.add(new Mesh(new BoxGeometry(), [floor, panel]));
    applyLightmaps(root, env);
    // three applies scene.environmentIntensity to any material without its own envMap.
    expect(floor.envMap).toBe(env);
    expect(floor.envMapIntensity).toBe(0);
    expect(panel.envMap).toBeNull();
  });
});
