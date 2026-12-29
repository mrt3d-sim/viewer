import { useFrame, useThree } from '@react-three/fiber';
import { useEffect, useMemo, useRef, useState, type RefObject } from 'react';
import { lessMotion } from '../a11y/motion';
import { Matrix4, MeshStandardMaterial, Quaternion, RingGeometry, Vector3, type Group, type InstancedMesh, type Material, type Object3D } from 'three';
import { CROWD_IDS, CROWD_LODS, type CrowdId } from '../assets/manifest';
import type { Snapshot } from '../contracts/types';
import { meshPart, type MeshPart } from '../scene/meshPart';
import { useSelectionStore } from '../selection/SelectionProvider';
import { cutawayActive, DOWNSTAIRS, drawnOn, outdoorsActive } from '../scene/cutaway';
import { CONCOURSE_Y, ENTRANCE_PEOPLE, PLATFORM_Y, PSD_Z, SECURITY_CHECKS, STREET_Y, type Track } from '../scene/layout';
import { PeopleShades } from '../scene/thrown';
import { useReducedMotion } from '../scene/useReducedMotion';
import { COME_MS, programsReady, startPrograms } from '../scene/warmUp';
import { isClosed, rebuilt } from '../state/simTime';
import { useStationStore } from '../state/StoreProvider';
import { LOOKS } from '../world/figures';
import { alive, living } from './living';
import {
  CONCOURSE_CROWD,
  CROWD_COLOR,
  CROWD_RIM,
  concourseSlots,
  crowdLod,
  crowdLook,
  crowdMarkerCount,
  crowdSlots,
  duringChange,
  nextChange,
  type Change,
  type CrowdLook,
} from './crowdMath';

const noRaycast = (): void => {};
const TRACKS: Track[] = [1, 2];
const RIM_Y = 0.01;
/** Eye-height point of a figure, for its LOD distance. */
const FIGURE_MID_Y = 1;
/** Camera travel (m) that re-buckets the figures by LOD. */
const REBUCKET_M = 0.5;

/** Their pictures show no eyes. */
const FACELESS: ReadonlySet<CrowdId> = new Set<CrowdId>(['crowd-office', 'crowd-hijab']);

/** Golden angle: spreads the concourse figures' facing evenly round the circle. */
const GOLDEN = Math.PI * (3 - Math.sqrt(5));

/** Of the dark under their shoes; as they stand, those of the figures are near enough to these. */
const STANDING = { pose: new Float32Array(14), joints: { hip: 0.86, knee: 0.46, shoulder: 1.33, elbow: 1.07 } } as const;

interface CrowdGroup {
  name: string;
  y: number;
  slots: Float32Array;
  look: CrowdLook;
  shades: PeopleShades;
  /** Platform side whose waiting count sets the figure count and ring colour; none for the static figures, who go when the station closes. */
  track?: Track;
  /** Height of each figure over `y`, on the street: drawn with it only. */
  street?: number[];
}

/** Of their shadows the maps of the light have the rest. */
const shadesFor = (slots: Float32Array): PeopleShades => new PeopleShades('shades', slots.length / 2, false);

function platformGroup(track: Track, variants: number): CrowdGroup {
  const slots = crowdSlots(track);
  return { name: `crowd-${track}`, y: PLATFORM_Y, slots, look: crowdLook(track, variants, slots), shades: shadesFor(slots), track };
}

function concourseGroup(variants: number): CrowdGroup {
  const slots = concourseSlots();
  const atChecks = SECURITY_CHECKS.flatMap((check) => check.people).map(({ position: [x, , z], yaw, figure }) => ({ x, z, yaw, variant: figure === 'guard' ? variants : CROWD_IDS.indexOf(figure) }));
  const look = crowdLook(1, variants, slots, 99, atChecks);
  look.yaw.forEach((yaw, i) => (look.yaw[i] = yaw + i * GOLDEN));
  // After those whom chance has put there.
  atChecks.forEach(({ yaw, variant }, i) => {
    look.yaw[CONCOURSE_CROWD + i] = yaw;
    look.variant[CONCOURSE_CROWD + i] = variant;
    // As tall as they were made: `inDark` goes by the height.
    look.scale[CONCOURSE_CROWD + i] = 1;
  });
  const all = Float32Array.from([...slots, ...atChecks.flatMap(({ x, z }) => [x, z])]);
  return { name: 'crowd-concourse', y: CONCOURSE_Y, slots: all, look, shades: shadesFor(all) };
}

