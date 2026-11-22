import { useFrame } from '@react-three/fiber';
import { useEffect, useMemo, useRef } from 'react';
import type { Mesh, Object3D } from 'three';
import { outOfService } from '../alerts/outages';
import type { Anchors } from '../assets/anchors';
import { disposeObject } from '../assets/useStationAssets';
import type { StationFacilityId as FacilityId } from '../assets/facilityIds';
import { useStationStore } from '../state/StoreProvider';
import { CONCOURSE_Y, ESCALATOR_PRIMITIVE_IDS, ESCALATOR_PROP_IDS, STREET_Y } from './layout';
import { registerOutline } from './picking';
import { slopedEscalator } from './Placeholders';
import { advanceSteps, makeMovingSteps, restoreSteps, updateStepsAxis, type MovingSteps } from './stepsMaterial';
import { useReducedMotion } from './useReducedMotion';

/** Facility id → `escalator-steps` node (ESC-P1..P4 prop and ESC-C1..C4 primitives). */
export const escalatorSteps = new Map<FacilityId, Object3D>();

/**
 * Escalator prop at the ESC-P1..P4 anchors (anchor transform; front +Z, lower landing −X).
 * ESC-C1..C4 (5.5 m rise, no prop) are sloped primitives rising toward +X from the concourse.
 * Steps scroll only while in service (VIEW-09) and never under reduced motion (DESIGN exempts trains only).
 */
export function Escalators({ prop, anchors }: { prop: Object3D; anchors: Anchors }) {
  const store = useStationStore();
  const reduced = useReducedMotion();
  const moving = useRef<{ id: FacilityId; steps: MovingSteps }[]>([]);
  const outages = useRef({ version: -1, ids: new Set<string>() });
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

  // Declared before the disposal effect: its cleanup must put the original materials back first.
  useEffect(() => {
    const list: { id: FacilityId; steps: MovingSteps }[] = [];
    for (const { id, object } of [...placed, ...primitives]) {
      object.getObjectByName('escalator-steps')?.traverse((o) => {
        if ((o as Mesh).isMesh) list.push({ id, steps: makeMovingSteps(o as Mesh) });
      });
    }
    moving.current = list;
    return () => {
      moving.current = [];
      list.forEach(({ steps }) => restoreSteps(steps));
    };
  }, [placed, primitives]);

  useFrame((_, delta) => {
    const seen = outages.current;
    const version = store.getVersion();
    if (version !== seen.version) {
      const station = store.getState().station;
      seen.version = version;
      seen.ids = station ? outOfService(station.snapshot) : new Set();
    }
    for (const { id, steps } of moving.current) {
      if (!steps.axisReady) updateStepsAxis(steps);
      advanceSteps(steps, delta, !reduced.current && !seen.ids.has(id));
    }
  });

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
