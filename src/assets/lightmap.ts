import { NoColorSpace, type Material, type Mesh, type MeshStandardMaterial, type Object3D } from 'three';

function isMesh(o: Object3D): o is Mesh {
  return (o as Mesh).isMesh === true;
}

/**
 * The shell stores its baked irradiance as glTF occlusionTexture on TEXCOORD_1 (material extras
 * `lightMap`); GLTFLoader turns it into aoMap. Move it to lightMap, as
 * ../assets/tools/preview/station.html applyLightmap does.
 */
export function applyLightmaps(root: Object3D): number {
  const done = new Set<Material>();
  root.traverse((o) => {
    if (!isMesh(o)) return;
    for (const m of [o.material].flat() as MeshStandardMaterial[]) {
      if (done.has(m) || !m.userData?.['lightMap'] || !m.aoMap) continue;
      m.lightMap = m.aoMap;
      m.lightMap.channel = 1;
      m.lightMap.colorSpace = NoColorSpace;
      m.aoMap = null;
      m.lightMapIntensity = Math.PI;
      // The bake already contains the indirect light; station.html also drops the env reflection.
      m.envMapIntensity = 0;
      m.needsUpdate = true;
      done.add(m);
    }
  });
  return done.size;
}
