import { DataTexture, NoColorSpace, type Mesh, type MeshStandardMaterial, type Object3D, type Texture } from 'three';

/** The bake is exposure-scaled, not physical: at an exposure of 16 an intensity of 4 puts the lit floors at their DESIGN base colours (V3). */
const EXPOSURE = 16;
const INTENSITY = 4;

function isMesh(o: Object3D): o is Mesh {
  return (o as Mesh).isMesh === true;
}

/**
 * Stands in for a lightmap that is still on its way: an even, middling light (`assumption`, by eye), the same at every
 * exposure. A texture and not no texture, so that the real one takes its place without a new shader.
 */
function evenLight(exposure: number): Texture {
  const grey = Math.round((128 * exposure) / EXPOSURE);
  const texture = new DataTexture(new Uint8Array([grey, grey, grey, 255]), 1, 1);
  texture.channel = 1;
  texture.needsUpdate = true;
  return texture;
}

/**
 * The shell names its baked irradiance in the material extras `lightMap`. In the file of `assets` it is the glTF
 * occlusionTexture on TEXCOORD_1, which GLTFLoader turns into aoMap: moved to lightMap, as
 * ../assets/tools/preview/station.html applyLightmap does. packStation takes it out, and `setLightmaps` brings it later.
 * `env` is the scene environment (Lighting). Returns the materials concerned.
 */
export function applyLightmaps(root: Object3D, env: Texture | null = null): MeshStandardMaterial[] {
  const done = new Set<MeshStandardMaterial>();
  let even: Texture | null = null;
  root.traverse((o) => {
    if (!isMesh(o)) return;
    for (const m of [o.material].flat() as MeshStandardMaterial[]) {
      if (done.has(m) || !m.userData?.['lightMap']) continue;
      const exposure = (m.userData['lightMapExposure'] as number | undefined) ?? EXPOSURE;
      m.lightMap = m.aoMap ?? (even ??= evenLight(exposure));
      m.lightMap.channel = 1;
      m.lightMap.colorSpace = NoColorSpace;
      m.aoMap = null;
      m.lightMapIntensity = (INTENSITY * EXPOSURE) / exposure;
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
  return [...done];
}

/** Puts the lightmaps that came in files of their own where `applyLightmaps` left even light. */
export function setLightmaps(materials: readonly MeshStandardMaterial[], lightmaps: Record<string, Texture>): void {
  for (const m of materials) m.lightMap = lightmaps[m.userData['lightMap'] as string] ?? m.lightMap;
}
