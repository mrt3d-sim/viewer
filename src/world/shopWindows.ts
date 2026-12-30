import {
  CubeCamera,
  HalfFloatType,
  LinearMipmapLinearFilter,
  RGBFormat,
  UnsignedInt101111Type,
  WebGLCoordinateSystem,
  WebGLCubeRenderTarget,
  type IUniform,
  type PerspectiveCamera,
  type Scene,
  type Texture,
  type WebGLRenderer,
} from 'three';
import { drawOnly } from '../scene/drawOnly';
import { SLABS } from '../scene/grain';
import { GROUND_Y } from '../scene/Ground';
import { COME_MS } from '../scene/warmUp';

/**
 * Where the street is looked at for the tall panes beside the start view: as far behind them as the eye of that view stands before them. What a flat mirror shows is what one sees from there, so for
 * that view the picture is exact; for others it is bent to a ball round this place.
 */
export const BEHIND_PANES = [-194, 19.7, -32.8] as const;
/** So far off are the houses and trees opposite, more or less (`assumption`). */
const BALL_M = 45;
/** The wall between the parts of the house, which hides the street from there, ends before that; the hedge outside begins behind it. */
const NEAR_M = 6;
/** Of the simulation: so long the light in the panes may be behind that of the street. */
const EVERY_MIN = 5;
/** What the picture shows: what stands, and what it stands on. Not who walks and drives, whom one picture cannot follow. */
export const STANDS = /^(sky|ground|SHELL-street|landmarks|street|lamps|lanterns|trees.*|palms|hedges|planters|bushes|flowers|panes|pond|jets|glow)$/;

/** `streetSeen`: how much of the hall, and of the street in the glass before it, has come, 0 … 1. */
export const shopUniforms = { streetPicture: { value: null as Texture | null }, streetSeen: { value: 0 } } satisfies Record<string, IUniform>;

/** Takes the picture, one side a frame, again when the light has changed. */
export class StreetPicture {
  private readonly eyes: CubeCamera;
  private side = 0;
  private taken = NaN;
  private since = 0;

  constructor(private readonly gl: WebGLRenderer, phone: boolean) {
    // 4 bytes for each point, where the graphics chip can draw into them, and 4 more for its depth: 59 MB, on a phone 15.
    const slim = gl.extensions.has('EXT_color_buffer_float') ? ({ type: UnsignedInt101111Type, format: RGBFormat } as const) : { type: HalfFloatType };
    this.eyes = new CubeCamera(NEAR_M, 1600, new WebGLCubeRenderTarget(phone ? 512 : 1024, { ...slim, generateMipmaps: true, minFilter: LinearMipmapLinearFilter }));
    this.eyes.position.set(...BEHIND_PANES);
    this.eyes.coordinateSystem = WebGLCoordinateSystem;
    this.eyes.updateCoordinateSystem();
    this.eyes.updateMatrixWorld();
  }

  /** `minute` of the simulation; `now` in ms, `soft`: it comes in softly. */
  take(scene: Scene, minute: number, now: number, soft: boolean): void {
    const time = Math.floor(minute / EVERY_MIN);
    if (time !== this.taken) {
      // Not yet in this frame: the maps of the sun are drawn anew at its end.
      this.taken = time;
      this.side = 0;
    } else if (this.side < 6) {
      this.draw(scene, this.side++);
      if (this.side === 6) this.since ||= now;
    }
    if (this.since) shopUniforms.streetSeen.value = soft ? Math.min(1, (now - this.since) / COME_MS) : 1;
  }

  private draw(scene: Scene, side: number): void {
    const { gl } = this;
    const { position, children, renderTarget } = this.eyes;
    const before = gl.getRenderTarget();
    // The sky goes with the visitor, who may be far away; in the picture it belongs round the place where that is taken.
    const sky = scene.getObjectByName('sky')!;
    const was = sky.position.clone();
    sky.position.copy(position);
    // Its smaller sizes are made once, from all six sides.
    renderTarget.texture.mipmapsAutoUpdate = side === 5;
    // Nobody can read it while it is drawn on.
    shopUniforms.streetPicture.value = null;
    try {
      drawOnly(gl, scene, (o) => o.visible && STANDS.test(o.name), () => {
        gl.setRenderTarget(renderTarget, side);
        gl.render(scene, children[side] as PerspectiveCamera);
      });
    } finally {
      sky.position.copy(was);
      gl.setRenderTarget(before);
      shopUniforms.streetPicture.value = renderTarget.texture;
    }
  }