function entranceGroup(variants: number): CrowdGroup {
  const slots = Float32Array.from(ENTRANCE_PEOPLE.flatMap(({ position: [x, , z] }) => [x, z]));
  const look = crowdLook(1, variants, slots, 98);
  ENTRANCE_PEOPLE.forEach((p, i) => (look.yaw[i] = p.yaw));
  return {
    name: 'crowd-entrance',
    y: STREET_Y,
    slots,
    look,
    shades: shadesFor(slots),
    street: ENTRANCE_PEOPLE.map((p) => p.position[1] - STREET_Y),
  };
}

/**
 * The guard is the office man in plain dark clothes. On his picture only the skin has much more red than blue. Where pieces of it meet, along the jaw and down the front of the
 * shirt, their colours mix, so the height decides too: his head stays as it is, between jaw and collar only what is nearly white gets dark, and from there to the cuffs everything.
 */
function inDark(material: Material): Material {
  const own = Object.assign(material.clone(), { transparent: true, roughness: 0.9, roughnessMap: null, metalness: 0, metalnessMap: null });
  own.onBeforeCompile = (shader) => {
    shader.fragmentShader = shader.fragmentShader.replace(
      '#include <map_fragment>',
      `#include <map_fragment>
      float high = ((vec4(-vViewPosition, 1.0) - viewMatrix[3]) * viewMatrix).y - ${CONCOURSE_Y.toFixed(1)};
      float skin = high > 1.48 ? -1.0 : high > 1.46 ? 0.25 : high > 1.38 || high < 0.88 ? 0.45 : 2.0;
      diffuseColor.rgb = mix(min(diffuseColor.rgb, 0.02 + 0.035 * diffuseColor.rgb), diffuseColor.rgb, smoothstep(skin, skin + 0.2, diffuseColor.r - diffuseColor.b));`,
    );
  };
  return own;
}

/** The same part, see-through. In one pass: for what is two-sided three would make two, and look for the shader anew in each picture. */
const seeThrough = (part: MeshPart): MeshPart => living({ ...part, material: Object.assign(part.material.clone(), { transparent: true, opacity: 0, forceSinglePass: true }) });

/** So many meshes have the six figures: on a platform those for people who come or go stand after them, in the same order. */
const OWN = CROWD_IDS.length * CROWD_LODS.length;

/** Ring opacity: feedback for the selected platform, not a marker that competes with the figures. */
const RIM_OPACITY = 0.55;

interface FiguresProps {
  group: CrowdGroup;
  /** After the six figures come the guard in the hall, and on a platform the same six see-through, for those who come or go. */
  parts: MeshPart[][];
  rim: RingGeometry;
  ink: RingGeometry;
  /** When the first people began to come in (ms). Until all of them are there, others come at once. */
  since: RefObject<number>;
}

