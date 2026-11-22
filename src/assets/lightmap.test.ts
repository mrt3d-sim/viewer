import { BoxGeometry, Mesh, MeshStandardMaterial, NoColorSpace, Object3D, SRGBColorSpace, Texture } from 'three';
import { describe, expect, it } from 'vitest';
import { applyLightmaps } from './lightmap';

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
    expect(baked.lightMapIntensity).toBeCloseTo(Math.PI);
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
});
