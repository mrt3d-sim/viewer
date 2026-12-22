import { useFrame } from '@react-three/fiber';
import { useLayoutEffect, useMemo, useRef } from 'react';
import { Object3D, type InstancedMesh } from 'three';
import { isClosed } from '../state/simTime';
import { useStationStore } from '../state/StoreProvider';
import { AMBIENT_PROPS, type AmbientPropId } from './layout';
import { meshPart } from './meshPart';

const IDS = Object.keys(AMBIENT_PROPS) as AmbientPropId[];
const noRaycast = (): void => {};

function PropInstances({ id, root }: { id: AmbientPropId; root: Object3D }) {
  const part = useMemo(() => meshPart(root), [root]);
  const placements = AMBIENT_PROPS[id];
  const ref = useRef<InstancedMesh>(null);
  const store = useStationStore();
  useFrame(() => {
    if (id !== 'crowd-wheelchair' || !ref.current) return;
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
        return root ? <PropInstances key={id} id={id} root={root} /> : null;
      })}
    </group>
  );
}
