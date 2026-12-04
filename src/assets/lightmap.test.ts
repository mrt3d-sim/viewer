import { BoxGeometry, Mesh, MeshStandardMaterial, NoColorSpace, Object3D, SRGBColorSpace, Texture } from 'three';
import { describe, expect, it } from 'vitest';
import { applyLightmaps, LIGHTMAP_INTENSITY } from './lightmap';

describe('applyLightmaps', () => {
  it('moves the baked aoMap into lightMap on materials with lightMap extras', () => {
    const ao = new Texture();
    ao.colorSpace = SRGBColorSpace;
    const baked = new MeshStandardMaterial({ aoMap: ao });
    baked.userData = { lightMap: 'lightmap-platform', lightMapTexCoord: 1 };
    const versionBefore = baked.version;
    const plain = new MeshStandardMaterial({ aoMap: new Texture() });
    const noAo = new MeshStandardMaterial();
    noAo.userData = { lightMap: 'lightmap-platform' };

    const root = new Object3D();
    root.add(new Mesh(new BoxGeometry(), baked));
    root.add(new Mesh(new BoxGeometry(), [plain, noAo]));

    expect(applyLightmaps(root)).toBe(1);
    expect(baked.lightMap).toBe(ao);
    expect(ao.channel).toBe(1);
    expect(ao.colorSpace).toBe(NoColorSpace);
    expect(baked.aoMap).toBeNull();
    expect(baked.lightMapIntensity).toBe(LIGHTMAP_INTENSITY);
    expect(baked.version).toBeGreaterThan(versionBefore);
    expect(plain.lightMap).toBeNull();
    expect(plain.aoMap).not.toBeNull();
    expect(noAo.lightMap).toBeNull();
  });

  it('counts a shared material once', () => {
    const mat = new MeshStandardMaterial({ aoMap: new Texture() });
    mat.userData = { lightMap: 'x' };
    const root = new Object3D();
    root.add(new Mesh(new BoxGeometry(), mat), new Mesh(new BoxGeometry(), mat));
    expect(applyLightmaps(root)).toBe(1);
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
