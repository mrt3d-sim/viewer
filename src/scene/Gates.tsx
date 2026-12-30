import { useFrame } from '@react-three/fiber';
import { useEffect, useMemo } from 'react';
import { Group, InstancedMesh, MathUtils, type Mesh, type Object3D } from 'three';
import { GATE_LANES, openLanes } from './gateLanes';
import { gateCabinets, SIDE_EXIT, WIDE_GATES, type GateId } from './layout';
import { mergeParts } from './mergeParts';
import { standing, useNearAndFar } from './nearAndFar';
import { registerOutline } from './picking';

const GATES: readonly GateId[] = ['GATE-1', 'GATE-2'];

type Axis = 'x' | 'y' | 'z';

/**
 * Moves every part that rests open (extras `restState: "open"`) to its closed pose: `slideAxis` translates by
 * `slideDistance`, `hingeAxis` rotates by `swingAngleDeg` (assets README "Gates").
 */
export function closeGateParts(root: Object3D): void {
  root.traverse((o) => {
    const x = o.userData as { restState?: string; slideAxis?: Axis; slideDistance?: number; hingeAxis?: Axis; swingAngleDeg?: number };
    if (x.restState !== 'open') return;
    if (x.slideAxis && x.slideDistance !== undefined) o.position[x.slideAxis] += x.slideDistance;
    if (x.hingeAxis && x.swingAngleDeg !== undefined) o.rotation[x.hingeAxis] += MathUtils.degToRad(x.swingAngleDeg);
  });
}

/** A gate where it stands, flaps and leaves closed, but for the flap `end`: it closes no lane. */
function closed(prop: Object3D, { position, yaw }: { position: Iterable<number>; yaw: number }, end?: string): Object3D {
  const gate = prop.clone(true);
  gate.position.fromArray([...position]);
  gate.rotation.y = yaw;
  closeGateParts(gate);
  const flap = end && gate.getObjectByName(end);
  if (flap) flap.visible = false;
  return gate;
}

/** The gates of the side exit. Their two outer flaps close no lane. */
export const sideExit = (cabinet: Object3D, wide: Object3D): Object3D[] => [
  ...SIDE_EXIT.cabinets.map((at, i) => closed(cabinet, at, i === 0 ? 'ticket-gate-flap-b' : undefined)),
  closed(wide, SIDE_EXIT.wide, 'ticket-gate-wide-flap-a'),
];

/** A part of the flaps, once for each lane it closes: there it stands shut, and opens by so many metres along z. */
interface Flaps {
  mesh: InstancedMesh;
  lanes: { name: string; shut: number; slide: number }[];
}

/** Takes the flaps that close a lane out of the cabinets, which stand there closed. */
export function laneFlaps(cabinets: readonly Object3D[]): Flaps[] {
  const parts = new Map<string, { mesh: Mesh; lane: string; slide: number }[]>();
  for (const cabinet of cabinets) {
    cabinet.updateMatrixWorld(true);
    for (const flap of ['ticket-gate-flap-a', 'ticket-gate-flap-b'].flatMap((name) => cabinet.getObjectByName(name) ?? [])) {
      const [x, , z] = flap.matrixWorld.elements.slice(12) as [number, number, number];
      const lane = GATE_LANES.find(({ line, z: middle }) => Math.abs(line - x) < 1 && Math.abs(middle - z) < 0.3);
      if (!lane) continue;
      flap.visible = false;
      const slide = -Math.cos(cabinet.rotation.y) * Number(flap.userData['slideDistance'] ?? 0);
      for (const mesh of flap.getObjectsByProperty('isMesh', true) as Mesh[]) parts.set(mesh.name, [...(parts.get(mesh.name) ?? []), { mesh, lane: lane.name, slide }]);
    }
  }
  return [...parts.values()].map((all) => {
    const { geometry, material, receiveShadow } = all[0]!.mesh;
    const mesh = new InstancedMesh(geometry, material, all.length);
    all.forEach((one, i) => mesh.setMatrixAt(i, one.mesh.matrixWorld));
    mesh.receiveShadow = receiveShadow;
    mesh.raycast = () => {};
    return { mesh, lanes: all.map((one) => ({ name: one.lane, shut: one.mesh.matrixWorld.elements[14]!, slide: one.slide })) };
  });
}

