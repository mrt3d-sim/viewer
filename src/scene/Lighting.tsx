import { useFrame, useThree } from '@react-three/fiber';
import { useEffect, useMemo, useRef } from 'react';
import {
  BackSide,
  Color,
  MathUtils,
  PMREMGenerator,
  ShaderMaterial,
  SphereGeometry,
  Vector3,
  type DirectionalLight,
  type FogExp2,
  type HemisphereLight,
  type Material,
  type Mesh,
  type MeshStandardMaterial,
  type Object3D,
} from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { dayOfYear } from '../state/simTime';
import { useStationStore } from '../state/StoreProvider';
import { TOKENS } from '../styles/tokens';
import { castBetween } from './castBetween';
import { cutawayActive, outdoorsActive } from './cutaway';
import { getFloor } from './floors';
import { CONCOURSE_Y, PLATFORM_HEIGHT, RAIL_Y, STREET_Y } from './layout';
import { themeMix } from './themeFade';
import { SHADOW_LAYER } from './nearAndFar';
import { MATERIAL_TOKENS } from './Placeholders';
import { shadowWatch } from './shadowWatch';
import { CLOUDS_REPEAT_S, SKY, skyUniforms, withSky } from './skyLook';
import { biasOf, placeSun, setAside, SUN_DISTANCE, SUN_MAPS } from './sunMaps';
import { thrownBy } from './thrown';
import { hazeAt, lightFrom, minuteOf, skyAt, sunAt, type Sky } from './timeOfDay';
import { useReducedMotion } from './useReducedMotion';

/** The one map of the station covers the platform (x ±75, z ±12), in the place of the widest of the sun (DESIGN "Lighting"). */
const SHADOW_EXTENT = 80;
const INDOOR = { position: [8, 30, 6] as const, intensity: 0.8, hemi: 0.3, shadow: { bias: -0.0003, normalBias: 0.02 } };
/** The heights that cast shadows on a floor: one shadow map, so it serves the floor in view, and the other has none. */
const CASTING: Record<'platform' | 'concourse', readonly [low: number, high: number]> = {
  platform: [RAIL_Y - 1, CONCOURSE_Y - 0.1],
  concourse: [PLATFORM_HEIGHT, STREET_Y],
};
/** What moves deeper than that does not have the maps of the sun drawn again, which does not get there. */
const OUTDOORS = [CONCOURSE_Y, Infinity] as const;
/** On the way down to a passage the light from all sides turns from that of the hour into that of the station, between these heights of the eye: the lamps win down there, and nothing jumps at the door of the hall. */
export const DOWN = [STREET_Y - 6, STREET_Y + 0.4] as const;
export const SKY_RADIUS = 1500;
/** Over the street at noon, in the colour of the horizon: it takes 12 % of what is 250 m away and half of what is 600 m away (by eye, `assumption`). */
export const HAZE = 0.00145;
export const ENV_INTENSITY = 1.2;
/** So much light its room throws on level ground, for an intensity of 1; read off pictures (`assumption`). */
const ROOM_LIGHT = 6.2;
/** DESIGN `mat.wall-white`: inside the shell the clear colour reads as wall, not as a dark crack along seams. */
export const INTERIOR_BG = '#EEF0F2';
/**
 * In the cutaway the sky is the backdrop of the UI (decision 138), so in the dark theme it leans toward the page
 * colour (decision 144 "sky tint"); on the street it stays the real sky. Amount `assumption`, by eye.
 */
const DARK_SKY_TINT = 0.6;

const skyVertex = /* glsl */ `
varying vec3 vDir;
void main() {
  vDir = position;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}`;
