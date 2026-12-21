import { useEffect, useMemo, useRef, type ReactNode } from 'react';
import type { Group, Mesh, Object3D } from 'three';
import { FACILITY_IDS, type Anchors, type StationFacilityId } from '../assets/anchors';
import type { StationAssets } from '../assets/useStationAssets';
import { AmbientProps } from './AmbientProps';
import { Escalators } from './Escalators';
import { Gates } from './Gates';
import { Mirrors } from './Mirrors';
import {
  FACILITY_BOXES,
  FACILITY_LAYOUT,
  PLATFORM_Y,
  PLATFORM_HALVES,
  type Track,
  type Vec3,
} from './layout';
import { HitVolume } from './HitVolume';
import { Pickable } from './Pickable';
import { PlatformVolumes } from './PlatformVolumes';
import { PickGeometry } from './PickGeometry';
import { blockerRoots, OUTLINE_PROXY_LAYER, registerOutline } from './picking';
import { useShellCutaway } from './cutaway';
import { PlaceholderShell } from './Placeholders';
import { Psd } from './Psd';
import { OutageMarkers } from '../alerts/OutageMarkers';
import { Crowd } from '../crowd/Crowd';
import { Trains } from '../trains/Trains';

const TRACKS: readonly Track[] = [1, 2];

function FacilityVolume({ id }: { id: StationFacilityId }) {
  return (
    <HitVolume centre={FACILITY_BOXES[id].centre}>
      <PickGeometry id={id} />
    </HitVolume>
  );
}

const noRaycast = (): void => {};

/**
 * Outline-only shape for targets without their own visual node (stairs are one merged shell mesh, the platform
 * floor is one mesh for both sides): only on OUTLINE_PROXY_LAYER, so the camera never draws it and the
 * outline mask pass draws it once selected.
 */
function OutlineProxy({ outlineKey, centre, children }: { outlineKey: string; centre: Vec3; children: ReactNode }) {
  const ref = useRef<Mesh>(null);
  useEffect(() => {
    const m = ref.current;
    if (!m) return;
    m.layers.set(OUTLINE_PROXY_LAYER);
    return registerOutline(outlineKey, [m]);
  }, [outlineKey]);
  return (
    <mesh ref={ref} position={centre} raycast={noRaycast}>
      {children}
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

function Shell({ shell, lit }: { shell: Object3D | null; lit: boolean }) {
  const ref = useRef<Group>(null);
  useShellCutaway(ref, shell, lit);
  return (
    <group ref={ref} name="shell">
      {shell ? <primitive object={shell} /> : <PlaceholderShell />}
    </group>
  );
}

const STAIR_IDS = FACILITY_IDS.filter((id) => FACILITY_LAYOUT[id].kind === 'stair');

const LIFT_IDS = FACILITY_IDS.filter((id) => FACILITY_LAYOUT[id].kind === 'lift');

/**
 * Lift props at their anchors (door side +Z, turned by the anchor): `lift` at LFT-1 from the platform, `lift-street` at
 * LFT-2 and LFT-3 from the concourse. Clones share geometry and materials with the prototype.
 */
function Lifts({ platform, street, anchors }: { platform: Object3D; street: Object3D; anchors: Anchors }) {
  const placed = useMemo(
    () =>
      LIFT_IDS.flatMap((id) => {
        const anchor = anchors.get(id);
        if (!anchor) return [];
        const object = (FACILITY_LAYOUT[id].position[1] === PLATFORM_Y ? platform : street).clone(true);
        object.applyMatrix4(anchor);
        return [{ id, object }];
      }),
    [platform, street, anchors],
  );
  useEffect(() => {
    const offs = placed.map(({ id, object }) => registerOutline(`facility:${id}`, [object]));
    return () => offs.forEach((off) => off());
  }, [placed]);
  return (
    <group name="lifts">
      {placed.map(({ id, object }) => (
        <primitive key={id} object={object} />
      ))}
    </group>
  );
}

export function StationModel({ assets }: { assets: StationAssets }) {
  const { props, anchors } = assets;
  return (
    <group name="station">
      <Blocker>
        <Shell shell={assets.shell} lit={assets.lit} />
      </Blocker>
      {assets.shell ? <Mirrors shell={assets.shell} whole={assets.whole} /> : null}
      {assets.signage ? <primitive object={assets.signage} /> : null}
      <Psd panel={props['psd-panel']} />
      <Gates cabinet={props['ticket-gate']} wide={props['ticket-gate-wide']} />
      <Escalators platform={props.escalator} concourse={props['escalator-concourse']} anchors={anchors} />
      <Lifts platform={props.lift} street={props['lift-street']} anchors={anchors} />
      <Trains head={props['ratangga-head']} middle={props['ratangga-middle']} />
      <AmbientProps props={props} />
      {/* The key: figures from close by replace those that stood in for them. */}
      {assets.crowd ? <Crowd key={String(assets.whole)} figures={assets.crowd} /> : null}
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
          <OutlineProxy key={id} outlineKey={`facility:${id}`} centre={FACILITY_BOXES[id].centre}>
            <PickGeometry id={id} />
          </OutlineProxy>
        ))}
        {TRACKS.map((track) => (
          <OutlineProxy key={track} outlineKey={`platform:${track}`} centre={PLATFORM_HALVES[track].centre}>
            <boxGeometry args={PLATFORM_HALVES[track].size} />
          </OutlineProxy>
        ))}
      </group>
      {/* Last: its effects read the outline roots the siblings above register. */}
      <OutageMarkers />
    </group>
  );
}
