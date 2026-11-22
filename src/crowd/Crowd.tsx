import { useFrame } from '@react-three/fiber';
import { useEffect, useMemo, useRef } from 'react';
import { CapsuleGeometry, CircleGeometry, Color, Matrix4, MeshStandardMaterial, type InstancedMesh } from 'three';
import type { Track } from '../scene/layout';
import { useStationStore } from '../state/StoreProvider';
import { CROWD_COLOR, CROWD_MAX, CROWD_RIM, crowdMarkerCount, crowdSlots } from './crowdMath';

const noRaycast = (): void => {};
const TRACKS: Track[] = [1, 2];
const FIGURE_Y = 0.85;
const RIM_Y = 0.01;

function Side({ track, figure, rim }: { track: Track; figure: CapsuleGeometry; rim: CircleGeometry }) {
  const store = useStationStore();
  const figures = useRef<InstancedMesh>(null);
  const rims = useRef<InstancedMesh>(null);
  const version = useRef(-1);
  const figureMaterial = useMemo(() => new MeshStandardMaterial({ color: CROWD_COLOR.normal, roughness: 0.8 }), []);
  const rimMaterial = useMemo(() => new MeshStandardMaterial({ color: CROWD_RIM, roughness: 1 }), []);

  useEffect(
    () => () => {
      figureMaterial.dispose();
      rimMaterial.dispose();
    },
    [figureMaterial, rimMaterial],
  );

  useEffect(() => {
    const f = figures.current;
    const r = rims.current;
    if (!f || !r) return;
    const slots = crowdSlots(track);
    const m = new Matrix4();
    for (let i = 0; i < CROWD_MAX; i++) {
      const x = slots[i * 2]!;
      const z = slots[i * 2 + 1]!;
      f.setMatrixAt(i, m.makeTranslation(x, FIGURE_Y, z));
      r.setMatrixAt(i, m.makeRotationX(-Math.PI / 2).setPosition(x, RIM_Y, z));
    }
    f.instanceMatrix.needsUpdate = true;
    r.instanceMatrix.needsUpdate = true;
    f.count = 0;
    r.count = 0;
    version.current = -1;
  }, [track]);

  useFrame(() => {
    const v = store.getVersion();
    if (v === version.current) return;
    const f = figures.current;
    const r = rims.current;
    if (!f || !r) return;
    version.current = v;
    const platform = store.getState().station?.snapshot.platforms.find((p) => p.track === track);
    const n = platform ? crowdMarkerCount(platform) : 0;
    f.count = n;
    r.count = n;
    if (platform) figureMaterial.color.set(new Color(CROWD_COLOR[platform.crowd_level]));
  });

  return (
    <group name={`crowd-${track}`}>
      <instancedMesh
        ref={figures}
        args={[figure, figureMaterial, CROWD_MAX]}
        raycast={noRaycast}
        frustumCulled={false}
        castShadow
      />
      <instancedMesh ref={rims} args={[rim, rimMaterial, CROWD_MAX]} raycast={noRaycast} frustumCulled={false} />
    </group>
  );
}

/** Aggregate platform crowd: one instanced figure mesh and one rim-disc mesh per track (VIEW-04). */
export function Crowd() {
  const figure = useMemo(() => new CapsuleGeometry(0.22, 1.26, 2, 6), []);
  const rim = useMemo(() => new CircleGeometry(0.32, 12), []);
  useEffect(
    () => () => {
      figure.dispose();
      rim.dispose();
    },
    [figure, rim],
  );
  return (
    <group name="crowd">
      {TRACKS.map((t) => (
        <Side key={t} track={t} figure={figure} rim={rim} />
      ))}
    </group>
  );
}
