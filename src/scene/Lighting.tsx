import { useFrame, useThree } from '@react-three/fiber';
import { useEffect, useMemo, useRef } from 'react';
import {
  BackSide,
  Color,
  PMREMGenerator,
  ShaderMaterial,
  SphereGeometry,
  type DirectionalLight,
  type HemisphereLight,
  type Material,
  type Mesh,
  type MeshStandardMaterial,
  type Object3D,
} from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { useStationStore } from '../state/StoreProvider';
import { TOKENS } from '../styles/tokens';
import { outdoorsActive } from './cutaway';
import { MATERIAL_TOKENS } from './Placeholders';
import { minuteOf, skyAt, type Sky } from './timeOfDay';

/** Shadow light covers the platform (x ±75, z ±12) with a 2048 map (DESIGN "Lighting"). */
const SHADOW_EXTENT = 80;
const INDOOR = { position: [8, 30, 6] as const, intensity: 0.8, hemi: 0.3 };
/** Outdoors the same shadow light is the sun, its 2048 map centred on the nearer entrance (research 08 D, decision 78). */
const ENTRANCE_CENTRES = { a: [-222, 18, 22], b: [48, 18, 40] } as const;
const SUN_DISTANCE = 120;
const SKY_RADIUS = 1500;
const ENV_INTENSITY = 1.2;

const skyVertex = /* glsl */ `
varying vec3 vDir;
void main() {
  vDir = normalize(position);
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}`;
const skyFragment = /* glsl */ `
uniform vec3 zenith;
uniform vec3 horizon;
varying vec3 vDir;
void main() {
  float h = clamp(vDir.y, 0.0, 1.0);
  gl_FragColor = vec4(mix(horizon, zenith, pow(h, 0.4)), 1.0);
  #include <colorspace_fragment>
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
 * DESIGN "3D look" Lighting: hemisphere, one shadow-casting directional, procedural PMREM env. Indoors and in the
 * cutaway it is the station light as before. On the street (D1) the directional is the sun and the hemisphere and a
 * gradient sky dome follow the one simulation clock (decision 111), updated once per simulated minute, not per frame.
 */
export function Lighting() {
  const gl = useThree((s) => s.gl);
  const get = useThree((s) => s.get);
  const store = useStationStore();
  const sun = useRef<DirectionalLight>(null);
  const hemi = useRef<HemisphereLight>(null);
  const dome = useRef<Mesh>(null);
  const applied = useRef({ key: '', dim: 1 });
  const sky = useMemo(
    () => ({
      geometry: new SphereGeometry(SKY_RADIUS, 32, 16),
      material: new ShaderMaterial({
        uniforms: { zenith: { value: new Color() }, horizon: { value: new Color() } },
        vertexShader: skyVertex,
        fragmentShader: skyFragment,
        side: BackSide,
        depthWrite: false,
        fog: false,
      }),
    }),
    [],
  );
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

  useFrame(({ camera, scene }) => {
    const light = sun.current;
    const h = hemi.current;
    const d = dome.current;
    if (!light || !h || !d) return;
    const outdoors = outdoorsActive();
    const minute = minuteOf(store.getState().station?.snapshot.sim_time);
    const entrance = camera.position.x < -80 ? 'a' : 'b';
    d.visible = outdoors;
    if (outdoors) d.position.copy(camera.position);
    const key = `${outdoors ? entrance : 'in'}:${minute ?? ''}`;
    if (key === applied.current.key) return;
    applied.current.key = key;
    const s: Sky | null = minute === null ? null : skyAt(minute);
    const dim = s?.interior ?? 1;
    // Again each simulated minute while dimmed, so meshes loaded since are dimmed too.
    if (dim !== applied.current.dim || dim !== 1) {
      applied.current.dim = dim;
      dimInterior(scene, dim);
    }
    if (outdoors && s) {
      const c = ENTRANCE_CENTRES[entrance];
      light.target.position.set(c[0], c[1], c[2]);
      light.position.set(c[0] + s.sunDir[0] * SUN_DISTANCE, c[1] + s.sunDir[1] * SUN_DISTANCE, c[2] + s.sunDir[2] * SUN_DISTANCE);
      light.color.copy(s.sunColor);
      light.intensity = s.sunIntensity;
      light.shadow.camera.far = SUN_DISTANCE * 2;
      h.color.copy(s.hemiSky);
      h.groundColor.copy(s.hemiGround);
      h.intensity = s.hemiIntensity;
      scene.environmentIntensity = s.env * ENV_INTENSITY;
      sky.material.uniforms['zenith']!.value.copy(s.zenith);
      sky.material.uniforms['horizon']!.value.copy(s.horizon);
    } else {
      light.target.position.set(0, 0, 0);
      light.position.set(...INDOOR.position);
      light.color.set(0xffffff);
      light.intensity = INDOOR.intensity;
      light.shadow.camera.far = 60;
      h.color.set(TOKENS.light.bg);
      h.groundColor.set(MATERIAL_TOKENS.floorConcourse.color);
      h.intensity = INDOOR.hemi;
      scene.environmentIntensity = ENV_INTENSITY;
    }
    light.target.updateMatrixWorld();
    light.shadow.camera.updateProjectionMatrix();
  });

  return (
    <>
      <hemisphereLight ref={hemi} args={[TOKENS.light.bg, MATERIAL_TOKENS.floorConcourse.color, INDOOR.hemi]} />
      <directionalLight
        ref={sun}
        position={INDOOR.position}
        intensity={INDOOR.intensity}
        castShadow
        shadow-mapSize={[2048, 2048]}
        shadow-bias={-0.0005}
        shadow-normalBias={0.02}
        shadow-camera-left={-SHADOW_EXTENT}
        shadow-camera-right={SHADOW_EXTENT}
        shadow-camera-top={SHADOW_EXTENT}
        shadow-camera-bottom={-SHADOW_EXTENT}
        shadow-camera-near={1}
        shadow-camera-far={60}
      />
      <mesh ref={dome} geometry={sky.geometry} material={sky.material} visible={false} frustumCulled={false} renderOrder={-1} raycast={() => {}} />
    </>
  );
}
