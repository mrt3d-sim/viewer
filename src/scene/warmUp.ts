import { DataTexture, DoubleSide, FrontSide, Group, HalfFloatType, InstancedMesh, Mesh, MeshBasicMaterial, NoBlending, NormalBlending, PlaneGeometry, WebGLRenderTarget, type Camera, type Material, type Object3D, type Scene, type Texture, type WebGLRenderer } from 'three';
import { meshPart } from './meshPart';

/** What comes after the first picture comes in softly. DESIGN `--dur-slow` is for the page; a street or people need longer (assumption, by eye). */
export const COME_MS = 600;

/**
 * How far something has come in, for a material with `transparent: true` that is opaque in itself. Once it is there it is no longer mixed with what is behind it, and then
 * what it hides costs nothing: that took 3 to 4 ms of a frame on the street (M1, resolution 2). Only the mixing changes, because `transparent` would take another program.
 */
export function comeIn(material: Material, opacity: number): void {
  material.opacity = opacity;
  material.blending = opacity < 1 ? NormalBlending : NoBlending;
}

export const nextFrame = (): Promise<void> => new Promise((resolve) => requestAnimationFrame(() => resolve()));

/** The scene is drawn into a buffer of the effect composer, in linear light; a program for the screen would be another one. */
let target: WebGLRenderTarget | null = null;

/** Starts the shader programs of everything under `object`, shown or hidden. The browser compiles them beside the page. */
export function startPrograms(gl: WebGLRenderer, object: Object3D, camera: Camera, scene: Scene): void {
  target ??= new WebGLRenderTarget(1, 1, { type: HalfFloatType });
  const before = gl.getRenderTarget();
  gl.setRenderTarget(target);
  try {
    gl.compile(object, camera, scene);
  } finally {
    gl.setRenderTarget(before);
  }
}

/**
 * Cast shadows the way furniture does, one-sided and two-sided, and the way the bench and the screen doors do, which have no texture. That takes programs that
 * `compile` leaves out, and the furniture itself comes after the first view: without these the first flight into the station stops for them. Each instanced mesh
 * follows a plain one, because three asks for the program of a side only where instancing begins.
 */
export function furnitureLike(): Group {
  const group = new Group();
  for (const [side, textured] of [[FrontSide, true], [DoubleSide, true], [DoubleSide, false]] as const) {
    const map = textured ? new DataTexture(new Uint8Array(4), 1, 1) : null;
    if (map) map.needsUpdate = true;
    const geometry = new PlaneGeometry(0.01, 0.01);
    const material = new MeshBasicMaterial({ map, side });
    for (const mesh of [new Mesh(geometry, material), new InstancedMesh(geometry, material, 1)]) {
      mesh.castShadow = true;
      mesh.frustumCulled = false;
      group.add(mesh);
    }
  }
  return group;
}

/** Not in three's types: false while the browser still compiles the program. */
interface Program {
  isReady?(): boolean;
}

/** Waits for the started programs; drawing with one before that would hold the page until it is done. */
export async function programsReady(gl: WebGLRenderer, onProgress?: (done: number) => void): Promise<void> {
  for (;;) {
    const programs = (gl.info.programs ?? []) as unknown as Program[];
    const ready = programs.filter((p) => p.isReady?.() !== false).length;
    onProgress?.(programs.length === 0 ? 1 : ready / programs.length);
    if (ready === programs.length) return;
    await nextFrame();
  }
}

/** Sends the textures under `roots` to the GPU, one per frame, so that the frame that first shows them does not. */
export async function uploadTextures(gl: WebGLRenderer, roots: readonly Object3D[]): Promise<void> {
  const textures = new Set<Texture>();
  for (const root of roots) {
    root.traverse((o) => {
      for (const m of [(o as Mesh).material ?? []].flat() as Material[]) {
        for (const v of Object.values(m) as unknown[]) if ((v as Texture | null)?.isTexture && !(v as Texture).isRenderTargetTexture) textures.add(v as Texture);
      }
    });
  }
  for (const texture of textures) {
    gl.initTexture(texture);
    await nextFrame();
  }
}

/** Gets props that will be drawn as instances (furniture, crowd figures) onto the GPU before they join the scene. */
export async function prepare(gl: WebGLRenderer, roots: readonly Object3D[], camera: Camera, scene: Scene): Promise<void> {
  await uploadTextures(gl, roots);
  const group = new Group();
  for (const root of roots) {
    const { geometry, material } = meshPart(root);
    group.add(new InstancedMesh(geometry, material, 1));
  }
  startPrograms(gl, group, camera, scene);
  await programsReady(gl);
  for (const mesh of group.children) (mesh as InstancedMesh).dispose();
}
