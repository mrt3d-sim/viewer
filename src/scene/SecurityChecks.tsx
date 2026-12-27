import { useFrame } from '@react-three/fiber';
import { useEffect, useMemo, useRef } from 'react';
import { ExtrudeGeometry, Group, MathUtils, Mesh, MeshStandardMaterial, Path, Shape, TorusGeometry, Vector2, type BufferGeometry, type Material, type Object3D } from 'three';
import { toCreasedNormals } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { canvasTexture } from '../alerts/OutageMarkers';
import { isClosed } from '../state/simTime';
import { useStationStore } from '../state/StoreProvider';
import { SECURITY_CHECKS, type Pose } from './layout';
import { mergeParts } from './mergeParts';
import { box, tube } from './shapes';
import { useReducedMotion } from './useReducedMotion';
import { COME_MS } from './warmUp';

/** All in metres, each thing round its own middle on the floor: +X is the way people walk. */
const SIDES = [-1, 1] as const;
/** Half of the cabinet, along the belt and across it. */
const [LONG, WIDE] = [0.72, 0.46];
/** Both ends of the belt, how high it runs and half its width. */
const [NEAR, FAR, BELT_Y, BELT] = [-1.55, 1.75, 0.72, 0.3];
/** The tunnel: half its width and its top. */
const [TUNNEL, TUNNEL_Y] = [0.32, 1.15];
/** The detector: half the way through it, half the thickness of its sides, half their depth, its height and that of its beam. */
const [WAY, EDGE, DEEP, HIGH, BEAM] = [0.36, 0.045, 0.24, 2.24, 0.2];
const POST_PITCH = 1.1;

const outline = (points: readonly (readonly [number, number])[]): Vector2[] => points.map(([z, y]) => new Vector2(z, y));
/** An outline across the way, `deep` along it. Its edges are blunted, so that they catch the light. */
function along(shape: Shape, deep: number): BufferGeometry {
  const edge = 0.012;
  return new ExtrudeGeometry(shape, { depth: deep - 2 * edge, bevelThickness: edge, bevelSize: edge, bevelOffset: -edge, bevelSegments: 1 }).translate(0, 0, edge - deep / 2).rotateY(Math.PI / 2);
}

type Add = (as: Mesh, ...pieces: BufferGeometry[]) => void;

function machine(add: Add, steel: Mesh, dark: Mesh): void {
  const hull = new Shape(outline([[-WIDE, 0.09], [WIDE, 0.09], [WIDE, 1.28], [WIDE - 0.08, 1.36], [0.08 - WIDE, 1.36], [-WIDE, 1.28]]));
  hull.holes.push(new Path(outline([[-TUNNEL, 0.62], [-TUNNEL, TUNNEL_Y], [TUNNEL, TUNNEL_Y], [TUNNEL, 0.62]])));
  add(steel, along(hull, 2 * LONG));
  add(dark, box([0.05 - LONG, 0, 0.05 - WIDE], [LONG - 0.05, 0.1, WIDE - 0.05]));
  add(dark, box([NEAR + 0.04, 0.64, -BELT], [FAR - 0.04, BELT_Y, BELT]));
  for (const end of [NEAR + 0.04, FAR - 0.04]) add(dark, tube([end, 0.68, -BELT], [end, 0.68, BELT], 0.04));
  for (const side of SIDES) {
    for (const [from, to] of [[NEAR + 0.03, -LONG], [LONG, FAR - 0.03]] as const) {
      add(steel, box([from, 0.62, side * (BELT + 0.03) - 0.03], [to, BELT_Y + 0.03, side * (BELT + 0.03) + 0.03]));
      const leg = from < 0 ? from + 0.1 : to - 0.1;
      add(steel, tube([leg, 0, side * BELT], [leg, 0.63, side * BELT], 0.022));
    }
    // Lids and slits, so that it is not a plain box.
    add(dark, box([-LONG + 0.02, 0.59, side * WIDE - 0.002], [LONG - 0.02, 0.6, side * WIDE + 0.002]));
    for (let i = 0; i < 4; i++) add(dark, box([0.18, 0.24 + i * 0.05, side * WIDE - 0.002], [0.56, 0.255 + i * 0.05, side * WIDE + 0.002]));
  }
  // Strips before both mouths of the tunnel, one a little before the next.
  const strip = (2 * TUNNEL) / 8;
  for (const mouth of [0.03 - LONG, LONG - 0.03]) for (let i = 0; i < 8; i++) {
    const z = -TUNNEL + i * strip;
    add(dark, box([mouth - 0.003 + (i % 2) * 0.01, BELT_Y + 0.015, z + 0.003], [mouth + 0.003 + (i % 2) * 0.01, TUNNEL_Y, z + strip - 0.003]));
  }
}

