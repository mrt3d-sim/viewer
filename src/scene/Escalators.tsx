import { useFrame } from '@react-three/fiber';
import { useEffect, useMemo, useRef } from 'react';
import { Box3, InstancedMesh, Matrix4, Mesh, MeshBasicMaterial, Path, PlaneGeometry, Vector2, type Material, type MeshStandardMaterial, type Object3D, type Texture } from 'three';
import { outOfService } from '../alerts/outages';
import type { Anchors } from '../assets/anchors';
import type { StationFacilityId as FacilityId } from '../assets/facilityIds';
import { useStationStore } from '../state/StoreProvider';
import { floorsOf } from './floors';
import { ESCALATOR_CONCOURSE_IDS, ESCALATOR_PROP_IDS } from './layout';
import { OnFloor } from './OnFloor';
import { OUTLINE_PROXY_LAYER, registerOutline } from './picking';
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
  /** The way of a step, level at both ends, in the frame of the steps node. */
  path: Path;
  /** Metres from one step to the next along it. */
  pitch: number;
  count: number;
}

/** The step path of a `<prop>-steps` node (assets docs/specification.md "Moving escalator steps"). */
export function stepPath(steps: Object3D): StepPath {
  const { path: xy, stepPitch: pitch } = steps.userData as { path: number[]; stepPitch: number };
  const path = new Path(Array.from({ length: xy.length / 2 }, (_, i) => new Vector2().fromArray(xy, 2 * i)));
  return { path, pitch, count: Math.round(path.getLength() / pitch) };
}

interface Run extends StepPath {
  id: FacilityId;
  /** This escalator's steps, in its prop clone so the glow reaches them. */
  mesh: InstancedMesh;
  /** What the outline goes round instead of the steps. */
  band: Mesh<PlaneGeometry, MeshBasicMaterial>;
  /** Matrix of the template step, which stands at the end of the path. */
  last: Matrix4;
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

const m = new Matrix4();
const at = new Vector2();

function writeRun(r: Run): void {
  const end = r.path.getPoint(1);
  for (let k = 0; k < r.count; k++) {
    r.path.getPoint((k + r.state.phase / r.pitch) / r.count, at).sub(end);
    r.mesh.setMatrixAt(k, m.makeTranslation(at.x, at.y, 0).multiply(r.last));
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

/** The outline shows hidden edges, and the risers of the level steps reach under the floor. So it goes round this flat band along the path, as wide as a step. */
function outlineBand(path: Path, step: Mesh): Run['band'] {
  const line = path.getPoints();
  const { min, max } = new Box3().setFromObject(step);
  const geometry = new PlaneGeometry(1, max.z - min.z, line.length - 1).rotateX(-Math.PI / 2);
  const corners = geometry.getAttribute('position');
  line.forEach(({ x, y }, i) => corners.setXY(i, x, y).setXY(i + line.length, x, y));
  const band = new Mesh(geometry, new MeshBasicMaterial({ colorWrite: false, depthWrite: false }));
  band.layers.set(OUTLINE_PROXY_LAYER);
  return band;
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

/** One clone of `prop` per anchored escalator, its template `-step` replaced by an InstancedMesh of that step. */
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
    // Not hidden: a hidden mesh has its shader compiled for the first frame all the same.
    step.removeFromParent();
    const path = stepPath(steps);
    const mesh = new InstancedMesh(step.geometry, step.material, path.count);
    mesh.name = `${name}-steps-instanced`;
    // They throw no shadow: they never rest, so the shadows of everything would be drawn again in each frame.
    mesh.castShadow = false;
    mesh.receiveShadow = step.receiveShadow;
    // The steps move within one pitch of their initial place; culling as a whole would need a refit each frame.
    mesh.frustumCulled = false;
    const band = outlineBand(path.path, step);
    steps.add(mesh, band);
    const run: Run = {
      ...path,
      id,
      mesh,
      band,
      last: step.matrix,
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
          r.band.geometry.dispose();
          r.band.material.dispose();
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
        <OnFloor key={id} floors={floorsOf({ kind: 'facility', id })}>
          <primitive object={object} />
        </OnFloor>
      ))}
    </group>
  );
}
