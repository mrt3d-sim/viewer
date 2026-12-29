import type { MeshStandardMaterial } from 'three';
import { grainMap, SLABS } from './grain';
import { CONCOURSE_Y } from './layout';

/** The floor at the foot of the walls of a room; the name of a material with a lightmap ends in its room. */
const FLOORS = { concourse: CONCOURSE_Y, platform: 0 } as const;
const WALLS = ['mat.wall-white', 'mat.wall-panel'] as const;

/**
 * Walls and columns are made of panels, and people pass them every day: joints, a dark skirting, scuffs up to the hip. In measure: it is a well-kept station (all by eye, `assumption`).
 * Only the shader knows it, so geometry and lightmaps stay as they are. A column is told from a wall by its bend; it has no upright joints.
 */
const USED = /* glsl */ `
  uniform sampler2D grain;
  varying vec3 vAtWall;
  varying vec3 vWallWay;
  ${SLABS}
  vec3 used(vec3 color, float foot) {
    vec3 way = normalize(vWallWay);
    float up = vAtWall.y - foot;
    if (abs(way.y) > 0.5 || up < -0.02) return color;
    vec3 size = max(fwidth(vAtWall), vec3(1e-5));
    float px = size.x + size.z;
    float straight = 1.0 - smoothstep(0.12, 0.5, length(fwidth(way)) / (px + size.y));
    float along = abs(way.x) > abs(way.z) ? vAtWall.z : vAtWall.x;
    vec2 at = vec2(mix(atan(way.z, way.x) * 0.55, along, straight), up);
    float cloud = texture2D(grain, at / 5.3).g - 0.5;
    // Joints of 8 mm: upright every 1.2 m along a wall, level at 1.2 and 2.4 m.
    float level = (1.0 - smoothstep(0.004, 0.004 + size.y, abs(fract(up / 1.2 + 0.5) - 0.5) * 1.2)) * min(1.0, 0.008 / size.y) * step(0.6, up) * step(up, 3.0);
    float upright = straight * (1.0 - smoothstep(0.004, 0.004 + px, abs(fract(along / 1.2 + 0.5) - 0.5) * 1.2)) * min(1.0, 0.008 / px);
    float panel = anyOf(floor(vec2(along, up) / 1.2)) * straight;
    // Shoes, bags and trolleys: short level strokes near the floor. Which of them one sees goes by the height too, or the same ones would lie over each other in rows.
    float strokes = texture2D(grain, vec2(at.x / 1.4, up / 0.15)).g;
    float where = texture2D(grain, vec2(at.x / 3.7, up / 0.53) + 0.43).g;
    float scuff = smoothstep(0.62, 0.68, strokes) * smoothstep(0.5, 0.6, where) * smoothstep(-0.08, 0.08, cloud) * (1.0 - smoothstep(0.12, 0.8, up)) * clamp(1.3 - 60.0 * size.y, 0.0, 1.0);
    color *= (1.0 + 0.05 * panel + 0.09 * cloud) * (1.0 - 0.32 * max(level, upright)) * (1.0 - 0.13 * exp(-up / 0.35)) * (1.0 - 0.26 * scuff);
    return mix(color, vec3(0.115, 0.12, 0.13), 0.8 * (1.0 - smoothstep(0.11, 0.11 + size.y, up)));
  }`;

/** `lit`: the materials of the station that have a lightmap. */
export function wearWalls(lit: readonly MeshStandardMaterial[]): void {
  for (const material of lit) {
    const [name, room] = material.name.split('@') as [string, keyof typeof FLOORS | undefined];
    if (!room || !(room in FLOORS) || !(WALLS as readonly string[]).includes(name)) continue;
    material.customProgramCacheKey = () => `used ${room}`;
    material.onBeforeCompile = (shader) => {
      shader.uniforms['grain'] = { value: grainMap() };
      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', 'varying vec3 vAtWall;\nvarying vec3 vWallWay;\n#include <common>')
        .replace('#include <begin_vertex>', '#include <begin_vertex>\nvAtWall = (modelMatrix * vec4(position, 1.0)).xyz;\nvWallWay = mat3(modelMatrix) * normal;');
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <common>', `#include <common>${USED}`)
        .replace('#include <color_fragment>', `#include <color_fragment>\ndiffuseColor.rgb = used(diffuseColor.rgb, ${FLOORS[room].toFixed(1)});`);
    };
  }
}
