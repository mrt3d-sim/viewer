import { useFrame, useThree } from '@react-three/fiber';
import { useEffect, useEffectEvent, useRef, useState } from 'react';
import type { Object3D } from 'three';
import { outOfService } from '../alerts/outages';
import type { CrowdId } from '../assets/manifest';
import type { FacilityId, Snapshot } from '../contracts/types';
import { useReducedMotion } from '../scene/useReducedMotion';
import { later } from '../scene/later';
import { COME_MS } from '../scene/warmUp';
import { isClosed } from '../state/simTime';
import { useStationStore } from '../state/StoreProvider';
import { roadNow } from '../world/carFree';
import type { Walkers as Drawn } from './walking';

/** After the camera and the trains, and before those who stand (`Crowd.tsx`): whoever comes to his place or leaves it is drawn by one of the two in every frame. */
const WALKERS_PRIORITY = -0.2;

/** Those who walk: outside, in the hall and on the platforms. They come after the first picture, softly. `light`: for a phone. */
export function Walkers({ figures, light }: { figures: Record<CrowdId, Object3D[]>; light: boolean }) {
  const get = useThree((s) => s.get);
  const store = useStationStore();
  const reduced = useReducedMotion();
  const [walkers, setWalkers] = useState<Drawn | null>(null);
  const state = useRef({ since: 0, before: undefined as Snapshot | undefined, shut: false, out: new Set<FacilityId>() });
  const first = useEffectEvent(() => figures);
  useEffect(() => {
    const coming = import('./walking').then(({ walkers }) => walkers(first(), light));
    return later('walkers', get, coming, (made) => {
      state.current.since = 0;
      setWalkers(made);
    });
  }, [get, light]);
  useEffect(() => walkers?.refine(figures), [walkers, figures]);
  useFrame(({ camera }) => {
    if (!walkers) return;
    const s = state.current;
    const now = performance.now();
    s.since ||= now;
    // On the way from a recording to real time nothing is known for a moment: everything stays as it was.
    const snapshot = store.getState().station?.snapshot ?? s.before;
    if (snapshot && snapshot !== s.before) Object.assign(s, { shut: isClosed(snapshot), out: outOfService(snapshot) });
    walkers.move(reduced.current ? null : now / 1000, roadNow(snapshot, s.before), s.shut, s.out, camera, reduced.current ? 1 : Math.min(1, (now - s.since) / COME_MS), snapshot?.platforms ?? []);
    s.before = snapshot;
  }, WALKERS_PRIORITY);
  return walkers ? <primitive object={walkers.group} /> : null;
}
