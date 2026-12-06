import { useFrame } from '@react-three/fiber';
import { useEffect, useMemo, useRef } from 'react';
import { CircleGeometry, Matrix4, MeshStandardMaterial, Quaternion, Vector3, type InstancedMesh, type Object3D } from 'three';
import { CROWD_IDS, CROWD_LODS, type CrowdId } from '../assets/manifest';
import { meshPart, type MeshPart } from '../scene/meshPart';
import type { Track } from '../scene/layout';
import { useStationStore } from '../state/StoreProvider';
import { CROWD_COLOR, CROWD_MAX, crowdLod, crowdLook, crowdMarkerCount, crowdSlots } from './crowdMath';

const noRaycast = (): void => {};
const TRACKS: Track[] = [1, 2];
const RIM_Y = 0.01;
/** Eye-height point of a figure, for its LOD distance. */
const FIGURE_MID_Y = 1;
/** Camera travel (m) that re-buckets the figures by LOD. */
const REBUCKET_M = 0.5;

function Side({ track, parts, rim }: { track: Track; parts: MeshPart[][]; rim: CircleGeometry }) {
  const store = useStationStore();
  const meshes = useRef<(InstancedMesh | null)[]>([]);
  const rims = useRef<InstancedMesh>(null);
  const version = useRef(-1);
  const shown = useRef(-1);
  const lastEye = useRef(new Vector3(Infinity, 0, 0));
  const count = useRef(0);
  const rimMaterial = useMemo(() => new MeshStandardMaterial({ color: CROWD_COLOR.normal, roughness: 1 }), []);
  const slots = useMemo(() => crowdSlots(track), [track]);
  const look = useMemo(() => crowdLook(track, parts.length), [track, parts.length]);
  const placed = useMemo(() => {
    const q = new Quaternion();
    const up = new Vector3(0, 1, 0);
    return Array.from({ length: CROWD_MAX }, (_, i) => {
      const s = look.scale[i]!;
      return new Matrix4().compose(
        new Vector3(slots[i * 2]!, 0, slots[i * 2 + 1]!),
        q.setFromAxisAngle(up, look.yaw[i]!),
        new Vector3(s, s, s),
      );
    });
  }, [slots, look]);

  useEffect(() => () => rimMaterial.dispose(), [rimMaterial]);

  useEffect(() => {
    const r = rims.current;
    if (!r) return;
    const m = new Matrix4();
    for (let i = 0; i < CROWD_MAX; i++) r.setMatrixAt(i, m.makeRotationX(-Math.PI / 2).setPosition(slots[i * 2]!, RIM_Y, slots[i * 2 + 1]!));
    r.instanceMatrix.needsUpdate = true;
    r.count = 0;
    version.current = -1;
    shown.current = -1;
  }, [slots]);

  const scratch = useMemo(() => new Matrix4(), []);
  useFrame(({ camera }) => {
    const v = store.getVersion();
    if (v !== version.current) {
      version.current = v;
      const platform = store.getState().station?.snapshot.platforms.find((p) => p.track === track);
      count.current = platform ? crowdMarkerCount(platform) : 0;
      if (platform) rimMaterial.color.set(CROWD_COLOR[platform.crowd_level]);
      if (rims.current) rims.current.count = count.current;
    }
    const n = count.current;
    if (n === shown.current && camera.position.distanceTo(lastEye.current) < REBUCKET_M) return;
    shown.current = n;
    lastEye.current.copy(camera.position);
    const filled = new Array<number>(meshes.current.length).fill(0);
    const eye = camera.position;
    for (let i = 0; i < n; i++) {
      const x = slots[i * 2]!;
      const z = slots[i * 2 + 1]!;
      const lod = crowdLod(Math.hypot(x - eye.x, FIGURE_MID_Y - eye.y, z - eye.z));
      const k = look.variant[i]! * CROWD_LODS.length + lod;
      const mesh = meshes.current[k];
      if (!mesh) continue;
      mesh.setMatrixAt(filled[k]!++, scratch.multiplyMatrices(placed[i]!, parts[look.variant[i]!]![lod]!.matrix));
    }
    meshes.current.forEach((mesh, k) => {
      if (!mesh) return;
      mesh.count = filled[k]!;
      mesh.visible = filled[k]! > 0;
      mesh.instanceMatrix.needsUpdate = true;
    });
  });

  return (
    <group name={`crowd-${track}`}>
      {parts.flatMap((lods, variant) =>
        lods.map((part, lod) => (
          <instancedMesh
            key={`${variant}-${lod}`}
            ref={(m) => {
              meshes.current[variant * CROWD_LODS.length + lod] = m;
            }}
            args={[part.geometry, part.material, CROWD_MAX]}
            raycast={noRaycast}
            frustumCulled={false}
            castShadow
          />
        )),
      )}
      <instancedMesh ref={rims} args={[rim, rimMaterial, CROWD_MAX]} raycast={noRaycast} frustumCulled={false} />
    </group>
  );
}

/**
 * Aggregate platform crowd (VIEW-04): the four figure variants instanced per LOD by camera distance, on a ground
 * ring in the crowd-level colour; the always-visible crowd labels carry the level in text (NFR-22).
 */
export function Crowd({ figures }: { figures: Record<CrowdId, Object3D[]> }) {
  const parts = useMemo(() => CROWD_IDS.map((id) => figures[id].map(meshPart)), [figures]);
  const rim = useMemo(() => new CircleGeometry(0.34, 12), []);
  useEffect(() => () => rim.dispose(), [rim]);
  return (
    <group name="crowd">
      {TRACKS.map((t) => (
        <Side key={t} track={t} parts={parts} rim={rim} />
      ))}
    </group>
  );
}
