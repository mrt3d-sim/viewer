import { useMemo } from 'react';
import type { Object3D } from 'three';
import { FACILITY_IDS } from '../assets/anchors';
import type { StationAssets } from '../assets/useStationAssets';
import { Escalators } from './Escalators';
import { Gates } from './Gates';
import {
  BENCHES,
  ESCALATOR_PRIMITIVE_IDS,
  FACILITY_BOXES,
  FACILITY_LAYOUT,
  LIFT_HEIGHT,
  PLATFORM_HALVES,
  STREET_Y,
  type HitBox,
  type Track,
} from './layout';
import { Pickable } from './Pickable';
import { MATERIAL_TOKENS, PlaceholderShell } from './Placeholders';
import { Psd } from './Psd';
import { Crowd } from '../crowd/Crowd';
import { Trains } from '../trains/Trains';

const TRACKS: readonly Track[] = [1, 2];

/**
 * Pick volume that writes neither colour nor depth: invisible in the scene but still raycast, and
 * drawn by the outline mask pass (a material with visible = false would be skipped there).
 */
function HitVolume({ box }: { box: HitBox }) {
  return (
    <mesh position={box.centre}>
      <boxGeometry args={box.size} />
      <meshBasicMaterial colorWrite={false} depthWrite={false} />
    </mesh>
  );
}

function Benches({ bench }: { bench: Object3D }) {
  const clones = useMemo(
    () =>
      BENCHES.map((b) => {
        const c = bench.clone(true);
        c.position.set(...b.position);
        c.rotation.y = b.yaw;
        return c;
      }),
    [bench],
  );
  return (
    <group name="benches">
      {clones.map((c, i) => (
        <primitive key={i} object={c} />
      ))}
    </group>
  );
}

/** Glass lift shaft at LFT-1, platform to concourse (no prop exists; constraints). */
function Lift() {
  const f = FACILITY_LAYOUT['LFT-1'];
  const [x, y, z] = f.position;
  const glass = MATERIAL_TOKENS.glass;
  const steel = MATERIAL_TOKENS.stainless;
  return (
    <group name="lift" position={[x, y, z]}>
      <mesh position={[0, LIFT_HEIGHT / 2, 0]}>
        <boxGeometry args={[f.length, LIFT_HEIGHT, f.width]} />
        <meshStandardMaterial color={glass.color} roughness={glass.roughness} transparent opacity={glass.opacity} depthWrite={false} />
      </mesh>
      <mesh position={[0, 1.2, 0]} castShadow>
        <boxGeometry args={[f.length - 0.3, 2.4, f.width - 0.3]} />
        <meshStandardMaterial color={steel.color} metalness={steel.metalness} roughness={steel.roughness} />
      </mesh>
    </group>
  );
}

/** Entrance stub: street-level plate and canopy over each ESC-C pair's upper (+X) end. */
function EntranceStubs() {
  const steel = MATERIAL_TOKENS.stainless;
  const stubs = useMemo(() => {
    const xs = new Set(ESCALATOR_PRIMITIVE_IDS.map((id) => FACILITY_LAYOUT[id].position[0]));
    return [...xs].map((x) => x + FACILITY_LAYOUT['ESC-C1'].length / 2);
  }, []);
  return (
    <group name="entrance-stubs">
      {stubs.map((x) => (
        <group key={x} position={[x + 2, STREET_Y, 0]}>
          <mesh position={[0, -0.15, 0]} receiveShadow>
            <boxGeometry args={[6, 0.3, 9]} />
            <meshStandardMaterial color="#8A8D92" roughness={0.8} />
          </mesh>
          <mesh position={[0, 3.2, 0]} castShadow>
            <boxGeometry args={[7, 0.3, 10]} />
            <meshStandardMaterial color={steel.color} metalness={steel.metalness} roughness={steel.roughness} />
          </mesh>
          {[-1, 1].flatMap((sx) =>
            [-1, 1].map((sz) => (
              <mesh key={`${sx}${sz}`} position={[sx * 3.2, 1.55, sz * 4.7]}>
                <boxGeometry args={[0.2, 3.1, 0.2]} />
                <meshStandardMaterial color={steel.color} metalness={steel.metalness} roughness={steel.roughness} />
              </mesh>
            )),
          )}
        </group>
      ))}
    </group>
  );
}

export function StationModel({ assets }: { assets: StationAssets }) {
  const { props, anchors } = assets;
  return (
    <group name="station">
      {assets.shell ? <primitive object={assets.shell} /> : <PlaceholderShell />}
      {assets.signage ? <primitive object={assets.signage} /> : null}
      <Psd panel={props['psd-panel']} />
      <Gates cabinet={props['ticket-gate']} />
      <Escalators prop={props.escalator} anchors={anchors} />
      <Benches bench={props.bench} />
      <Lift />
      <Trains head={props['ratangga-head']} middle={props['ratangga-middle']} />
      <Crowd />
      <EntranceStubs />
      <group name="pick-volumes">
        {FACILITY_IDS.map((id) => (
          <Pickable key={id} target={{ kind: 'facility', id }}>
            <HitVolume box={FACILITY_BOXES[id]} />
          </Pickable>
        ))}
        {TRACKS.map((track) => (
          <Pickable key={track} target={{ kind: 'platform', track }}>
            <HitVolume box={PLATFORM_HALVES[track]} />
          </Pickable>
        ))}
      </group>
    </group>
  );
}
