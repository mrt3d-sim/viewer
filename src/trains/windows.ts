import { Float32BufferAttribute, Vector3, type Material, type Mesh, type Object3D } from 'three';
import { PSD_PITCH, TRACK_Z } from '../scene/layout';

/**
 * What `seeInside` paints: the panes, a material of their own in the walls and the nose and a colour of the steel in the door leaves, and in a car with open doors its window band and
 * its floor.
 */
export const PAINTED: readonly string[] = ['livery.glass', 'livery.door-leaf', 'interior.window', 'interior.floor'];
/** So many metres more along the car stand for the driver's cab, or for the floor. */
const CAB = 100;
const FLOOR = 200;

/** Tells the corners of all that how far along the car they are, for `seeInside`. */
export function placePanes(car: Object3D): void {
  car.updateMatrixWorld(true);
  const at = new Vector3();
  car.traverse((o) => {
    const { material, geometry, matrixWorld } = o as Mesh;
    const name = (material as Material | undefined)?.name ?? '';
    if (!PAINTED.includes(name)) return;
    const more = o.name.includes('nose') ? CAB : name === 'interior.floor' ? FLOOR : 0;
    const corners = geometry.getAttribute('position');
    const along = Float32Array.from({ length: corners.count }, (_, i) => at.fromBufferAttribute(corners, i).applyMatrix4(matrixWorld).x + more);
    geometry.setAttribute('along', new Float32BufferAttribute(along, 1));
  });
}

/**
 * As `onBeforeCompile`: through the windows one sees the lit car. The shader follows the look of the camera to the far wall, the floor or the ceiling and paints what the model has
 * there, so it is as deep as the car and costs no draw, wherever the camera is. Through the windscreen it paints the cab, on the floor what that mirrors, and on the windows from
 * inside the light out there. Metres, as in the model; the floor of a car is level with the platform.
 */
