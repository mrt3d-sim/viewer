import { useFrame } from '@react-three/fiber';
import { useEffect, useMemo, useRef } from 'react';
import { InstancedMesh, Matrix4, Vector3, type Material, type Mesh, type MeshStandardMaterial, type Object3D, type Texture } from 'three';
import { outOfService } from '../alerts/outages';
import type { Anchors } from '../assets/anchors';
import type { StationFacilityId as FacilityId } from '../assets/facilityIds';
import { useStationStore } from '../state/StoreProvider';
import { ESCALATOR_CONCOURSE_IDS, ESCALATOR_PROP_IDS } from './layout';
import { registerOutline } from './picking';
import { useReducedMotion } from './useReducedMotion';

/** Escalator step travel speed in service (VIEW-09, DESIGN "Alert pulse"); steps stop when out of service. */
export const STEP_SPEED_MPS = 0.5;

/** Step phase (m along the path, in [0, stepPitch)) and handrail U offset (in (−1, 0]) of a placed escalator. */
export interface StepState {
  phase: number;
  rail: number;
}

/** Facility id → step state of every placed escalator, for the test hook. */
export const escalatorSteps = new Map<FacilityId, StepState>();

export interface StepPath {
  start: Vector3;
  dir: Vector3;
  pitch: number;
  count: number;
  length: number;
}

type Vec = [number, number, number];

/** The step path of a `<prop>-steps` node, in the prop frame (assets README "Moving escalator steps"). */
export function stepPath(steps: Object3D): StepPath {
  const { pathStart, pathEnd, stepPitch, stepCount } = steps.userData as {
    pathStart: Vec;
    pathEnd: Vec;
    stepPitch: number;
    stepCount: number;
  };
  const start = new Vector3(...pathStart);
  const run = new Vector3(...pathEnd).sub(start);
  const length = run.length();
  return { start, dir: run.normalize(), pitch: stepPitch, count: stepCount, length };
}

interface Run {
  id: FacilityId;
  /** This escalator's steps, a child of its prop clone so glow and outline reach them. */
  mesh: InstancedMesh;
  /** Template step matrix in the clone's frame (its geometry sits at pathStart). */
  base: Matrix4;
  /** Path direction in the clone's frame. */
  dir: Vector3;
  pitch: number;
  count: number;
  state: StepState;
  drawn: number;
  /** This escalator's own clones of the handrail base-colour maps: their U offset scrolls with the steps. */
  rails: Texture[];
  /** The cloned handrail materials holding `rails`, disposed with them. */
  railMaterials: Material[];
  /** `-handrails` extras uPerMetre: texture repeats per metre of rail (0 without the node). */
  uPerMetre: number;
}

export interface PlacedSteps {
  objects: { id: FacilityId; object: Object3D }[];
  runs: Run[];
}

const shift = new Matrix4();
const m = new Matrix4();

function writeRun(r: Run): void {
  for (let k = 0; k < r.count; k++) {
    const s = k * r.pitch + r.state.phase;
    shift.makeTranslation(r.dir.x * s, r.dir.y * s, r.dir.z * s);
    r.mesh.setMatrixAt(k, m.multiplyMatrices(shift, r.base));
  }
  r.drawn = r.state.phase;
  r.mesh.instanceMatrix.needsUpdate = true;
}

function advanceRun(r: Run, deltaS: number, running: boolean): void {
  if (!running) return;
  r.state.phase = (r.state.phase + STEP_SPEED_MPS * deltaS) % r.pitch;
  if (r.state.phase !== r.drawn) writeRun(r);
  // U grows along the rail in the +X riding direction; a smaller offset moves the pattern that way (all run up).
  r.state.rail = (r.state.rail - STEP_SPEED_MPS * r.uPerMetre * deltaS) % 1;
  for (const map of r.rails) map.offset.x = r.state.rail;
}

/** Gives the clone's `-handrails` meshes their own material and map, so each escalator scrolls or stops alone. */
function ownRails(object: Object3D, name: string): { rails: Texture[]; railMaterials: Material[]; uPerMetre: number } {
  const node = object.getObjectByName(`${name}-handrails`);
  const rails: Texture[] = [];
  const railMaterials: Material[] = [];
  node?.traverse((o) => {
    const mesh = o as Mesh;
    if (!mesh.isMesh) return;
    const own = (m: Material): Material => {
      const map = (m as MeshStandardMaterial).map;
      if (!map) return m;
      const c = m.clone() as MeshStandardMaterial;
      c.map = map.clone();
      rails.push(c.map);
      railMaterials.push(c);
      return c;
    };
    mesh.material = Array.isArray(mesh.material) ? mesh.material.map(own) : own(mesh.material);
  });
  return { rails, railMaterials, uPerMetre: Number(node?.userData['uPerMetre'] ?? 0) };
}