function detector(add: Add, steel: Mesh, dark: Mesh): void {
  for (const side of SIDES) {
    const z = side * (WAY + EDGE);
    for (const end of SIDES) add(steel, tube([end * DEEP, 0.02, z], [end * DEEP, HIGH, z], EDGE));
    add(steel, box([-DEEP, 0.06, z - 0.03], [DEEP, HIGH - 0.02, z + 0.03]));
    add(dark, box([-DEEP - 0.09, 0, z - 0.06], [DEEP + 0.09, 0.025, z + 0.06]));
  }
  add(steel, box([-DEEP, HIGH - BEAM, -WAY - EDGE], [DEEP, HIGH - 0.02, WAY + EDGE]));
  for (const end of SIDES) add(dark, box([end * DEEP - 0.012, HIGH - BEAM + 0.05, -0.24], [end * DEEP + 0.012, HIGH - 0.06, 0.24]));
}

function screen(add: Add, steel: Mesh, dark: Mesh): void {
  add(dark, tube([0, 0, 0], [0, 0.02, 0], 0.17));
  add(steel, tube([0, 0.02, 0], [0, 1.5, -0.03], 0.022));
  add(dark, box([-0.25, 1.46, -0.025], [0.25, 1.79, 0.02]));
}

function line(add: Add, steel: Mesh, dark: Mesh, posts: number): void {
  for (let i = 0; i < posts; i++) {
    const x = i * POST_PITCH;
    add(steel, tube([x, 0, 0], [x, 0.02, 0], 0.14), tube([x, 0.02, 0], [x, 0.94, 0], 0.028));
    add(dark, tube([x, 0.85, 0], [x, 0.96, 0], 0.036));
  }
  add(dark, box([0, 0.875, -0.002], [(posts - 1) * POST_PITCH, 0.925, 0.002]));
}

/** What stands still of both security checks: the steel of the station's own gates, and their black without its shine, so there is no new shader program for them. */
export function securityChecks(cabinet: Object3D): Mesh[] {
  const [steel, top] = ['ticket-gate-body', 'ticket-gate-top'].map((name) => cabinet.getObjectByName(name) as Mesh) as [Mesh, Mesh];
  const dark = Object.assign(top.clone(), { material: Object.assign((top.material as MeshStandardMaterial).clone(), { roughness: 0.9 }) });
  const placed = ({ position, yaw }: Pose, build: (add: Add) => void): Group => {
    const group = new Group();
    build((as, ...pieces) => {
      for (const piece of pieces) group.add(Object.assign(new Mesh(piece, as.material), { castShadow: as.castShadow, receiveShadow: as.receiveShadow }));
    });
    group.position.set(...position);
    group.rotation.y = yaw;
    return group;
  };
  return mergeParts(
    SECURITY_CHECKS.flatMap((check) => [
      placed(check.machine, (add) => machine(add, steel, dark)),
      placed(check.detector, (add) => detector(add, steel, dark)),
      placed(check.screen, (add) => screen(add, steel, dark)),
      ...check.lines.map((first, i) => placed(first, (add) => line(add, steel, dark, i === 0 ? 4 : 2))),
    ]),
  );
}

/** Where a bag is laid on the belt, and where it waits for its owner. */
const [LAID, WAITS] = [NEAR + 0.32, FAR - 0.32];
/** `assumption`, by eye. In real time, like the steps of the escalators: at 60x a bag would only flicker. */
const BELT_MPS = 0.2;
const COME_S = COME_MS / 1000;
const WAIT_S = 3;
export const ROUND_S = 2 * COME_S + (WAITS - LAID) / BELT_MPS + WAIT_S;

/** One bag after the other: which round of the belt it is, how far along the belt the bag is, and how much of it is there. It comes and goes softly, before and behind the tunnel. */
export function bagAt(seconds: number): { round: number; along: number; there: number } {
  const t = seconds % ROUND_S;
  return { round: Math.floor(seconds / ROUND_S), along: MathUtils.clamp(LAID + (t - COME_S) * BELT_MPS, LAID, WAITS), there: Math.min(1, t / COME_S, (ROUND_S - t) / COME_S) };
}

