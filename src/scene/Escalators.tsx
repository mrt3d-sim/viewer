import { useFrame } from '@react-three/fiber';
import { useEffect, useMemo, useRef } from 'react';
import type { Mesh, Object3D } from 'three';
import { outOfService } from '../alerts/outages';
import type { Anchors } from '../assets/anchors';
import type { StationFacilityId as FacilityId } from '../assets/facilityIds';
import { useStationStore } from '../state/StoreProvider';
import { ESCALATOR_CONCOURSE_IDS, ESCALATOR_PROP_IDS } from './layout';
import { registerOutline } from './picking';
import { advanceSteps, makeMovingSteps, restoreSteps, updateStepsAxis, type MovingSteps } from './stepsMaterial';
import { useReducedMotion } from './useReducedMotion';

/** Facility id → steps node (`escalator-steps` / `escalator-concourse-steps`) of every placed escalator. */
export const escalatorSteps = new Map<FacilityId, Object3D>();

interface Placed {
  id: FacilityId;
  object: Object3D;
  steps: Object3D | undefined;
}

/**
 * Escalator props at their anchors (front +Z, lower landing −X): `escalator` at ESC-P1..P4 (6.0 m rise),
 * `escalator-concourse` at ESC-C1..C4 (5.5 m, concourse to street).
 * Steps scroll only while in service (VIEW-09) and never under reduced motion (DESIGN exempts trains only).
 */
export function Escalators({ platform, concourse, anchors }: { platform: Object3D; concourse: Object3D; anchors: Anchors }) {
  const store = useStationStore();
  const reduced = useReducedMotion();
  const moving = useRef<{ id: FacilityId; steps: MovingSteps }[]>([]);
  const outages = useRef({ version: -1, ids: new Set<string>() });
  const placed = useMemo(() => {
    const out: Placed[] = [];
    const sets = [
      [platform, ESCALATOR_PROP_IDS, 'escalator-steps'],
      [concourse, ESCALATOR_CONCOURSE_IDS, 'escalator-concourse-steps'],
    ] as const;
    for (const [prop, ids, stepsName] of sets) {
      for (const id of ids) {
        const anchor = anchors.get(id);
        if (!anchor) continue;
        const object = prop.clone(true);
        object.applyMatrix4(anchor);
        out.push({ id, object, steps: object.getObjectByName(stepsName) });
      }
    }
    return out;
  }, [platform, concourse, anchors]);

  useEffect(() => {
    const list: { id: FacilityId; steps: MovingSteps }[] = [];
    for (const { id, steps } of placed) {
      steps?.traverse((o) => {
        if ((o as Mesh).isMesh) list.push({ id, steps: makeMovingSteps(o as Mesh) });
      });
    }
    moving.current = list;
    return () => {
      moving.current = [];
      list.forEach(({ steps }) => restoreSteps(steps));
    };
  }, [placed]);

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

  useEffect(() => {
    const offs = placed.map(({ id, object }) => registerOutline(`facility:${id}`, [object]));
    return () => offs.forEach((off) => off());
  }, [placed]);

  useEffect(() => {
    for (const { id, steps } of placed) if (steps) escalatorSteps.set(id, steps);
    return () => {
      for (const { id } of placed) escalatorSteps.delete(id);
    };
  }, [placed]);

  return (
    <group name="escalators">
      {placed.map(({ id, object }) => (
        <primitive key={id} object={object} />
      ))}
    </group>
  );
}
