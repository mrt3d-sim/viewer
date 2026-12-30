import { useFrame } from '@react-three/fiber';
import { useEffect, useMemo, useRef, type ReactNode } from 'react';
import { Box3, type Group, type Mesh, type Object3D } from 'three';
import { FACILITY_IDS, type Anchors, type StationFacilityId } from '../assets/anchors';
import type { StationAssets } from '../assets/useStationAssets';
import { AmbientProps } from './AmbientProps';
import { PlainGates } from './BusGates';
import { ColumnHeads } from './ColumnHeads';
import { Escalators } from './Escalators';
import { FloorMirror } from './FloorMirror';
import { FootShades } from './FootShades';
import { Gates } from './Gates';
import { Ground } from './Ground';
import {
  CONCOURSE_Y,
  FACILITY_BOXES,
  FACILITY_LAYOUT,
  flightFoot,
  PLATFORM_Y,
  PLATFORM_HALVES,
  type Track,
  type Vec3,
} from './layout';
import { HitVolume } from './HitVolume';
import { OnFloor } from './OnFloor';
import { Pickable } from './Pickable';
import { PlatformVolumes } from './PlatformVolumes';
import { PickGeometry } from './PickGeometry';
import { blockerRoots, OUTLINE_PROXY_LAYER, registerOutline } from './picking';
import { DOWNSTAIRS, drawnOn, useShellCutaway } from './cutaway';
import { floorsOf, type Level } from './floors';
import { standing, useNearAndFar } from './nearAndFar';
import { PlaceholderShell } from './Placeholders';
import { Psd } from './Psd';
import { SecurityChecks } from './SecurityChecks';
import { SortedBins } from './SortedBins';
import { OutageMarkers } from '../alerts/OutageMarkers';
import { Crowd } from '../crowd/Crowd';
import { Trains } from '../trains/Trains';

const TRACKS: readonly Track[] = [1, 2];

function FacilityVolume({ id }: { id: StationFacilityId }) {
  return (
    <HitVolume centre={FACILITY_BOXES[id].centre} foot={flightFoot(id)}>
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
      {shell ? <ColumnHeads shell={shell} lit={lit} /> : null}
      <Ground />
    </group>
  );
}

const STAIR_IDS = FACILITY_IDS.filter((id) => FACILITY_LAYOUT[id].kind === 'stair');

const LIFT_IDS = FACILITY_IDS.filter((id) => FACILITY_LAYOUT[id].kind === 'lift');

const liftsAt = (platform: Object3D, street: Object3D, anchors: Anchors) =>
  LIFT_IDS.flatMap((id) => {
    const anchor = anchors.get(id);
    if (!anchor) return [];
    const object = (FACILITY_LAYOUT[id].position[1] === PLATFORM_Y ? platform : street).clone(true);
    object.applyMatrix4(anchor);
    return [{ id, object }];
  });

/** `near…`: the models for close by, once they are here. */
interface LiftsProps {
  platform: Object3D;
  street: Object3D;
  nearPlatform?: Object3D | undefined;
  nearStreet?: Object3D | undefined;
  anchors: Anchors;
}

/**
 * Lift props at their anchors (door side +Z, turned by the anchor): `lift` at LFT-1 from the platform, `lift-street` at
 * LFT-2 and LFT-3 from the concourse. Clones share geometry and materials with the prototype.
 */
function Lifts({ platform, street, nearPlatform, nearStreet, anchors }: LiftsProps) {
  const far = useMemo(() => liftsAt(platform, street, anchors), [platform, street, anchors]);
  const near = useMemo(() => (nearPlatform && nearStreet ? liftsAt(nearPlatform, nearStreet, anchors) : []), [nearPlatform, nearStreet, anchors]);
  const placed = useMemo(() => far.map(({ id, object }, i) => ({ id, models: near[i] ? [object, near[i].object] : [object] })), [far, near]);
  useEffect(() => {
    const offs = placed.map(({ id, models }) => registerOutline(`facility:${id}`, models));
    return () => offs.forEach((off) => off());
  }, [placed]);
  const pairs = useMemo(() => near.map(({ object }, i) => standing(far[i]!.object, object)), [far, near]);
  useNearAndFar('lift', pairs);
  return (
    <group name="lifts">
      {placed.map(({ id, models }) => (
        <OnFloor key={id} floors={floorsOf({ kind: 'facility', id })}>
          {models.map((object) => (
            <primitive key={object.uuid} object={object} />
          ))}
        </OnFloor>
      ))}
    </group>
  );
}

const PLATFORM: readonly Level[] = ['platform'];
const CONCOURSE: readonly Level[] = ['concourse'];

interface Sign {
  mesh: Object3D;
  floors: readonly Level[];
}

function showSign({ mesh, floors }: Sign): void {
  mesh.visible = drawnOn(floors);
}

/** Each sign goes with its floor. */
function Signage({ signage }: { signage: Object3D }) {
  const signs = useRef<Sign[]>([]);
  useEffect(() => {
    const box = new Box3();
    signs.current = signage
      .getObjectsByProperty('isMesh', true)
      .map((mesh) => ({ mesh, floors: box.setFromObject(mesh).min.y < CONCOURSE_Y ? PLATFORM : CONCOURSE }));
  }, [signage]);
  useFrame(() => {
    signs.current.forEach(showSign);
  });
  return <primitive object={signage} />;
}

/** `covered`: the loading screen lies over it. */
export function StationModel({ assets, covered }: { assets: StationAssets; covered: boolean }) {
  const { props, near, anchors } = assets;
  const gates = { cabinet: props['ticket-gate'], wide: props['ticket-gate-wide'], nearCabinet: near['ticket-gate'], nearWide: near['ticket-gate-wide'] };
  return (
    <group name="station">
      <Blocker>
        <Shell shell={assets.shell} lit={assets.lit} />
      </Blocker>
      {assets.shell && assets.lit && !covered ? <FloorMirror shell={assets.shell} /> : null}
      <FootShades />
      {assets.signage ? <Signage signage={assets.signage} /> : null}
      <OnFloor floors={PLATFORM}>
        <Psd panel={props['psd-panel']} near={near['psd-panel']} />
      </OnFloor>
      <OnFloor floors={CONCOURSE}>
        <Gates {...gates} />
        <Blocker>
          <SecurityChecks cabinet={props['ticket-gate']} covered={covered} />
          {/* With the furniture, after the first picture. */}
          {props['waste-bin'] ? <SortedBins cabinet={props['ticket-gate']} /> : null}
        </Blocker>
      </OnFloor>
      <OnFloor floors={DOWNSTAIRS}>
        <Blocker>
          <PlainGates {...gates} />
        </Blocker>
      </OnFloor>
      <Escalators platform={props.escalator} concourse={props['escalator-concourse']} anchors={anchors} />
      <Lifts platform={props.lift} street={props['lift-street']} nearPlatform={near.lift} nearStreet={near['lift-street']} anchors={anchors} />
      <Trains head={props['ratangga-head']} middle={props['ratangga-middle']} nearHead={near['ratangga-head']} nearMiddle={near['ratangga-middle']} />
      <AmbientProps props={props} near={near} />
      {assets.crowd ? <Crowd figures={assets.crowd} covered={covered} /> : null}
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
      <OutageMarkers models={near} />
    </group>
  );
}