const toLocal = new Matrix4();

/**
 * One clone of `prop` per anchored escalator with its template `-step` hidden and an InstancedMesh of that step
 * (stepCount instances) added to the clone. Anchors are rigid, so metres along the path are the same in its frame.
 */
export function placeSteps(prop: Object3D, name: string, ids: readonly FacilityId[], anchors: Anchors): PlacedSteps {
  const objects: PlacedSteps['objects'] = [];
  const runs: Run[] = [];
  for (const id of ids) {
    const anchor = anchors.get(id);
    if (!anchor) continue;
    const object = prop.clone(true);
    object.applyMatrix4(anchor);
    object.updateMatrixWorld(true);
    objects.push({ id, object });
    const steps = object.getObjectByName(`${name}-steps`);
    const step = object.getObjectByName(`${name}-step`) as Mesh | undefined;
    if (!steps || !step?.isMesh) continue;
    step.visible = false;
    toLocal.copy(object.matrixWorld).invert();
    const path = stepPath(steps);
    const dir = path.dir.clone().transformDirection(steps.matrixWorld).transformDirection(toLocal);
    const mesh = new InstancedMesh(step.geometry, step.material, path.count);
    mesh.name = `${name}-steps-instanced`;
    // They throw no shadow: they never rest, so the shadows of everything would be drawn again in each frame.
    mesh.castShadow = false;
    mesh.receiveShadow = step.receiveShadow;
    // The steps move within one pitch of their initial place; culling as a whole would need a refit each frame.
    mesh.frustumCulled = false;
    object.add(mesh);
    const run: Run = {
      id,
      mesh,
      base: toLocal.clone().multiply(step.matrixWorld),
      dir,
      pitch: path.pitch,
      count: path.count,
      state: { phase: 0, rail: 0 },
      drawn: NaN,
      ...ownRails(object, name),
    };
    writeRun(run);
    runs.push(run);
  }
  return { objects, runs };
}

/**
 * Escalator props at their anchors (front +Z, lower landing −X): `escalator` at ESC-P1 and ESC-P2, `escalator-concourse`
 * at ESC-C1..C4. All run up (the contract has no direction). Steps and handrails move only while in service
 * (VIEW-09) and never under reduced motion (DESIGN exempts trains only).
 */
export function Escalators({ platform, concourse, anchors }: { platform: Object3D; concourse: Object3D; anchors: Anchors }) {
  const store = useStationStore();
  const reduced = useReducedMotion();
  const outages = useRef({ version: -1, ids: new Set<string>() });
  const kinds = useMemo(
    () => [
      placeSteps(platform, 'escalator', ESCALATOR_PROP_IDS, anchors),
      placeSteps(concourse, 'escalator-concourse', ESCALATOR_CONCOURSE_IDS, anchors),
    ],
    [platform, concourse, anchors],
  );

  useEffect(
    () => () =>
      kinds.forEach((k) => {
        for (const r of k.runs) {
          r.mesh.dispose();
          for (const map of r.rails) map.dispose();
          for (const mat of r.railMaterials) mat.dispose();
        }
      }),
    [kinds],
  );

  useFrame((_, delta) => {
    const seen = outages.current;
    const version = store.getVersion();
    if (version !== seen.version) {
      const station = store.getState().station;
      seen.version = version;
      seen.ids = station ? outOfService(station.snapshot) : new Set();
    }
    for (const { runs } of kinds) for (const r of runs) advanceRun(r, delta, !reduced.current && !seen.ids.has(r.id));
  });

  useEffect(() => {
    const offs = kinds.flatMap((k) => k.objects.map(({ id, object }) => registerOutline(`facility:${id}`, [object])));
    return () => offs.forEach((off) => off());
  }, [kinds]);

  useEffect(() => {
    const runs = kinds.flatMap((k) => k.runs);
    for (const r of runs) escalatorSteps.set(r.id, r.state);
    return () => {
      for (const r of runs) escalatorSteps.delete(r.id);
    };
  }, [kinds]);

  return (
    <group name="escalators">
      {kinds.flatMap((k) => k.objects).map(({ id, object }) => (
        <primitive key={id} object={object} />
      ))}
    </group>
  );
}