/** `open`: how far each lane stands open, 0 to 1. */
export function moveFlaps({ mesh, lanes }: Flaps, open: ReadonlyMap<string, number>): void {
  lanes.forEach(({ name, shut, slide }, i) => {
    const z = Math.fround(shut + slide * MathUtils.smoothstep(open.get(name) ?? 0, 0, 1));
    if (mesh.instanceMatrix.array[i * 16 + 14] === z) return;
    mesh.instanceMatrix.array[i * 16 + 14] = z;
    mesh.instanceMatrix.needsUpdate = true;
  });
}

export interface GateModels {
  cabinet: Object3D;
  wide: Object3D;
  /** For close by, once they are here. */
  nearCabinet?: Object3D | undefined;
  nearWide?: Object3D | undefined;
}

/** Both gate lines in one model, each merged: as 102 parts they were over 40 % of the draw calls of the start view, and three draws glass twice. */
function linesOf(cabinet: Object3D, wide: Object3D) {
  return GATES.map((gate) => {
    const cabinets = gateCabinets(gate).map((at) => closed(cabinet, at));
    // The outer flap faces world +Z (the array end): local +Z (flap-a) unless turned by 180°.
    const wides = [WIDE_GATES[gate] ?? []].flat().map((at) => closed(wide, at, Math.cos(at.yaw) > 0 ? 'ticket-gate-wide-flap-a' : 'ticket-gate-wide-flap-b'));
    const flaps = laneFlaps(cabinets);
    const meshes = mergeParts([...cabinets, ...wides]);
    const group = new Group();
    group.name = gate;
    group.add(...meshes, ...flaps.map(({ mesh }) => mesh));
    return { gate, group, meshes, flaps };
  });
}

function disposeLines(lines: ReturnType<typeof linesOf>): void {
  for (const { meshes, flaps } of lines) {
    for (const mesh of meshes) mesh.geometry.dispose();
    for (const { mesh } of flaps) mesh.dispose();
  }
}

/**
 * The ticket-gate cabinets and the ticket-gate-wide of each GATE-n (GATE-1 yaw 0, GATE-2 yaw 180; placements.json), flaps
 * and leaves closed, but for the flaps of the lanes: these open for whoever walks up to them (`gateLanes.ts`). Its flaps belong to a GATE-n, so they turn red with it when it fails.
 */
export function Gates({ cabinet, wide, nearCabinet, nearWide }: GateModels) {
  const far = useMemo(() => linesOf(cabinet, wide), [cabinet, wide]);
  const near = useMemo(() => (nearCabinet && nearWide ? linesOf(nearCabinet, nearWide) : []), [nearCabinet, nearWide]);
  const lines = useMemo(() => [...far, ...near], [far, near]);
  useEffect(() => () => disposeLines(far), [far]);
  useEffect(() => () => disposeLines(near), [near]);
  useEffect(() => {
    const offs = GATES.map((gate) => registerOutline(`facility:${gate}`, lines.filter((line) => line.gate === gate).map(({ group }) => group)));
    return () => offs.forEach((off) => off());
  }, [lines]);
  const pairs = useMemo(() => near.map(({ group }, i) => standing(far[i]!.group, group)), [far, near]);
  useNearAndFar('gate', pairs);
  useFrame(() => {
    for (const { flaps } of lines) for (const part of flaps) moveFlaps(part, openLanes);
  });
  return (
    <group name="gates">
      {lines.map(({ group }) => (
        <primitive key={group.uuid} object={group} />
      ))}
    </group>
  );
}
