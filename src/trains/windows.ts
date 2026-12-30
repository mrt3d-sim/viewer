import { Float32BufferAttribute, Vector3, type Material, type Mesh, type Object3D } from 'three';
import { PSD_PITCH, TRACK_Z } from '../scene/layout';

/** The panes of a train: a material of their own in the walls and the nose, a colour of the steel in the door leaves. */
export const PANES: readonly string[] = ['livery.glass', 'livery.door-leaf'];

/** Tells the corners of the panes how far along the car they are, for `seeInside`. In the driver's cab nobody has the light on. */
export function placePanes(car: Object3D): void {
  car.updateMatrixWorld(true);
  const at = new Vector3();
  car.traverse((o) => {
    const { material, geometry, matrixWorld } = o as Mesh;
    if (!PANES.includes((material as Material | undefined)?.name ?? '')) return;
    const corners = geometry.getAttribute('position');
    const along = Float32Array.from({ length: corners.count }, (_, i) => (o.name.includes('nose') ? 99 : at.fromBufferAttribute(corners, i).applyMatrix4(matrixWorld).x));
    geometry.setAttribute('along', new Float32BufferAttribute(along, 1));
  });
}

/**
 * As `onBeforeCompile`: through the windows one sees the lit car. The shader follows the look of the camera to the far wall, the floor or the ceiling and paints what the model has
 * there, so it is as deep as the car and costs no draw, wherever the camera is. Metres, as in the model; the floor of a car is level with the platform.
 */