const skyFragment = /* glsl */ `
${SKY}
uniform vec3 tint;
uniform float tintAmount;
uniform float lift;
varying vec3 vDir;
void main() {
  vec3 way = normalize(vDir);
  if (lift > 0.5) {
    // The cutaway: a plain backdrop. The overview looks down, so its gradient spans the lower half too instead of a flat horizon.
    gl_FragColor = vec4(mix(skyAir(0.5 + 0.5 * way.y), tint, tintAmount), 1.0);
  } else {
    gl_FragColor = vec4(skyLook(way), 1.0);
    // The sun itself, larger than it is, as the air over a city shows it.
    gl_FragColor.rgb += skySunColor * 12.0 * smoothstep(0.99982, 0.99994, dot(way, skySun)) * step(0.0, way.y) * (1.0 - skyCover);
  }
  #include <colorspace_fragment>
  #include <premultiplied_alpha_fragment>
}`;

/** Each baked or glowing material's own value, so dimming scales from it and never compounds. */
const base = new WeakMap<Material, { light: number; glow: number }>();

/** Out-of-hours dimming (research 08 D): lightmaps and emissive strips scaled, no change during service. */
function dimInterior(root: Object3D, factor: number): void {
  root.traverse((o) => {
    if (!(o as Mesh).isMesh) return;
    for (const m of [(o as Mesh).material].flat() as MeshStandardMaterial[]) {
      if (!m.lightMap && !(m.emissiveIntensity > 0 && m.emissive?.getHex())) continue;
      let b = base.get(m);
      if (!b) base.set(m, (b = { light: m.lightMapIntensity, glow: m.emissiveIntensity }));
      if (m.lightMap) m.lightMapIntensity = b.light * factor;
      m.emissiveIntensity = b.glow * factor;
    }
  });
}

/**
 * DESIGN "3D look" Lighting: hemisphere, one directional that shines and throws shadows, procedural PMREM env. Indoors and in the
 * cutaway it is the station light as before. On the street (D1) the directional is the sun, with two finer maps that go with the camera
 * (`sunMaps.ts`), and the hemisphere and a gradient sky dome follow the one simulation clock (decision 111), updated once per simulated minute, not per frame.
 * The cutaway shows the same sky dome around the station (decision 138), tinted toward the dark theme's page colour.
 */