function Figures({ group, parts, rim, ink, since }: FiguresProps) {
  const { y, slots, look, shades, track, street } = group;
  const max = slots.length / 2;
  const store = useStationStore();
  const selection = useSelectionStore();
  const root = useRef<Group>(null);
  const meshes = useRef<(InstancedMesh | null)[]>([]);
  const rims = useRef<InstancedMesh>(null);
  const inks = useRef<InstancedMesh>(null);
  const version = useRef(-1);
  const change = useRef<Change>({ from: 0, to: 0, since: 0 });
  const last = useRef<Snapshot>(undefined);
  const reduced = useReducedMotion();
  const lastEye = useRef(new Vector3(Infinity, 0, 0));
  /** The mesh each one is drawn with, in turn; null when they have to be filled anew. */
  const drawnWith = useRef<number[] | null>(null);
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
        new Vector3(slots[i * 2]!, y + (street?.[i] ?? 0), slots[i * 2 + 1]!),
        q.setFromAxisAngle(up, look.yaw[i]!),
        new Vector3(s, s, s),
      );
    });
  }, [slots, look, y, street, max]);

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
    lastEye.current.x = Infinity;
    drawnWith.current = null;
  }, [slots, y, max, parts]);

  const scratch = useMemo(() => new Matrix4(), []);
  useFrame(({ camera }) => {
    if (root.current) root.current.visible = street ? outdoorsActive() && !cutawayActive() : drawnOn(track === undefined ? DOWNSTAIRS : ['platform']);
    // Rings only while this platform is selected (owner review v2: under every figure they read as debug discs).
    const ringsOn = selection.getState().open.some((t) => t.kind === 'platform' && t.track === track);
    if (rims.current) rims.current.visible = ringsOn;
    if (inks.current) inks.current.visible = ringsOn;
    // On the street they stand in the shade of the houses. In the station the map is too coarse for a face.
    for (const mesh of meshes.current) if (mesh) mesh.receiveShadow = outdoorsActive();
    const now = performance.now();
    let softly = track !== undefined && !reduced.current && now >= since.current + COME_MS;
    const v = store.getVersion();
    if (v !== version.current) {
      version.current = v;
      const snapshot = store.getState().station?.snapshot;
      const platform = snapshot?.platforms.find((p) => p.track === track);
      if (track === undefined) count.current = snapshot && isClosed(snapshot) ? 0 : max;
      else count.current = platform ? crowdMarkerCount(platform) : 0;
      if (platform) rimMaterial.color.set(CROWD_COLOR[platform.crowd_level]);
      // After a jump in time it is another crowd, not one that comes.
      softly &&= last.current !== undefined && snapshot !== undefined && !rebuilt(last.current, snapshot);
      last.current = snapshot;
    }
    const next = nextChange(change.current, count.current, now, softly);
    const { stay, drawn, there } = duringChange(next, now);
    if (drawn > stay) {
      for (const mesh of meshes.current.slice(OWN)) {
        if (!mesh) continue;
        (mesh.material as Material).opacity = there;
        // A shadow is there or it is not: that step hides in the middle.
        mesh.castShadow = there >= 0.5;
        // After the glass of the screen doors, which is behind them; from the track it is in front of them.
        mesh.renderOrder = Math.abs(camera.position.z) < PSD_Z[2] ? 1 : -1;
      }
      shades.come(stay, there);
    }
    if (next === change.current && camera.position.distanceTo(lastEye.current) < REBUCKET_M) return;
    lastEye.current.copy(camera.position);
    const eye = camera.position;
    const wanted = Array.from({ length: drawn }, (_, i) => {
      const lod = crowdLod(Math.hypot(slots[i * 2]! - eye.x, y + FIGURE_MID_Y - eye.y, slots[i * 2 + 1]! - eye.z));
      return look.variant[i]! * CROWD_LODS.length + lod + (i < stay ? 0 : OWN);
    });
    // Whoever walks by gets few of them another model: filled in anew they would have every map of the sun drawn again.
    if (next === change.current && wanted.length === drawnWith.current?.length && wanted.every((k, i) => k === drawnWith.current![i])) return;
    change.current = next;
    drawnWith.current = wanted;
    if (rims.current) rims.current.count = stay;
    if (inks.current) inks.current.count = stay;
    shades.mesh.count = 0;
    for (const place of placed.slice(0, drawn)) shades.add(place.elements, STANDING.pose, STANDING.joints);
    shades.come(stay, there);
    const filled = new Array<number>(meshes.current.length).fill(0);
    wanted.forEach((k, i) => meshes.current[k]?.setMatrixAt(filled[k]!++, scratch.multiplyMatrices(placed[i]!, parts[look.variant[i]!]![k % CROWD_LODS.length]!.matrix)));
    meshes.current.forEach((mesh, k) => {
      if (!mesh) return;
      mesh.count = filled[k]!;
      mesh.visible = filled[k]! > 0;
      mesh.instanceMatrix.needsUpdate = true;
    });
  });

  return (
    <group name={group.name} ref={root}>
      {parts.flatMap((lods, variant) =>
        lods.map((part, lod) => (
          <instancedMesh
            key={`${variant}-${lod}`}
            // LOD 0 has the figures nearest to the camera: closeUp.ts finds them by this name. The guard is the office man too.
            name={lod === 0 ? CROWD_IDS[variant % CROWD_IDS.length]! : ''}
            ref={(m) => {
              meshes.current[variant * CROWD_LODS.length + lod] = m;
            }}
            args={[undefined, undefined, max]}
            geometry={part.geometry}
            material={part.material}
            raycast={noRaycast}
            frustumCulled={false}
            castShadow
            // For three the guard is see-through (`inDark`): he is drawn before all glass, as those who are not.
            renderOrder={variant < CROWD_IDS.length ? 0 : -1}
          />
        )),
      )}
      <primitive object={shades.mesh} />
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
 * CONCOURSE_CROWD static figures on the concourse and ENTRANCE_PEOPLE at Entrance A, without a ring (they carry no crowd level).
 * They come after the first picture, so they come in softly, unless the loading screen still lies over it (`covered`). So do those who come to a platform later or leave it.
 */
export function Crowd({ figures, covered }: { figures: Record<CrowdId, Object3D[]>; covered: boolean }) {
  const own = useMemo(() => CROWD_IDS.map((id) => figures[id].map(meshPart).map((part) => alive(part, LOOKS[id].sleeve, FACELESS.has(id) ? LOOKS[id].eyes : undefined))), [figures]);
  /** See-through copies of the materials for as long as they come in: as own ones they would cost every later frame. */
  const [faint, setFaint] = useState(() =>
    covered || lessMotion() ? null : own.map((lods) => lods.map(seeThrough)),
  );
  const parts = faint ?? own;
  const office = figures['crowd-office'];
  /**
   * three throws his shaders away with the last of his materials, and builds them again while the visitor looks on. So he is always see-through and comes in without copies,
   * and his materials are made anew only when his own figure is.
   */
  const guard = useMemo(() => office.map(meshPart).map((part) => alive(part, LOOKS['crowd-office'].sleeve)).map((part) => living({ ...part, material: inDark(part.material) }, false)), [office]);
  useEffect(() => () => guard.forEach(({ material }) => material.dispose()), [guard]);
  const inHall = useMemo(() => [...parts, guard], [parts, guard]);
  /** The copies for those who come to a platform or leave it later stay for the same reason, each made once. Two sets: people may come to one platform while they leave the other. */
  const copies = useMemo(() => TRACKS.map(() => new Map<Material, MeshPart>()), []);
  useEffect(() => () => copies.forEach((made) => made.forEach(({ material }) => material.dispose())), [copies]);
  const onPlatforms = useMemo(
    () =>
      copies.map((made) => {
        const copyOf = (part: MeshPart): MeshPart => {
          const copy = made.get(part.material) ?? seeThrough(part);
          made.set(part.material, copy);
          return copy;
        };
        return [...parts, ...own.map((lods) => lods.map(copyOf))];
      }),
    [copies, own, parts],
  );
  const root = useRef<Group>(null);
  const since = useRef(Infinity);
  const get = useThree((s) => s.get);
  useEffect(() => {
    let live = true;
    const { gl, scene, camera } = get();
    startPrograms(gl, root.current!, camera, scene);
    void programsReady(gl).then(() => {
      if (live) since.current = performance.now();
    });
    return () => {
      live = false;
    };
  }, [get]);
  useEffect(() => () => faint?.flat().forEach(({ material }) => material.dispose()), [faint]);
  const groups = useMemo(
    () => [...TRACKS.map((t) => platformGroup(t, parts.length)), concourseGroup(parts.length), entranceGroup(parts.length)],
    [parts.length],
  );
  useEffect(
    () => () => {
      for (const { shades: { mesh } } of groups) for (const made of [mesh.geometry, mesh.material as Material, mesh]) made.dispose();
    },
    [groups],
  );
  useFrame(() => {
    if (!faint) return;
    const come = Math.min(1, Math.max(0, performance.now() - since.current) / COME_MS);
    root.current!.visible = come > 0;
    for (const { material } of [...faint.flat(), ...guard, ...groups.map(({ shades }) => shades.mesh as { material: Material })]) material.opacity = come;
    if (come === 1) setFaint(null);
  });
  const rim = useMemo(() => new RingGeometry(0.26, 0.34, 16), []);
  const ink = useMemo(() => new RingGeometry(0.34, 0.38, 16), []);
  useEffect(
    () => () => {
      rim.dispose();
      ink.dispose();
    },
    [rim, ink],
  );
  return (
    <group name="crowd" ref={root}>
      {groups.map((g) => (
        <Figures key={g.name} group={g} parts={g.track ? onPlatforms[g.track - 1]! : g.name === 'crowd-concourse' ? inHall : parts} rim={rim} ink={ink} since={since} />
      ))}
    </group>
  );
}
