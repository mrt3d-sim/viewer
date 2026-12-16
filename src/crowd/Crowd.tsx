import { useFrame } from '@react-three/fiber';
import { useEffect, useMemo, useRef } from 'react';
import { Matrix4, MeshStandardMaterial, Quaternion, RingGeometry, Vector3, type InstancedMesh, type Object3D } from 'three';
import { CROWD_IDS, CROWD_LODS, type CrowdId } from '../assets/manifest';
import { meshPart, type MeshPart } from '../scene/meshPart';
import { useSelectionStore } from '../selection/SelectionProvider';
import { CONCOURSE_Y, PLATFORM_Y, type Track } from '../scene/layout';
import { useStationStore } from '../state/StoreProvider';
import {
  CROWD_COLOR,
  CROWD_RIM,
  concourseSlots,
  crowdLod,
  crowdLook,
  crowdMarkerCount,
  crowdSlots,
  type CrowdLook,
} from './crowdMath';

const noRaycast = (): void => {};
const TRACKS: Track[] = [1, 2];
const RIM_Y = 0.01;
/** Eye-height point of a figure, for its LOD distance. */
const FIGURE_MID_Y = 1;
/** Camera travel (m) that re-buckets the figures by LOD. */
const REBUCKET_M = 0.5;

/** Golden angle: spreads the concourse figures' facing evenly round the circle. */
const GOLDEN = Math.PI * (3 - Math.sqrt(5));

interface CrowdGroup {
  name: string;
  y: number;
  slots: Float32Array;
  look: CrowdLook;
  /** Platform side whose waiting count sets the figure count and ring colour; none for the static concourse. */
  track?: Track;
}

function platformGroup(track: Track, variants: number): CrowdGroup {
  return { name: `crowd-${track}`, y: PLATFORM_Y, slots: crowdSlots(track), look: crowdLook(track, variants), track };
}

function concourseGroup(variants: number): CrowdGroup {
  const look = crowdLook(1, variants, 99);
  look.yaw.forEach((yaw, i) => (look.yaw[i] = yaw + i * GOLDEN));
  return { name: 'crowd-concourse', y: CONCOURSE_Y, slots: concourseSlots(), look };
}

/** Ring opacity: feedback for the selected platform, not a marker that competes with the figures. */
const RIM_OPACITY = 0.55;

function Figures({ group, parts, rim, ink }: { group: CrowdGroup; parts: MeshPart[][]; rim: RingGeometry; ink: RingGeometry }) {
  const { y, slots, look, track } = group;
  const max = slots.length / 2;
  const store = useStationStore();
  const selection = useSelectionStore();
  const meshes = useRef<(InstancedMesh | null)[]>([]);
  const rims = useRef<InstancedMesh>(null);
  const inks = useRef<InstancedMesh>(null);
  const version = useRef(-1);
  const shown = useRef(-1);
  const lastEye = useRef(new Vector3(Infinity, 0, 0));
  const count = useRef(0);
  const rimMaterial = useMemo(
    () => new MeshStandardMaterial({ color: CROWD_COLOR.normal, roughness: 1, transparent: true, opacity: RIM_OPACITY, depthWrite: false }),
    [],
  );
  const placed = useMemo(() => {
    const q = new Quaternion();
    const up = new Vector3(0, 1, 0);
    return Array.from({ length: max }, (_, i) => {
      const s = look.scale[i]!;
      return new Matrix4().compose(
        new Vector3(slots[i * 2]!, y, slots[i * 2 + 1]!),
        q.setFromAxisAngle(up, look.yaw[i]!),
        new Vector3(s, s, s),
      );
    });
  }, [slots, look, y, max]);

  const inkMaterial = useMemo(
    () => new MeshStandardMaterial({ color: CROWD_RIM, roughness: 1, transparent: true, opacity: RIM_OPACITY, depthWrite: false }),
    [],
  );

  useEffect(
    () => () => {
      rimMaterial.dispose();
      inkMaterial.dispose();
    },
    [rimMaterial, inkMaterial],
  );

  useEffect(() => {
    const m = new Matrix4();
    for (const r of [rims.current, inks.current]) {
      if (!r) continue;
      for (let i = 0; i < max; i++) r.setMatrixAt(i, m.makeRotationX(-Math.PI / 2).setPosition(slots[i * 2]!, y + RIM_Y, slots[i * 2 + 1]!));
      r.instanceMatrix.needsUpdate = true;
      r.count = 0;
    }
    version.current = -1;
    shown.current = -1;
  }, [slots, y, max]);

  const scratch = useMemo(() => new Matrix4(), []);
  useFrame(({ camera }) => {
    // Rings only while this platform is selected (owner review v2: under every figure they read as debug discs).
    const ringsOn = selection.getState().open.some((t) => t.kind === 'platform' && t.track === track);
    if (rims.current) rims.current.visible = ringsOn;
    if (inks.current) inks.current.visible = ringsOn;
    const v = store.getVersion();
    if (v !== version.current) {
      version.current = v;
      const platform = store.getState().station?.snapshot.platforms.find((p) => p.track === track);
      count.current = track === undefined ? max : platform ? crowdMarkerCount(platform) : 0;
      if (platform) rimMaterial.color.set(CROWD_COLOR[platform.crowd_level]);
      if (rims.current) rims.current.count = count.current;
      if (inks.current) inks.current.count = count.current;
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
      const lod = crowdLod(Math.hypot(x - eye.x, y + FIGURE_MID_Y - eye.y, z - eye.z));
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
    <group name={group.name}>
      {parts.flatMap((lods, variant) =>
        lods.map((part, lod) => (
          <instancedMesh
            key={`${variant}-${lod}`}
            ref={(m) => {
              meshes.current[variant * CROWD_LODS.length + lod] = m;
            }}
            args={[part.geometry, part.material, max]}
            raycast={noRaycast}
            frustumCulled={false}
            castShadow
          />
        )),
      )}
      {track === undefined ? null : (
        <>
          <instancedMesh ref={rims} args={[rim, rimMaterial, max]} raycast={noRaycast} frustumCulled={false} />
          <instancedMesh ref={inks} args={[ink, inkMaterial, max]} raycast={noRaycast} frustumCulled={false} />
        </>
      )}
    </group>
  );
}

/**
 * Aggregate platform crowd (VIEW-04): the six figure variants instanced per LOD by camera distance; while a platform
 * is selected its figures stand on a faint ring in the crowd-level colour with an ink rim. The always-visible crowd labels carry the
 * level in text (NFR-22). Plus
 * CONCOURSE_CROWD static figures on the concourse, without a ring (they carry no crowd level).
 */
export function Crowd({ figures }: { figures: Record<CrowdId, Object3D[]> }) {
  const parts = useMemo(() => CROWD_IDS.map((id) => figures[id].map(meshPart)), [figures]);
  const rim = useMemo(() => new RingGeometry(0.26, 0.34, 16), []);
  const ink = useMemo(() => new RingGeometry(0.34, 0.38, 16), []);
  const groups = useMemo(
    () => [...TRACKS.map((t) => platformGroup(t, parts.length)), concourseGroup(parts.length)],
    [parts.length],
  );
  useEffect(
    () => () => {
      rim.dispose();
      ink.dispose();
    },
    [rim, ink],
  );
  return (
    <group name="crowd">
      {groups.map((g) => (
        <Figures key={g.name} group={g} parts={parts} rim={rim} ink={ink} />
      ))}
    </group>
  );
}
