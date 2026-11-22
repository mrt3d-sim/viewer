import { useEffect, useMemo } from 'react';
import type { Object3D } from 'three';
import type { Anchors } from '../assets/anchors';
import { disposeObject } from '../assets/useStationAssets';
import type { StationFacilityId as FacilityId } from '../assets/facilityIds';
import { CONCOURSE_Y, ESCALATOR_PRIMITIVE_IDS, ESCALATOR_PROP_IDS, STREET_Y } from './layout';
import { registerOutline } from './picking';
import { slopedEscalator } from './Placeholders';

/** Facility id → `escalator-steps` node (ESC-P1..P4 prop and ESC-C1..C4 primitives), for Task 9. */
export const escalatorSteps = new Map<FacilityId, Object3D>();

/**
 * Escalator prop at the ESC-P1..P4 anchors (anchor transform; front +Z, lower landing −X).
 * ESC-C1..C4 (5.5 m rise, no prop) are sloped primitives rising toward +X from the concourse.
 */
export function Escalators({ prop, anchors }: { prop: Object3D; anchors: Anchors }) {
  const placed = useMemo(() => {
    const out: { id: FacilityId; object: Object3D }[] = [];
    for (const id of ESCALATOR_PROP_IDS) {
      const anchor = anchors.get(id);
      if (!anchor) continue;
      const c = prop.clone(true);
      c.applyMatrix4(anchor);
      out.push({ id, object: c });
    }
    return out;
  }, [prop, anchors]);

  const primitives = useMemo(() => {
    const out: { id: FacilityId; object: Object3D }[] = [];
    for (const id of ESCALATOR_PRIMITIVE_IDS) {
      const anchor = anchors.get(id);
      if (!anchor) continue;
      const e = slopedEscalator(id, STREET_Y - CONCOURSE_Y);
      e.applyMatrix4(anchor);
      out.push({ id, object: e });
    }
    return out;
  }, [anchors]);

  useEffect(() => () => primitives.forEach((p) => disposeObject(p.object)), [primitives]);

  useEffect(() => {
    const offs = [...placed, ...primitives].map(({ id, object }) => registerOutline(`facility:${id}`, [object]));
    return () => offs.forEach((off) => off());
  }, [placed, primitives]);

  useEffect(() => {
    const all = [...placed, ...primitives];
    for (const { id, object } of all) {
      const steps = object.getObjectByName('escalator-steps');
      if (steps) escalatorSteps.set(id, steps);
    }
    return () => {
      for (const { id } of all) escalatorSteps.delete(id);
    };
  }, [placed, primitives]);

  return (
    <group name="escalators">
      {[...placed, ...primitives].map(({ id, object }) => (
        <primitive key={id} object={object} />
      ))}
    </group>
  );
}
