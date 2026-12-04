import { NoColorSpace, type Material, type Mesh, type MeshStandardMaterial, type Object3D, type Texture } from 'three';

/** The bake is exposure-scaled, not physical: 4 puts the lit floors at their DESIGN base colours (V3). */
export const LIGHTMAP_INTENSITY = 4;

function isMesh(o: Object3D): o is Mesh {
  return (o as Mesh).isMesh === true;
}

/**
 * The shell stores its baked irradiance as glTF occlusionTexture on TEXCOORD_1 (material extras
 * `lightMap`); GLTFLoader turns it into aoMap. Move it to lightMap, as
 * ../assets/tools/preview/station.html applyLightmap does. `env` is the scene environment (Lighting).
 */
export function applyLightmaps(root: Object3D, env: Texture | null = null): number {
  const done = new Set<Material>();
  root.traverse((o) => {
    if (!isMesh(o)) return;
    for (const m of [o.material].flat() as MeshStandardMaterial[]) {
      if (done.has(m) || !m.userData?.['lightMap'] || !m.aoMap) continue;
      m.lightMap = m.aoMap;
      m.lightMap.channel = 1;
      m.lightMap.colorSpace = NoColorSpace;
      m.aoMap = null;
      m.lightMapIntensity = LIGHTMAP_INTENSITY;
      // The bake holds the diffuse light, so non-metals take no env; metallic panels keep it for their sheen.
      // three uses scene.environmentIntensity for a material without its own envMap, hence the explicit env.
      if (m.metalness === 0 && env) {
        m.envMap = env;
        m.envMapIntensity = 0;
      }
      m.needsUpdate = true;
      done.add(m);
    }
  });
  return done.size;
}