export const seeInside: Material['onBeforeCompile'] = (shader) => {
  shader.vertexShader = shader.vertexShader
    .replace(
      '#include <common>',
      `#include <common>
      attribute float along;
      varying vec3 paneAt;
      varying vec3 paneLook;
      varying vec3 paneFace;`,
    )
    .replace(
      '#include <project_vertex>',
      `#include <project_vertex>
      vec3 pane = (modelMatrix * vec4(transformed, 1.0)).xyz;
      // Along the car, one end of which leads or follows; up; and from its middle towards the platform.
      vec3 turned = vec3(sign(modelMatrix[0].x), 1.0, -sign(pane.z));
      paneLook = turned * (pane - cameraPosition);
      paneFace = turned * normalize(mat3(modelMatrix) * objectNormal);
      paneAt = vec3(along, pane.y, ${TRACK_Z[2].toFixed(2)} - abs(pane.z));`,
    );
  shader.fragmentShader = shader.fragmentShader
    .replace(
      '#include <common>',
      `#include <common>
      varying vec3 paneAt;
      varying vec3 paneLook;
      varying vec3 paneFace;
      // Where the look enters the car, and how it goes on for each metre across it.
      vec3 from;
      vec3 way;
      // 1 from a to b, with edges as soft as a pixel.
      float within(float a, float b, float v) {
        float soft = 0.75 * fwidth(v) + 0.002;
        return smoothstep(a - soft, a + soft, v) * (1.0 - smoothstep(b - soft, b + soft, v));
      }
      // The same on a plate with round corners, p from its middle.
      float plate(vec2 p, vec2 size, float corner) {
        vec2 q = abs(p) - size + corner;
        float off = length(max(q, 0.0)) + min(max(q.x, q.y), 0.0) - corner;
        float soft = 0.75 * fwidth(off) + 0.002;
        return 1.0 - smoothstep(-soft, soft, off);
      }
      // Metres along the car from the middle of the nearest door: they are as far apart as the screen doors.
      float fromDoor(float x) {
        return abs(fract(x / ${PSD_PITCH.toFixed(1)}) - 0.5) * ${PSD_PITCH.toFixed(1)};
      }
      // Where the look is so many metres from the middle of the car, towards its far side.
      vec3 across(float z) {
        return from + way * (z - from.z * sign(way.z));
      }
      // Whether a pole beside a door or the frame of the glass at the end of a bench is in the way there.
      float posts(float z) {
        float door = fromDoor(across(z).x);
        return step(from.z * sign(way.z), z) * max(within(0.754, 0.786, door), 0.6 * within(0.88, 0.92, door));
      }
      // The windows between the doors, and those in their leaves.
      float inWall(float door, float y) {
        return plate(vec2(door - 1.725, y - 1.175), vec2(0.725, 0.365), 0.07);
      }
      float inLeaf(float door, float y) {
        return plate(vec2(door - 0.295, y - 1.205), vec2(0.205, 0.395), 0.06);
      }
      // What is out there: the platform, or the wall of the tunnel.
      vec3 outside(float y, float z) {
        return mix(vec3(0.34, 0.37, 0.41), vec3(0.47, 0.5, 0.54), smoothstep(0.8, 1.55, y)) * (z > 0.0 ? 1.2 : 0.8);
      }
      vec3 saloon() {
        vec3 wall = across(1.31);
        float door = fromDoor(wall.x);
        vec3 lining = vec3(0.77, 0.79, 0.82);
        vec3 dark = vec3(0.03, 0.035, 0.045);
        vec3 seen = mix(lining, dark, within(0.75, 1.6, wall.y));
        seen = mix(seen, outside(wall.y, way.z), inWall(door, wall.y));
        vec3 leaf = mix(vec3(0.39, 0.41, 0.45), outside(wall.y, way.z), inLeaf(door, wall.y));
        leaf = mix(leaf, dark, within(-1.0, 0.015, door));
        seen = mix(seen, leaf, within(-1.0, 0.65, door) * within(-1.0, 1.85, wall.y));
        // Darker towards the floor.
        seen = mix(vec3(0.109, 0.125, 0.144), seen * (0.6 + 0.4 * smoothstep(0.0, 1.4, wall.y)), smoothstep(-0.01, 0.01, wall.y));
        // The bench over there, place by place: its back, the seat with the light of the ceiling on it, the edge of that, and the dark under it.
        vec3 edge = across(0.86);
        float bench = within(0.9, 3.0, door);
        float before = within(0.9, 3.0, fromDoor(edge.x));
        vec3 blue = vec3(0.027, 0.114, 0.342) * (1.0 - 0.45 * within(-1.0, 0.03, abs(fract((door - 0.9) / 0.4 + 0.5) - 0.5)));
        seen = mix(seen, blue * (0.65 + 0.5 * smoothstep(0.43, 0.85, wall.y)), bench * within(0.43, 0.85, wall.y));
        seen = mix(seen, 1.7 * blue, bench * within(-9.0, 0.43, wall.y) * within(0.43, 9.0, edge.y));
        seen = mix(seen, 0.5 * blue, before * within(0.35, 0.43, edge.y));
        seen = mix(seen, 0.7 * dark, before * within(0.0, 0.35, edge.y));
        seen = mix(seen, vec3(0.6), max(posts(-0.7), posts(0.7)));
        // Of the one on this side the seat, from high up, and the top of its back.
        float start = from.z * sign(way.z);
        edge = across(-0.86);
        seen = mix(seen, 1.7 * blue, step(start, -0.86) * within(0.9, 3.0, fromDoor(edge.x)) * within(-9.0, 0.43, edge.y));
        edge = across(-1.31);
        seen = mix(seen, 0.4 * blue, step(start, -1.31) * within(0.9, 3.0, fromDoor(edge.x)) * within(-9.0, 0.85, edge.y));
        // Two rows of lamps along the ceiling.
        vec3 above = from + way * (2.3 - from.y) / max(way.y, 1e-3);
        return mix(seen, mix(lining, vec3(4.0), within(0.39, 0.51, abs(above.z))), smoothstep(2.29, 2.31, wall.y));
      }
      // Nobody has the light on there: behind the desk and the seats the back wall, with the window of the door to the lit car, and at the sides those of the cab.
      vec3 cab() {
        vec3 start = vec3(from.x - ${CAB.toFixed(1)}, from.yz);
        vec3 ends = vec3(way.x < 0.0 ? 8.5 : 10.0, way.y < 0.0 ? 0.0 : 2.0, way.z < 0.0 ? -1.4 : 1.4);
        vec3 metres = (ends - start) / way;
        float first = min(metres.x, min(metres.y, metres.z));
        vec3 wall = start + way * first;
        vec3 seen = vec3(0.03, 0.033, 0.04);
        float windows = max(plate(wall.xy - vec2(8.835, 1.175), vec2(0.165, 0.365), 0.05), plate(wall.xy - vec2(9.245, 1.175), vec2(0.075, 0.365), 0.05));
        seen = mix(seen, outside(wall.y, way.z), windows * step(metres.z, first));
        vec3 back = vec3(0.05, 0.055, 0.065) + 0.05 * within(0.42, 1.3, abs(wall.z));
        back = mix(back, 0.8 * saloon(), plate(wall.zy - vec2(0.0, 1.28), vec2(0.21, 0.34), 0.05));
        seen = mix(seen, back, step(metres.x, first) * step(way.x, 0.0));
        vec3 seat = start + way * 0.8 / max(-way.x, 1e-3);
        seen = mix(seen, vec3(0.012, 0.014, 0.02), max(plate(vec2(abs(seat.z) - 0.66, seat.y - 0.75), vec2(0.25, 0.42), 0.12), plate(vec2(abs(seat.z) - 0.66, seat.y - 1.3), vec2(0.14, 0.1), 0.08)));
        vec3 desk = start + way * 0.4 / max(-way.x, 1e-3);
        seen = mix(seen, vec3(0.02), within(-9.0, 0.93, desk.y));
        return mix(seen, vec3(0.06, 0.13, 0.16), within(0.42, 0.62, abs(desk.z)) * within(0.8, 0.9, desk.y));
      }`,
    )
    .replace(
      '#include <metalnessmap_fragment>',
      `#include <metalnessmap_fragment>
      bool onFloor = paneAt.x > ${(FLOOR - 50).toFixed(1)};
      // Not the rubber that lies behind the sill.
      float glassy = onFloor ? 0.0 : step(abs(paneFace.y), 0.9);
      #if defined( USE_COLOR ) || defined( USE_COLOR_ALPHA )
        // The leaves are one mesh of steel: the only blue in it is that of the glass.
        glassy = step(0.03, vColor.b) * step(vColor.r, 0.4 * vColor.b);
      #endif
      diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.01, 0.013, 0.018), glassy);
      metalnessFactor *= 1.0 - glassy;
      roughnessFactor = mix(roughnessFactor, 0.05, glassy);`,
    )
    // Seen from the side a pane mirrors more than it lets through.
    .replace(
      '#include <opaque_fragment>',
      `from = paneAt;
      way = paneLook / max(abs(paneLook.z), 1e-3);
      float shine = pow(1.0 - min(1.0, abs(dot(paneLook, paneFace)) / length(paneLook)), 5.0);
      if (onFloor) {
        // Lighter towards the platform, whose light comes in by the open door, darker under the benches, and polished.
        float door = fromDoor(paneAt.x);
        float day = smoothstep(-0.8, 1.4, paneAt.z) * (1.0 - smoothstep(0.7, 1.8, door));
        outgoingLight *= (1.1 + 0.9 * day * day) * (1.0 - 0.6 * smoothstep(0.7, 1.0, abs(paneAt.z)) * step(0.9, door));
        way.y = -way.y;
        outgoingLight += (0.1 + 0.9 * shine) * saloon();
      } else {
        vec3 behind;
        if (paneAt.x > ${(CAB / 2).toFixed(1)}) behind = cab() * within(0.8, 1.72, paneAt.y);
        else {
          // From the platform the car, from the car what is outside; not the small plates over and under the windows.
          float outward = paneFace.z * sign(paneAt.z);
          float door = fromDoor(paneAt.x);
          behind = saloon() * smoothstep(0.6, 0.9, outward) * step(0.74, paneAt.y) * step(paneAt.y, 1.62);
          behind += outside(paneAt.y, paneAt.z) * smoothstep(0.6, 0.9, -outward) * step(paneAt.y, 1.7) * max(step(door, 0.65), inWall(door, paneAt.y));
        }
        outgoingLight += glassy * 0.9 * (1.0 - shine) * behind;
      }
      #include <opaque_fragment>`,
    );
};
