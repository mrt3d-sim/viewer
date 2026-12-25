import { BoxGeometry, type DataTexture, Mesh, MeshStandardMaterial, NoColorSpace, Object3D, SRGBColorSpace, Texture } from 'three';
import { describe, expect, it } from 'vitest';
import { applyLightmaps, setLightmaps } from './lightmap';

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
    expect(baked.version).toBeGreaterThan(versionBefore);
    expect(plain.lightMap).toBeNull();
    expect(plain.aoMap).not.toBeNull();
  });

  it('undoes the exposure that a lightmap was written with, so every one looks equally bright', () => {
    const intensity = (lightMapExposure?: number) => {
      const m = new MeshStandardMaterial({ aoMap: new Texture() });
      m.userData = { lightMap: 'x', lightMapExposure };
      applyLightmaps(new Object3D().add(new Mesh(new BoxGeometry(), m)));
      return m.lightMapIntensity;
    };
    expect([intensity(16), intensity(12.8), intensity()]).toEqual([4, 5, 4]);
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

  it('lights it as brightly at every exposure, so that nothing gets darker when the lightmap comes', () => {
    const shown = (lightMapExposure?: number) => {
      const m = new MeshStandardMaterial();
      m.userData = { lightMap: 'x', lightMapExposure };
      applyLightmaps(new Object3D().add(new Mesh(new BoxGeometry(), m)));
      return ((m.lightMap as DataTexture).image.data as Uint8Array)[0]! * m.lightMapIntensity;
    };
    expect(shown()).toBe(512);
    expect(shown(16)).toBe(512);
    expect(Math.abs(shown(12.8) - 512)).toBeLessThan(5);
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