  dispose(): void {
    shopUniforms.streetPicture.value = null;
    shopUniforms.streetSeen.value = 0;
    this.eyes.renderTarget.dispose();
  }
}

/** Metres: the floor and the ceiling of the hall, its back wall, and from column to column. */
const [LOW, HIGH, DEEP, STEP] = ['0.15', '4.6', '14.0', '7.0'];

/**
 * `shopWindow`: what one sees in a tall pane. Behind it lies a dim hall, worked out for each pixel: a ceiling with rows of lamps, a floor that mirrors them, two rows of columns, and lit rooms with
 * shelves in its back wall. In front of it, in the glass, the street opposite. All of it is made up (`assumption`): no shop, no brand, no name. `on`: the place on the glass in windows and storeys,
 * `wide`: how much of them a pixel takes, `outwards`: out of the wall, as the camera has it.
 */
export const SHOP_WINDOW = /* glsl */ `
  ${SLABS}
  uniform samplerCube streetPicture;
  uniform float streetSeen;

  /** How much of a pixel lies on bars of that width, one every \`period\` metres, the first in the middle of 0; it takes \`foot\` metres of them. */
  float bars(float x, float period, float width, float foot) {
    vec2 ends = (x + vec2(0.5, -0.5) * foot) / period + 0.5;
    float part = width / period;
    vec2 upTo = floor(ends) * part + clamp(fract(ends) - 0.5 + 0.5 * part, 0.0, part);
    return (upTo.x - upTo.y) * period / foot;
  }

  /** The ceiling, and the back wall under it. \`at\`: metres along, up and in. No row of lamps hangs where that wall is: of it one would see a line of dashes. */
  vec3 hallAt(vec3 at, vec2 foot) {
    if (at.z < ${DEEP} - 0.01) {
      float lamps = bars(at.z + 0.5, 3.0, 0.13, foot.y) * (1.0 - bars(at.x, 3.5, 0.45, foot.x));
      return vec3(0.12, 0.115, 0.105) * (1.0 + 0.9 * bars(at.z + 0.5, 3.0, 1.0, foot.y + 1.2)) + vec3(1.7, 1.55, 1.25) * lamps;
    }
    vec2 room = vec2(floor(at.x / ${STEP} + 0.5), 3.0);
    float front = bars(at.x, ${STEP}, 5.9, foot.x) * clamp((3.1 - at.y) / foot.y + 0.5, 0.0, 1.0);
    // Shelves, and on them things of all heights that nobody can make out.
    vec2 cell = vec2(at.x / 0.31 + 0.4 * anyOf(vec2(floor(at.y / 0.6), room.x)), at.y / 0.6);
    vec2 cells = foot / vec2(0.31, 0.6);
    float high = 0.5 + 0.7 * anyOf(floor(cell));
    float thing = slabSeen(cells) * clamp((high - fract(cell.y)) / cells.y + 0.5, 0.0, 1.0) * (0.55 + 0.7 * anyOf(floor(cell) + 31.0));
    vec3 inside = mix(vec3(0.36, 0.28, 0.18), vec3(0.24, 0.29, 0.32), anyOf(room) + 0.5) * (0.55 + 0.2 * at.y) * (1.0 - thing) * (1.0 - 0.6 * bars(at.y, 0.6, 0.05, foot.y));
    return mix(vec3(0.115, 0.1, 0.085) * (0.8 + 0.12 * at.y), inside, front);
  }

  /** \`on\`: metres along and up on the pane, \`way\`: how far one gets along and up for each metre in, \`pixel\`: metres on the pane, \`off\`: metres from the eye to its plane. */
  vec3 hall(vec2 on, vec2 way, vec2 pixel, float off) {
    if (abs(way.y) < 1e-4) way.y = 1e-4;
    float level = ((way.y > 0.0 ? ${HIGH} : ${LOW}) - on.y) / way.y;
    float deep = min(level, ${DEEP});
    vec3 at = vec3(on + deep * way, deep);
    vec2 foot = pixel * (1.0 + deep / off);
    vec2 lying = vec2(foot.x + foot.y * abs(way.x / way.y), foot.y / abs(way.y));
    // Daylight falls in as far as a few metres.
    vec3 daylight = skyDay * vec3(0.1, 0.11, 0.12);
    vec3 look;
    if (level > ${DEEP}) look = hallAt(at, foot);
    else if (way.y > 0.0) look = hallAt(at, lying);
    else {
      // A floor of polished stone: once more on from there, to the ceiling or the back wall.
      float more = min((${HIGH} - ${LOW}) / -way.y, ${DEEP} - deep);
      vec3 over = vec3(at.x + more * way.x, ${LOW} - more * way.y, deep + more);
      look = vec3(0.1, 0.094, 0.084) * laid(at.xz / 1.2, lying / 1.2, vec2(0.004), 0.12, 0.4) + daylight * exp(-0.4 * deep) + 0.3 * hallAt(over, lying + 0.25);
    }
    // Two rows of columns, the far one first; of each one sees the front and the side that faces the eye.
    for (float row = 9.6; row > 4.0; row -= 4.8) {
      if (row > level) continue;
      float x = on.x + row * way.x + 0.35 * row;
      float slim = pixel.x * (1.0 + row / off);
      // Its side begins under the front: where they only met, light from behind would come through.
      float side = min(0.35 + 0.7 * abs(way.x), ${STEP});
      look = mix(look, vec3(0.07, 0.065, 0.06), bars(x + sign(way.x) * 0.5 * side, ${STEP}, side, slim));
      look = mix(look, vec3(0.15, 0.143, 0.13) + daylight * exp(-0.4 * row), bars(x, ${STEP}, 0.7, slim));
    }
    return look;
  }

  vec3 shopWindow(vec2 at, vec2 wide, vec3 outwards) {
    vec3 upwards = (viewMatrix * vec4(0.0, 1.0, 0.0, 0.0)).xyz;
    vec3 aside = cross(upwards, outwards);
    vec3 eye = vec3(dot(vViewPosition, aside), dot(vViewPosition, upwards), max(dot(vViewPosition, outwards), 0.05));
    vec2 pixel = wide / vOpen.zw;
    // Sheets of glass of some two metres, with a dark joint between them. None hangs quite like the next one.
    float glass = vOpen.x / vOpen.z;
    float sheet = glass / max(1.0, floor(0.5 * glass + 0.5));
    float x = (fract(at.x) - 0.5) / vOpen.z + 0.5 * glass;
    float joint = bars(x, sheet, 0.02, pixel.x);
    vec2 hangs = vec2(floor(at.x) * 7.0 + floor(x / sheet), 5.0);
    vec3 facing = normalize(outwards + 0.012 * (aside * anyOf(hangs) + upwards * anyOf(hangs + 9.0)));
    vec3 seen = normalize(vViewPosition);
    float share = streetSeen * mix(0.12, 0.9, pow(1.0 - clamp(dot(seen, facing), 0.0, 1.0), 4.0));
    vec3 look = (1.0 - share) * vec3(0.86, 0.92, 0.9) * hall(at / vOpen.zw, -eye.xy / eye.z, pixel, eye.z);
    if (share > 0.0) {
      vec3 way = transformDirectionByInverseViewMatrix(reflect(-seen, facing), viewMatrix);
      // From outside the ball nothing would come back from it.
      vec3 from = vWay + cameraPosition - vec3(${BEHIND_PANES.map((v) => v.toFixed(1)).join(', ')});
      from *= min(1.0, ${(0.8 * BALL_M).toFixed(1)} / length(from));
      float along = dot(from, way);
      float on = sqrt(max(0.0, along * along + ${(BALL_M * BALL_M).toFixed(1)} - dot(from, from))) - along;
      // The ground is nearer than the ball.
      if (way.y < 0.0) on = min(on, (from.y + ${(BEHIND_PANES[1] - GROUND_Y).toFixed(1)}) / -way.y);
      // A little soft, or the edges in the picture would be stairs.
      look += share * textureLod(streetPicture, from + on * way, 0.5).rgb;
    }
    return look * (1.0 - 0.75 * joint);
  }`;
