import { useEffect, useMemo, useRef, type ReactNode } from 'react';
import type { Group, Mesh, Object3D } from 'three';
import { FACILITY_IDS, type StationFacilityId } from '../assets/anchors';
import type { StationAssets } from '../assets/useStationAssets';
import { Escalators } from './Escalators';
import { Gates } from './Gates';
import {
  BENCHES,
  ESCALATOR_PRIMITIVE_IDS,
  FACILITY_BOXES,
  FACILITY_LAYOUT,
  LIFT_HEIGHT,
  PLATFORM_2_REACH,
  PLATFORM_HALVES,
  STREET_Y,
  type HitBox,
  type Track,
  type Vec3,
} from './layout';
import { Pickable } from './Pickable';
import { pickVolume } from './pickVolume';
import { blockerRoots, OUTLINE_PROXY_LAYER, registerOutline, spareRaycast } from './picking';
import { useShellCutaway } from './cutaway';
import { MATERIAL_TOKENS, PlaceholderShell } from './Placeholders';
import { Psd } from './Psd';
import { OutageMarkers } from '../alerts/OutageMarkers';
import { Crowd } from '../crowd/Crowd';
import { Trains } from '../trains/Trains';

const TRACKS: readonly Track[] = [1, 2];

/** Invisible (material.visible = false: skipped by every render pass, still raycast) pick volume. */
function HitVolume({ centre, children }: { centre: Vec3; children: ReactNode }) {
  return (
    <mesh position={centre} userData={{ pick: true }}>
      {children}
      <meshBasicMaterial visible={false} />
    </mesh>
  );
}

function FacilityVolume({ id }: { id: StationFacilityId }) {
  const geometry = useMemo(() => pickVolume(id), [id]);
  useEffect(() => () => geometry.dispose(), [geometry]);
  return (
    <HitVolume centre={FACILITY_BOXES[id].centre}>
      <primitive object={geometry} attach="geometry" />
    </HitVolume>
  );
}

const noRaycast = (): void => {};

/**
 * Outline-only box for targets without their own visual node (stairs are one merged shell mesh, the platform
 * floor is one mesh for both sides): only on OUTLINE_PROXY_LAYER, so the camera never draws it and the
 * outline mask pass draws it once selected.
 */
function OutlineProxy({ outlineKey, box }: { outlineKey: string; box: HitBox }) {
  const ref = useRef<Mesh>(null);
  useEffect(() => {
    const m = ref.current;
    if (!m) return;
    m.layers.set(OUTLINE_PROXY_LAYER);
    return registerOutline(outlineKey, [m]);
  }, [outlineKey]);
  return (
    <mesh ref={ref} position={box.centre} raycast={noRaycast}>
      <boxGeometry args={box.size} />
      <meshBasicMaterial colorWrite={false} depthWrite={false} />
    </mesh>
  );
}

/** Opaque structure whose meshes block picks behind them. */
function Blocker({ children }: { children: ReactNode }) {
  const ref = useRef<Group>(null);
  useEffect(() => {
    const g = ref.current;
    if (!g) return;
    blockerRoots.add(g);
    return () => {
      blockerRoots.delete(g);
    };
  }, []);
  return (
    <group ref={ref} name="pick-blockers">
      {children}
    </group>
  );
}

function Shell({ shell }: { shell: Object3D | null }) {
  const ref = useRef<Group>(null);
  useShellCutaway(ref, shell);
  return (
    <group ref={ref} name="shell">
      {shell ? <primitive object={shell} /> : <PlaceholderShell />}
    </group>
  );
}

const STAIR_IDS = FACILITY_IDS.filter((id) => FACILITY_LAYOUT[id].kind === 'stair');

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
  const ref = useRef<Group>(null);
  useEffect(() => {
    const g = ref.current;
    return g ? registerOutline('facility:LFT-1', [g]) : undefined;
  }, []);
  const f = FACILITY_LAYOUT['LFT-1'];
  const [x, y, z] = f.position;
  const glass = MATERIAL_TOKENS.glass;
  const steel = MATERIAL_TOKENS.stainless;
  return (
    <group ref={ref} name="lift" position={[x, y, z]}>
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
      <Blocker>
        <Shell shell={assets.shell} />
      </Blocker>
      {assets.signage ? <primitive object={assets.signage} /> : null}
      <Psd panel={props['psd-panel']} />
      <Gates cabinet={props['ticket-gate']} />
      <Escalators prop={props.escalator} anchors={anchors} />
      <Benches bench={props.bench} />
      <Lift />
      <Trains head={props['ratangga-head']} middle={props['ratangga-middle']} />
      <Crowd />
      {/* Above the roof, so it stands in front of the station in the cutaway. */}
      <Blocker>
        <EntranceStubs />
      </Blocker>
      <group name="pick-volumes">
        {FACILITY_IDS.map((id) => (
          <Pickable key={id} target={{ kind: 'facility', id }}>
            <FacilityVolume id={id} />
          </Pickable>
        ))}
        {TRACKS.map((track) => (
          <Pickable key={track} target={{ kind: 'platform', track }}>
            <HitVolume centre={PLATFORM_HALVES[track].centre}>
              <boxGeometry args={PLATFORM_HALVES[track].size} />
            </HitVolume>
            {track === 2 ? (
              <mesh position={PLATFORM_2_REACH.centre} raycast={spareRaycast} userData={{ spare: true }}>
                <boxGeometry args={PLATFORM_2_REACH.size} />
                <meshBasicMaterial visible={false} />
              </mesh>
            ) : null}
          </Pickable>
        ))}
      </group>
      <group name="outline-proxies">
        {STAIR_IDS.map((id) => (
          <OutlineProxy key={id} outlineKey={`facility:${id}`} box={FACILITY_BOXES[id]} />
        ))}
        {TRACKS.map((track) => (
          <OutlineProxy key={track} outlineKey={`platform:${track}`} box={PLATFORM_HALVES[track]} />
        ))}
      </group>
      {/* Last: its effects read the outline roots the siblings above register. */}
      <OutageMarkers />
    </group>
  );
}