export const seeInside: Material['onBeforeCompile'] = (shader) => {
  shader.vertexShader = shader.vertexShader
    .replace(
      '#include <common>',
      `#include <common>
      attribute float along;
      varying vec3 paneAt;
      varying vec3 paneLook;
      varying float paneOut;`,
    )
    .replace(
      '#include <project_vertex>',
      `#include <project_vertex>
      vec3 pane = (modelMatrix * vec4(transformed, 1.0)).xyz;
      paneLook = pane - cameraPosition;
      // Seen from the car, one end of which leads or follows.
      paneLook.x *= sign(modelMatrix[0].x);
      paneAt = vec3(along, pane.y, pane.z - ${TRACK_Z[2].toFixed(2)} * sign(pane.z));
      paneOut = (modelMatrix * vec4(objectNormal, 0.0)).z / length(modelMatrix[2].xyz) * sign(paneAt.z);`,
    );
  shader.fragmentShader = shader.fragmentShader
    .replace(
      '#include <common>',
      `#include <common>
      varying vec3 paneAt;
      varying vec3 paneLook;
      varying float paneOut;
      // 1 from a to b, with edges as soft as a pixel.
      float within(float a, float b, float v) {
        float soft = 0.75 * fwidth(v) + 0.002;
        return smoothstep(a - soft, a + soft, v) * (1.0 - smoothstep(b - soft, b + soft, v));
      }
      // Metres along the car from the middle of the nearest door: they are as far apart as the screen doors.
      float fromDoor(float x) {
        return abs(fract(x / ${PSD_PITCH.toFixed(1)}) - 0.5) * ${PSD_PITCH.toFixed(1)};
      }
      // Where the look is after so many metres across the car.
      vec3 across(float metres) {
        return paneAt + paneLook * metres / abs(paneLook.z);
      }
      // Whether a pole beside a door or the frame of the glass at the end of a bench is in the way, of those that stand so far behind the pane.
      float posts(float metres) {
        float door = fromDoor(across(metres).x);
        return max(within(0.754, 0.786, door), 0.6 * within(0.88, 0.92, door));
      }
      vec3 saloon() {
        float wide = 1.31 + abs(paneAt.z);
        vec3 wall = across(wide);
        float door = fromDoor(wall.x);
        vec3 lining = vec3(0.77, 0.79, 0.82);
        vec3 dark = vec3(0.03, 0.035, 0.045);
        // The windows over there mirror the light of the car a little.
        vec3 seen = mix(lining, dark * (0.6 + 1.6 * smoothstep(0.75, 1.6, wall.y)), within(0.75, 1.6, wall.y));
        vec3 leaf = mix(vec3(0.39, 0.41, 0.45), dark, max(within(0.09, 0.5, door) * within(0.8, 1.54, wall.y), within(-1.0, 0.015, door)));
        seen = mix(seen, leaf, within(-1.0, 0.65, door) * within(-1.0, 1.85, wall.y));
        // Darker towards the floor.
        seen = mix(vec3(0.109, 0.125, 0.144), seen * (0.6 + 0.4 * smoothstep(0.0, 1.4, wall.y)), smoothstep(-0.01, 0.01, wall.y));
        // The bench over there, place by place: its back, the seat with the light of the ceiling on it, the edge of that, and the dark under it.
        vec3 edge = across(wide - 0.45);
        float bench = within(0.9, 3.0, door);
        float before = within(0.9, 3.0, fromDoor(edge.x));
        vec3 blue = vec3(0.027, 0.114, 0.342) * (1.0 - 0.45 * within(-1.0, 0.03, abs(fract((door - 0.9) / 0.4 + 0.5) - 0.5)));
        seen = mix(seen, blue * (0.65 + 0.5 * smoothstep(0.43, 0.85, wall.y)), bench * within(0.43, 0.85, wall.y));
        seen = mix(seen, 1.7 * blue, bench * within(-9.0, 0.43, wall.y) * within(0.43, 9.0, edge.y));
        seen = mix(seen, 0.5 * blue, before * within(0.35, 0.43, edge.y));
        seen = mix(seen, 0.7 * dark, before * within(0.0, 0.35, edge.y));
        seen = mix(seen, vec3(0.6), max(posts(abs(paneAt.z) - 0.7), posts(abs(paneAt.z) + 0.7)));
        // Of the one on this side the seat, from high up, and the top of its back.
        edge = across(abs(paneAt.z) - 0.86);
        seen = mix(seen, 1.7 * blue, within(0.9, 3.0, fromDoor(edge.x)) * within(-9.0, 0.43, edge.y));
        edge = across(abs(paneAt.z) - 1.31);
        seen = mix(seen, 0.4 * blue, within(0.9, 3.0, fromDoor(edge.x)) * within(-9.0, 0.85, edge.y));
        // Two rows of lamps along the ceiling.
        vec3 above = paneAt + paneLook * (2.3 - paneAt.y) / max(paneLook.y, 1e-3);
        return mix(seen, mix(lining, vec3(4.0), within(0.39, 0.51, abs(above.z))), smoothstep(2.29, 2.31, wall.y));
      }`,
    )
    .replace(
      '#include <metalnessmap_fragment>',
      `#include <metalnessmap_fragment>
      float pane = 1.0;
      #if defined( USE_COLOR ) || defined( USE_COLOR_ALPHA )
        // The leaves are one mesh of steel: the only blue in it is that of the glass.
        pane = step(0.03, vColor.b) * step(vColor.r, 0.4 * vColor.b);
      #endif
      diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.01, 0.013, 0.018), pane);
      metalnessFactor *= 1.0 - pane;
      float glassy = pane;
      // Not the small plates over and under the windows, nor the cab.
      pane *= step(0.74, paneAt.y) * step(paneAt.y, 1.62) * step(paneAt.x, 20.0) * smoothstep(0.6, 0.9, paneOut);`,
    )
    // The lamp panels of the surroundings are up to 20 times as bright as white: on dark glass each was a white spot.
    .replace('#include <lights_fragment_end>', '#include <lights_fragment_end>\nreflectedLight.indirectSpecular *= 1.0 - 0.7 * glassy;')
    // Seen from the side a pane mirrors more than it lets through.
    .replace('#include <opaque_fragment>', 'outgoingLight += pane * 0.9 * (1.0 - pow(1.0 - abs(paneLook.z) / length(paneLook), 5.0)) * saloon();\n#include <opaque_fragment>');
};
