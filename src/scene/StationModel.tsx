import { useEffect, useMemo, useRef, type ReactNode } from 'react';
import type { Group, Mesh, Object3D } from 'three';
import { ENTRANCE_IDS, FACILITY_IDS, type Anchors, type EntranceId, type StationFacilityId } from '../assets/anchors';
import type { FacilityId } from '../contracts/types';
import type { StationAssets } from '../assets/useStationAssets';
import { AmbientProps } from './AmbientProps';
import { Escalators } from './Escalators';
import { Gates } from './Gates';
import {
  BENCHES,
  FACILITY_BOXES,
  FACILITY_LAYOUT,
  PLATFORM_HALVES,
  type HitBox,
  type Track,
} from './layout';
import { HitVolume } from './HitVolume';
import { Pickable } from './Pickable';
import { PlatformVolumes } from './PlatformVolumes';
import { pickVolume } from './pickVolume';
import { blockerRoots, OUTLINE_PROXY_LAYER, registerOutline } from './picking';
import { useShellCutaway } from './cutaway';
import { PlaceholderShell } from './Placeholders';
import { Psd } from './Psd';
import { OutageMarkers } from '../alerts/OutageMarkers';
import { Crowd } from '../crowd/Crowd';
import { Trains } from '../trains/Trains';

const TRACKS: readonly Track[] = [1, 2];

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

/** One clone of `prop` per anchor present (clones share geometry and materials with the prototype). */
function useAnchored(prop: Object3D, anchors: Anchors, ids: readonly (FacilityId | EntranceId)[]): Object3D[] {
  return useMemo(
    () =>
      ids.flatMap((id) => {
        const anchor = anchors.get(id);
        if (!anchor) return [];
        const c = prop.clone(true);
        c.applyMatrix4(anchor);
        return [c];
      }),
    [prop, anchors, ids],
  );
}

const LIFT_IDS = ['LFT-1'] as const;

/** Lift prop at LFT-1 (door side +Z, turned by the anchor). */
function Lift({ prop, anchors }: { prop: Object3D; anchors: Anchors }) {
  const placed = useAnchored(prop, anchors, LIFT_IDS);
  useEffect(() => registerOutline('facility:LFT-1', placed), [placed]);
  return (
    <group name="lift">
      {placed.map((o, i) => (
        <primitive key={i} object={o} />
      ))}
    </group>
  );
}

/** Entrance-stub prop at the street entrance anchors ENT-1/ENT-2, over each ESC-C pair. */
function EntranceStubs({ prop, anchors }: { prop: Object3D; anchors: Anchors }) {
  const placed = useAnchored(prop, anchors, ENTRANCE_IDS);
  return (
    <group name="entrance-stubs">
      {placed.map((o, i) => (
        <primitive key={i} object={o} />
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
      <Escalators platform={props.escalator} concourse={props['escalator-concourse']} anchors={anchors} />
      <Benches bench={props.bench} />
      <Lift prop={props.lift} anchors={anchors} />
      <Trains head={props['ratangga-head']} middle={props['ratangga-middle']} />
      <AmbientProps props={props} />
      <Crowd figures={assets.crowd} />
      {/* Above the roof, so it stands in front of the station in the cutaway. */}
      <Blocker>
        <EntranceStubs prop={props['entrance-stub']} anchors={anchors} />
      </Blocker>
      <group name="pick-volumes">
        {FACILITY_IDS.map((id) => (
          <Pickable key={id} target={{ kind: 'facility', id }}>
            <FacilityVolume id={id} />
          </Pickable>
        ))}
        <PlatformVolumes />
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
