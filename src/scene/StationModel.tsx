import { useEffect, useMemo, useRef, type ReactNode } from 'react';
import type { Group, Mesh, Object3D } from 'three';
import { FACILITY_IDS, STREET_LIFT_IDS, type AnchorId, type Anchors, type StationFacilityId } from '../assets/anchors';
import type { StationAssets } from '../assets/useStationAssets';
import { AmbientProps } from './AmbientProps';
import { Escalators } from './Escalators';
import { Gates } from './Gates';
import { Mirrors } from './Mirrors';
import {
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

/** One clone of `prop` per anchor present (clones share geometry and materials with the prototype). */
function useAnchored(prop: Object3D, anchors: Anchors, ids: readonly AnchorId[]): Object3D[] {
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

/** Lift prop at LFT-1 (door side +Z, turned by the anchor) and lift-street at the LIFT-STREET-* anchors (not pickable). */
function Lift({ prop, street, anchors }: { prop: Object3D; street: Object3D; anchors: Anchors }) {
  const placed = useAnchored(prop, anchors, LIFT_IDS);
  const streetLifts = useAnchored(street, anchors, STREET_LIFT_IDS);
  useEffect(() => registerOutline('facility:LFT-1', placed), [placed]);
  return (
    <group name="lift">
      {[...placed, ...streetLifts].map((o, i) => (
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
      {assets.shell ? <Mirrors shell={assets.shell} /> : null}
      {assets.signage ? <primitive object={assets.signage} /> : null}
      <Psd panel={props['psd-panel']} />
      <Gates cabinet={props['ticket-gate']} wide={props['ticket-gate-wide']} />
      <Escalators platform={props.escalator} concourse={props['escalator-concourse']} anchors={anchors} />
      <Lift prop={props.lift} street={props['lift-street']} anchors={anchors} />
      <Trains head={props['ratangga-head']} middle={props['ratangga-middle']} />
      <AmbientProps props={props} />
      <Crowd figures={assets.crowd} />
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
