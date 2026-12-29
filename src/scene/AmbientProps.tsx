import { useFrame } from '@react-three/fiber';
import { useLayoutEffect, useMemo, useRef } from 'react';
import { Object3D, type InstancedMesh } from 'three';
import { seated } from '../crowd/living';
import { isClosed } from '../state/simTime';
import { useStationStore } from '../state/StoreProvider';
import { DOWNSTAIRS, drawnOn } from './cutaway';
import type { Level } from './floors';
import { AMBIENT_PROPS, PLATFORM_Y, type AmbientPropId } from './layout';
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

/** Static, non-pickable ambient props (no facility IDs), as far as they are here: one instanced draw per prop. */
export function AmbientProps({ props }: { props: Partial<Record<AmbientPropId, Object3D>> }) {
  return (
    <group name="ambient-props">
      {IDS.map((id) => {
        const root = props[id];
        if (!root) return null;
        return (
          <OnFloor key={id} floors={FLOORS_OF[id]}>
            <PropInstances id={id} root={root} />
          </OnFloor>
        );
      })}
    </group>
  );
}
