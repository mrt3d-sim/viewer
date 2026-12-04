import { useThree } from '@react-three/fiber';
import { useEffect } from 'react';
import { PMREMGenerator } from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { TOKENS } from '../styles/tokens';
import { MATERIAL_TOKENS } from './Placeholders';

/** Shadow light covers the platform (x ±75, z ±12) with a 2048 map (DESIGN "Lighting"). */
const SHADOW_EXTENT = 80;

/**
 * DESIGN "3D look" Lighting: hemisphere, one shadow-casting directional, procedural PMREM env.
 * The baked shell gets its diffuse light from the lightmap (applyLightmaps), so the hemisphere is
 * halved from DESIGN's 0.6 (assets README) and the env, which the props' stainless relies on, is raised (V3).
 */
export function Lighting() {
  const gl = useThree((s) => s.gl);
  const get = useThree((s) => s.get);

  useEffect(() => {
    const pmrem = new PMREMGenerator(gl);
    const room = new RoomEnvironment();
    const env = pmrem.fromScene(room, 0.04).texture;
    room.dispose();
    pmrem.dispose();
    const { scene } = get();
    scene.environment = env;
    scene.environmentIntensity = 1.2;
    return () => {
      scene.environment = null;
      env.dispose();
    };
  }, [gl, get]);

  return (
    <>
      <hemisphereLight args={[TOKENS['color-text'], MATERIAL_TOKENS.floorConcourse.color, 0.3]} />
      <directionalLight
        position={[8, 30, 6]}
        intensity={0.8}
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
    </>
  );
}
