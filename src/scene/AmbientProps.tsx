import { useFrame } from '@react-three/fiber';
import { useLayoutEffect, useMemo, useRef } from 'react';
import { Matrix4, Object3D, type InstancedMesh } from 'three';
import type { StationAssets } from '../assets/useStationAssets';
import { seated } from '../crowd/living';
import { isClosed } from '../state/simTime';
import { useStationStore } from '../state/StoreProvider';
import { DOWNSTAIRS, drawnOn } from './cutaway';
import type { Level } from './floors';
import { AMBIENT_PROPS, PLATFORM_Y, type AmbientPropId } from './layout';
import { Many, useMany } from './many';
import { meshPart } from './meshPart';
import { OnFloor } from './OnFloor';

const IDS = Object.keys(AMBIENT_PROPS) as AmbientPropId[];
const noRaycast = (): void => {};

const PLATFORM: readonly Level[] = ['platform'];
/** The others stand too far in, or behind a wall. */
const FROM_STREET: ReadonlySet<AmbientPropId> = new Set(['planter', 'crowd-wheelchair']);
const FLOORS_OF = Object.fromEntries(
  IDS.map((id) => [id, AMBIENT_PROPS[id].flatMap((p): readonly Level[] => (p.position[1] === PLATFORM_Y ? PLATFORM : FROM_STREET.has(id) ? DOWNSTAIRS : ['concourse']))]),
) as Record<AmbientPropId, Level[]>;

function PropInstances({ id, root }: { id: AmbientPropId; root: Object3D }) {
  const part = useMemo(() => (id === 'crowd-wheelchair' ? seated(meshPart(root)) : meshPart(root)), [id, root]);
  // Those of the concourse first: a count then leaves out the ones on the platform under it.
  const placements = useMemo(() => [...AMBIENT_PROPS[id]].sort((a, b) => b.position[1] - a.position[1]), [id]);
  const upstairs = placements.filter((p) => p.position[1] !== PLATFORM_Y).length;
  const ref = useRef<InstancedMesh>(null);
  const store = useStationStore();
  useFrame(() => {
    if (!ref.current) return;
    ref.current.count = drawnOn(PLATFORM) ? placements.length : upstairs;
    if (id !== 'crowd-wheelchair') return;
    const snapshot = store.getState().station?.snapshot;
    ref.current.visible = !(snapshot && isClosed(snapshot));
  });
  useLayoutEffect(() => {
    const mesh = ref.current;
    if (!mesh) return;
    const o = new Object3D();
    placements.forEach((p, i) => {
      o.position.set(...p.position);
      o.rotation.set(0, p.yaw, 0);
      o.updateMatrix();
      mesh.setMatrixAt(i, o.matrix.multiply(part.matrix));
    });
    mesh.instanceMatrix.needsUpdate = true;
    mesh.computeBoundingSphere();
  }, [part, placements]);
  return (
    <instancedMesh
      ref={ref}
      name={id}
      args={[part.geometry, part.material, placements.length]}
      raycast={noRaycast}
      castShadow
      receiveShadow
    />
  );
}

/** The ticket machines, once there is a model for close by. */
function TicketMachines({ root, near }: { root: Object3D; near: Object3D }) {
  const machines = useMemo(
    () => [new Many('tvm', root, near, AMBIENT_PROPS.tvm.map(({ position, yaw }) => new Matrix4().makeRotationY(yaw).setPosition(...position)))],
    [root, near],
  );
  useMany(machines);
  return <primitive object={machines[0]!.group} />;
}

/** Static, non-pickable ambient props (no facility IDs), as far as they are here: one instanced draw per prop, two for the ticket machines. */
export function AmbientProps({ props, near }: { props: Partial<Record<AmbientPropId, Object3D>>; near: StationAssets['near'] }) {
  return (
    <group name="ambient-props">
      {IDS.map((id) => {
        const root = props[id];
        if (!root) return null;
        return (
          <OnFloor key={id} floors={FLOORS_OF[id]}>
            {id === 'tvm' && near.tvm ? <TicketMachines root={root} near={near.tvm} /> : <PropInstances id={id} root={root} />}
          </OnFloor>
        );
      })}
    </group>
  );
}