export function Lighting({ phone }: { phone: boolean }) {
  const gl = useThree((s) => s.gl);
  const get = useThree((s) => s.get);
  const store = useStationStore();
  /** One for each map: only the first one shines. */
  const suns = useRef<(DirectionalLight | null)[]>([]);
  const hemi = useRef<HemisphereLight>(null);
  const dome = useRef<Mesh>(null);
  const haze = useRef<FogExp2>(null);
  const applied = useRef({ key: '', dim: 1, sky: null as Sky | null });
  /** Towards the sun. */
  const from = useMemo(() => new Vector3(), []);
  const reduced = useReducedMotion();
  /** The heights whose things throw shadows. */
  const casting = useRef<readonly [low: number, high: number]>(OUTDOORS);
  const sky = useMemo(() => {
    const uniforms = { tint: { value: new Color(TOKENS.dark.bg) }, tintAmount: { value: 0 }, lift: { value: 0 } };
    withSky(uniforms);
    return {
      geometry: new SphereGeometry(SKY_RADIUS, 32, 16),
      material: new ShaderMaterial({
        uniforms,
        vertexShader: skyVertex,
        fragmentShader: skyFragment,
        side: BackSide,
        depthWrite: false,
        fog: false,
      }),
    };
  }, []);
  useEffect(
    () => () => {
      sky.geometry.dispose();
      sky.material.dispose();
    },
    [sky],
  );

  useEffect(() => {
    const pmrem = new PMREMGenerator(gl);
    const room = new RoomEnvironment();
    const env = pmrem.fromScene(room, 0.04).texture;
    room.dispose();
    pmrem.dispose();
    const { scene } = get();
    scene.environment = env;
    scene.environmentIntensity = ENV_INTENSITY;
    return () => {
      scene.environment = null;
      env.dispose();
    };
  }, [gl, get]);

  // The shadow map is kept until the light or something that throws a shadow has changed. Asked when the renderer has worked out
  // every place, in each picture that draws the map.
  useEffect(() => {
    const { scene } = get();
    const changed = shadowWatch();
    scene.onBeforeRender = ({ shadowMap }) => {
      if (shadowMap.autoUpdate && changed(scene, casting.current)) for (const light of suns.current.slice(0, applied.current.sky ? undefined : 1)) light!.shadow.needsUpdate = true;
    };
    return () => {
      scene.onBeforeRender = () => {};
    };
  }, [get]);

  useFrame(({ camera, scene }) => {
    const [light, ...finer] = suns.current;
    const h = hemi.current;
    const d = dome.current;
    const fog = haze.current;
    if (!light || !h || !d || !fog) return;
    const outdoors = outdoorsActive();
    const cutaway = cutawayActive();
    const snapshot = store.getState().station?.snapshot;
    const minute = minuteOf(snapshot?.sim_time);
    const day = snapshot ? dayOfYear(snapshot) : 0;
    fog.density = outdoors && minute !== null ? HAZE * hazeAt(minute, snapshot!.clock.day_type === 'weekend_holiday') : 0;
    if (!reduced.current) skyUniforms.skyTime.value = (performance.now() / 1000) % CLOUDS_REPEAT_S;
    // Decision 138: the overview shows the sky and time of day too; the station inside keeps its own light.
    d.visible = (outdoors || cutaway) && minute !== null;
    if (d.visible) d.position.copy(camera.position);
    // Per frame, but only a uniform: it moves during the 200 ms theme fade and otherwise rests.
    const uniforms = (d.material as ShaderMaterial).uniforms;
    uniforms['tintAmount']!.value = cutaway ? themeMix() * DARK_SKY_TINT : 0;
    uniforms['lift']!.value = cutaway ? 1 : 0;
    const level = getFloor() === 'concourse' ? 'concourse' : 'platform';
    // With its first frame the renderer makes the shadow map and resets the camera of it.
    const key = `${outdoors ? 'street' : level}:${minute ?? ''}:${day}:${light.shadow.map ? '' : 'new'}`;
    if (key !== applied.current.key) {
      const s: Sky | null = minute === null ? null : skyAt(minute);
      const dim = s?.interior ?? 1;
      // Again each simulated minute while dimmed, so meshes loaded since are dimmed too.
      if (dim !== applied.current.dim || dim !== 1) dimInterior(scene, dim);
      const sunny = outdoors ? s : null;
      applied.current = { key, dim, sky: sunny };
      const { shadow } = light;
      const half = sunny ? SUN_MAPS[0].half : SHADOW_EXTENT;
      Object.assign(shadow.camera, { left: -half, right: half, top: half, bottom: -half, far: sunny ? 2 * SUN_DISTANCE : 60 });
      Object.assign(shadow, sunny ? biasOf(half, shadow.mapSize.x) : INDOOR.shadow);
      // On the platform the map lies along the tracks, or the shadow of a train has teeth. The hall is longer than the map: askew that reaches farther.
      const along = !outdoors && level === 'platform';
      shadow.camera.up.set(along ? 1 : 0, along ? 0 : 1, 0);
      if (sunny) {
        from.set(...lightFrom(minute!, day));
        light.color.copy(sunny.sunColor);
        light.intensity = sunny.sunIntensity;
        thrownBy.from.value.copy(from);
        const around = thrownBy.around.value.copy(sunny.hemiSky).multiplyScalar(sunny.hemiIntensity).addScalar(ROOM_LIGHT * ENV_INTENSITY * sunny.env);
        const sun = thrownBy.sun.value.copy(sunny.sunColor).multiplyScalar(sunny.sunIntensity);
        const [r, g, b] = (['r', 'g', 'b'] as const).map((c) => around[c] / (around[c] + sun[c] * from.y)) as [number, number, number];
        thrownBy.shade.value.setRGB(r, g, b);
      } else {
        light.target.position.set(0, 0, 0);
        light.position.set(...INDOOR.position);
        light.color.set(0xffffff);
        light.intensity = INDOOR.intensity;
        finer.forEach((l) => setAside(l!));
        thrownBy.from.value.set(0, 1, 0);
        thrownBy.shade.value.setScalar(1);
      }
      if (s) {
        const { zenith, horizon } = outdoors ? s : s.backdrop;
        skyUniforms.skyZenith.value.copy(zenith);
        skyUniforms.skyHorizon.value.copy(horizon);
        const at = sunAt(minute!, day);
        skyUniforms.skySun.value.set(...at);
        skyUniforms.skySunColor.value.copy(s.sunColor).multiplyScalar(MathUtils.smoothstep(at[1], -0.12, 0.02));
        skyUniforms.skyDay.value = MathUtils.clamp(0.45 * (s.sunIntensity - 0.4), 0, 1);
        fog.color.copy(horizon);
      } else {
        // Without a clock there is no dome, and the streets end in the plain background.
        for (const { value } of [skyUniforms.skyZenith, skyUniforms.skyHorizon]) value.set(INTERIOR_BG);
        skyUniforms.skySunColor.value.setScalar(0);
        skyUniforms.skyDay.value = 0;
      }
      light.target.updateMatrixWorld();
      shadow.camera.updateProjectionMatrix();
      casting.current = outdoors ? OUTDOORS : CASTING[level];
      if (!outdoors) castBetween(light, ...casting.current);
      for (const l of sunny ? suns.current : [light]) l!.shadow.needsUpdate = true;
    }
    if (applied.current.sky) for (const [i, map] of SUN_MAPS.entries()) if (placeSun(suns.current[i]!, map, from, camera)) suns.current[i]!.shadow.needsUpdate = true;
    const { sky: open } = applied.current;
    const above = open ? MathUtils.smoothstep(camera.position.y, ...DOWN) : 0;
    h.color.set(TOKENS.light.bg).lerp(open?.hemiSky ?? h.color, above);
    h.groundColor.set(MATERIAL_TOKENS.floorConcourse.color).lerp(open?.hemiGround ?? h.groundColor, above);
    h.intensity = MathUtils.lerp(INDOOR.hemi, open?.hemiIntensity ?? 0, above);
    scene.environmentIntensity = MathUtils.lerp(1, open?.env ?? 0, above) * ENV_INTENSITY;
  });

  return (
    <>
      {/* There from the first picture on, also where it is 0: coming later it would have every material compiled again. */}
      <fogExp2 ref={haze} attach="fog" args={[0x000000, 0]} />
      <hemisphereLight ref={hemi} args={[TOKENS.light.bg, MATERIAL_TOKENS.floorConcourse.color, INDOOR.hemi]} />
      {SUN_MAPS.map(({ half, size: { [phone ? 1 : 0]: texels }, radius }, i) => (
        <directionalLight
          key={half}
          ref={(light) => void (suns.current[i] = light)}
          position={INDOOR.position}
          intensity={i === 0 ? INDOOR.intensity : 0}
          castShadow
          shadow-autoUpdate={false}
          shadow-mapSize={[texels!, texels!]}
          shadow-radius={radius}
          {...(i === 0 ? {} : { 'shadow-bias': biasOf(half, texels!).bias, 'shadow-normalBias': biasOf(half, texels!).normalBias })}
          shadow-camera-left={-half}
          shadow-camera-right={half}
          shadow-camera-top={half}
          shadow-camera-bottom={-half}
          shadow-camera-near={1}
          shadow-camera-far={2 * SUN_DISTANCE}
          shadow-camera-layers-mask={1 | (1 << SHADOW_LAYER)}
        />
      ))}
      <mesh ref={dome} name="sky" geometry={sky.geometry} material={sky.material} visible={false} frustumCulled={false} renderOrder={-1} raycast={() => {}} />
    </>
  );
}