/** A rectangle with round corners: `far` is the radius of those at +X, `near` that of the others. */
function rounded(long: number, wide: number, far: number, near = far): Shape {
  const shape = new Shape();
  for (const [x, y, r, from] of [[1, 1, far, 0], [-1, 1, near, 0.5], [-1, -1, near, 1], [1, -1, far, 1.5]] as const) {
    shape.absarc(x * (long / 2 - r), y * (wide / 2 - r), r, from * Math.PI, (from + 0.5) * Math.PI);
  }
  return shape;
}

/** An outline from the side, `deep` across the belt, every edge round: an edge of a few millimetres in one step. */
const upright = (outline: Shape, deep: number, edge: number): BufferGeometry =>
  toCreasedNormals(
    new ExtrudeGeometry(outline, { depth: deep - 2 * edge, bevelThickness: edge, bevelSize: edge, bevelOffset: -edge, bevelSegments: edge > 0.01 ? 3 : 1, curveSegments: 3 }),
  ).translate(0, 0, edge - deep / 2);
/** An outline from above, `high`, that lies on 0. */
const lying = (outline: Shape, high: number, edge: number): BufferGeometry => upright(outline, high, edge).rotateX(-Math.PI / 2).translate(0, high / 2, 0);
/** A handle that stands `out` towards +X. */
const handle = (wide: number, out: number): BufferGeometry => new TorusGeometry(wide / 2, 0.009, 6, 12, Math.PI).rotateZ(-Math.PI / 2).rotateX(Math.PI / 2).scale((2 * out) / wide, 1, 1);

/** A bag that lies on 0: what has its own colour and what is dark, a mesh for each of `materials`. `turn`: as somebody has laid it on the belt. Forms and sizes are an `assumption`, by eye. */
const bag = (materials: readonly Material[], own: BufferGeometry[], dark: BufferGeometry[], turn = 0): Mesh[] =>
  mergeParts([own, dark].flatMap((pieces, i) => pieces.map((piece) => new Mesh(piece.rotateY(turn), materials[i]))));

/** A small cabin case with ribs and a zip round it. Its two wheels go to the gates; one handle is at the other end, one on its side. */
function suitcase(materials: readonly Material[]): Mesh[] {
  const ribs = [-0.12, -0.06, 0, 0.06, 0.12].map((z) => upright(rounded(0.488, 0.198, 0.04), 0.026, 0.006).translate(0, 0.099, z));
  const zip = lying(rounded(0.492, 0.356, 0.053), 0.014, 0.003).translate(0, 0.092, 0);
  const wheels = SIDES.map((side) => upright(rounded(0.056, 0.056, 0.0279), 0.036, 0.006).translate(0.252, 0.028, side * 0.13));
  const handles = [handle(0.16, 0.045).rotateY(Math.PI).translate(-0.24, 0.099, 0), handle(0.13, 0.03).rotateY(Math.PI / 2).translate(0, 0.099, -0.175)];
  return bag(materials, [lying(rounded(0.48, 0.35, 0.05), 0.19, 0.03).translate(0, 0.004, 0), ...ribs], [zip, ...wheels, ...handles]);
}

/** On its back: the pocket with its zip on top, a shoulder strap on each side, two bands, and the loop at the round end. */
function backpack(materials: readonly Material[]): Mesh[] {
  const pocket = lying(rounded(0.25, 0.25, 0.075, 0.045), 0.09, 0.03).translate(-0.08, 0.09, 0);
  const straps = SIDES.map((side) => new TorusGeometry(0.14, 0.009, 6, 18, Math.PI).scale(1.2, 1, 2.2).rotateX((side * Math.PI) / 2).translate(0.02, 0.02, side * 0.105));
  const zip = lying(rounded(0.256, 0.256, 0.078, 0.048), 0.008, 0.003).translate(-0.08, 0.157, 0);
  const bands = SIDES.map((side) => upright(rounded(0.46, 0.156, 0.05), 0.024, 0.003).translate(0, 0.078, side * 0.075));
  return bag(materials, [lying(rounded(0.45, 0.31, 0.13, 0.05), 0.15, 0.05), pocket], [zip, ...bands, ...straps, handle(0.09, 0.05).translate(0.215, 0.035, 0)], -0.95);
}

const BAGS = [
  ['suitcase', '#7D4638', suitcase],
  ['backpack', '#857C6E', backpack],
] as const;

/** Stands for a bag under the loading screen, so that its shader program is compiled and first drawn with all the others. Nothing at all would not do: three makes another program for a form without normals. */
const speck = (materials: readonly Material[]): Mesh[] => mergeParts(materials.map((material) => new Mesh(box([0, 0, 0], [0.01, 0.01, 0.01]), material)));

