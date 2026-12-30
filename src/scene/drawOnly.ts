import type { Light, Object3D, Scene, WebGLRenderer } from 'three';

/**
 * Runs `draw` while the scene shows only what is `kept`, with all that belongs to it, and every light: without one of them three.js would compile each material anew.
 * The maps of the sun stay as they are.
 */
export function drawOnly(gl: WebGLRenderer, scene: Scene, kept: (o: Object3D) => boolean, draw: () => void): void {
  const were: [Object3D, boolean][] = [];
  const keep = (o: Object3D): boolean => {
    were.push([o, o.visible]);
    return (o.visible = kept(o) || (o as Light).isLight === true || o.children.map(keep).includes(true));
  };
  const { autoUpdate } = gl.shadowMap;
  keep(scene);
  gl.shadowMap.autoUpdate = false;
  try {
    draw();
  } finally {
    gl.shadowMap.autoUpdate = autoUpdate;
    for (const [o, visible] of were) o.visible = visible;
  }
}