/** What the machine sees of the suitcase, in the colours of such screens. Nothing on it can be read. */
function drawScan(ctx: CanvasRenderingContext2D): void {
  ctx.fillStyle = '#E3E9E8';
  ctx.fillRect(0, 0, 128, 128);
  ctx.globalCompositeOperation = 'multiply';
  for (const [color, x, y, wide, high, round] of [
    ['#E9B27C', 22, 38, 84, 64, 14],
    ['#E3A263', 46, 24, 36, 20, 9],
    ['#8FB98A', 34, 56, 26, 34, 6],
    ['#7F9CC4', 70, 50, 9, 40, 4],
    ['#9DBE92', 84, 70, 14, 20, 5],
    ['#7F9CC4', 30, 100, 12, 9, 4],
    ['#7F9CC4', 86, 100, 12, 9, 4],
  ] as const) {
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.roundRect(x, y, wide, high, round);
    ctx.fill();
  }
}

/**
 * Before each gate line one walks through a detector while the bag goes through a machine beside it (docs/notes.md). They have no ID and no state, like the gates to the
 * buses. The people at them are in Crowd.tsx. `covered`: the loading screen lies over it.
 */
export function SecurityChecks({ cabinet, covered }: { cabinet: Object3D; covered: boolean }) {
  const store = useStationStore();
  const reduced = useReducedMotion();
  const meshes = useMemo(() => securityChecks(cabinet), [cabinet]);
  const scan = useMemo(() => canvasTexture(drawScan), []);
  const cloths = useMemo(() => BAGS.map(([, color]) => [color, '#2A2523'].map((color) => new MeshStandardMaterial({ color, roughness: 0.85, transparent: true }))), []);
  // Bags take longer to make than all the rest here. So the first picture does not wait for them: they come while the loading screen fades.
  const luggage = useMemo(() => BAGS.map(([, , make], kind) => (covered ? speck : make)(cloths[kind]!)), [covered, cloths]);
  const bags = useRef<(Group | null)[]>([]);
  const pictures = useRef<(Mesh | null)[]>([]);
  // A page that opens while the simulation is paused has a bag on the belt too.
  const seconds = useRef(COME_S);
  useEffect(
    () => () => {
      for (const mesh of meshes) mesh.geometry.dispose();
      (meshes[1]!.material as MeshStandardMaterial).dispose();
    },
    [meshes],
  );
  useEffect(
    () => () => {
      scan.dispose();
      for (const material of cloths.flat()) material.dispose();
    },
    [scan, cloths],
  );
  useEffect(
    () => () => {
      for (const { geometry } of luggage.flat()) geometry.dispose();
    },
    [luggage],
  );
  useFrame((_, delta) => {
    const snapshot = store.getState().station?.snapshot;
    if (snapshot && !snapshot.clock.paused) seconds.current += delta;
    const open = !(snapshot && isClosed(snapshot));
    for (const picture of pictures.current) if (picture) picture.visible = open;
    // With less motion one bag waits for its owner.
    const { round, along, there } = bagAt(reduced.current ? ROUND_S - COME_S : seconds.current);
    for (const material of cloths.flat()) material.opacity = there;
    bags.current.forEach((group, i) => {
      if (!group) return;
      group.position.x = along;
      group.visible = open && there > 0;
      // In turn, and never the same one at both checks.
      group.children.forEach((bag, kind) => (bag.visible = kind === (round + i) % 2));
    });
  });
  return (
    <group name="security-checks">
      {meshes.map((mesh) => (
        <primitive key={mesh.uuid} object={mesh} />
      ))}
      {SECURITY_CHECKS.map(({ machine, screen }, i) => (
        <group key={machine.position[0]}>
          <group position={machine.position} rotation-y={machine.yaw}>
            <group ref={(group) => void (bags.current[i] = group)} name="bag" position-y={BELT_Y}>
              {BAGS.map(([name], kind) => (
                <group key={name} name={name}>
                  {luggage[kind]!.map(({ geometry, material }, part) => (
                    <mesh key={part} geometry={geometry} material={material} receiveShadow />
                  ))}
                </group>
              ))}
            </group>
          </group>
          <group position={screen.position} rotation-y={screen.yaw}>
            <mesh ref={(mesh) => void (pictures.current[i] = mesh)} name="scan" position={[0, 1.625, 0.022]}>
              <planeGeometry args={[0.45, 0.28]} />
              <meshBasicMaterial map={scan} transparent />
            </mesh>
          </group>
        </group>
      ))}
    </group>
  );
}
