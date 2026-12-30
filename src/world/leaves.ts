import { Color, Euler, InstancedMesh, MathUtils, Matrix4, Quaternion, Vector3, type Material } from 'three';
import { mulberry32 } from '../crowd/mulberry32';
import { CLIMB_M, Obstacles, rectangle, type Obstacle } from '../obstacles/obstacles';
import { WIND } from '../scene/skyLook';
import { STATION_BOXES } from './busStation';
import { heightAt } from './forecourts';
import { STANDING } from './guideStrip';
import { solidHouses } from './landmarks';
import { SHINE, Solid } from './solid';
import street from './street.json';
import { gustAt } from './wind';

/** So many leaves at most, in the air and on the ground. */
const MOST = 64;
/** In the air near the camera: in a lull and in a gust. One comes off for each that has come down, a little later. */
const IN_AIR = [6, 15] as const;
const APART_S = 0.2;
/** Only so near one sees a leaf fall, and from so high in a crown, metres. */
const NEAR_M = 26;
const FROM_M = [3.2, 6.5] as const;
/** How fast it sinks and how fast the wind takes it along in a lull and in a gust, metres a second; how long it lies. All of them an `assumption`. */
const SINKS = [0.75, 1.25] as const;
const DRIFTS = [0.35, 2.6] as const;
const LIES_S = [6, 14] as const;
/** Comes and goes within so long, too small to see it. */
const GROWS_S = 0.4;
/** The camera has jumped, and the picture before says nothing. */
const JUMP_M = 12;

/** Houses and roofs, through which none may be seen to fall. */
export const CLOSED = new Obstacles([...[...STANDING, ...STATION_BOXES].map((box): Obstacle => ({ name: 'roof', at: rectangle(box), low: 0, high: box.top })), ...solidHouses(street)]);
/** As far as a gust takes one while it goes: so far before a wall or a roof it begins to. */
const CLEAR_M = GROWS_S * (DRIFTS[1] + 0.8);
const tooNear = ({ x, y, z }: Vector3): boolean => CLOSED.inTheWay(x, y - CLEAR_M - CLIMB_M, z, { r: CLEAR_M, tall: CLEAR_M + CLIMB_M }) !== null;

const NONE = new Matrix4().makeScale(0, 0, 0);
const TINTS = ['#8C7A36', '#6F7A38', '#A08A45', '#77562D', '#5D7034'].map((c) => new Color(c));

interface Leaf {
  at: Vector3;
  sinks: number;
  size: number;
  /** Seconds it is there, since when it lies, and when it will be gone. */
  age: number;
  lies: number | null;
  ends: number;
  swing: number;
  turn: number;
}

/** A leaf round 0 with both its sides, bent along its rib. */
function shape(): Solid {
  const s = new Solid();
  const [stem, tip] = [[-0.055, 0.004, 0], [0.06, 0.008, 0]] as const;
  for (const e of [1, -1] as const) {
    const [low, high] = [[-0.02, 0.012, 0.026 * e], [0.025, 0.014, 0.022 * e]] as const;
    if (e > 0) s.quad(stem, low, high, tip, '#FFFFFF', undefined, SHINE.litter).quad(tip, high, low, stem, '#D8D8C8', undefined, SHINE.litter);
    else s.quad(stem, tip, high, low, '#F2F2EA', undefined, SHINE.litter).quad(low, high, tip, stem, '#CFCFC0', undefined, SHINE.litter);
  }
  return new Solid().put(s, [0, 0, 0]);
}

export interface Leaves {
  mesh: InstancedMesh;
  /** `eye`: where the camera is, over the ground of the streets. Null where people ask for less motion: none falls. */
  move(seconds: number | null, eye: Vector3): void;
}

/**
 * Now and then a leaf comes off a tree near the camera, more of them in a gust. It turns while it falls, drifts with the wind and lies for a while. `trees`: x and z of each. Decoration, not data.
 */
export function fallingLeaves(material: Material, trees: readonly (readonly [number, number])[]): Leaves {
  const mesh = new InstancedMesh(shape().geometry(), material, MOST);
  mesh.name = 'leaves';
  mesh.frustumCulled = false;
  mesh.receiveShadow = true;
  for (let i = 0; i < MOST; i++) mesh.setColorAt(i, TINTS[i % TINTS.length]!);
  const rand = mulberry32(61);
  const some = ([from, to]: readonly [number, number]): number => MathUtils.lerp(from, to, rand());
  /** Each keeps its place in the list, and so its tint, until it is gone. */
  const list: (Leaf | undefined)[] = Array.from({ length: MOST }, () => undefined);
  const last = { seconds: NaN, eye: new Vector3(NaN, 0, 0), due: 0 };

  /** From a crown near by, or, where none stands, from one farther up the wind. `down`: how far it has fallen already, 0 to 1. */
  const comesOff = (eye: Vector3, down: number): void => {
    const free = list.indexOf(undefined);
    if (free < 0) return;
    const near = trees.filter(([x, z]) => Math.hypot(x - eye.x, z - eye.z) < NEAR_M);
    // Beside a wall most places are too near to it.
    for (let tries = 0; tries < 12; tries++) {
      const tree = near[Math.floor(rand() * near.length)];
      const [a, r] = [rand() * 2 * Math.PI, 2.2 * Math.sqrt(rand())];
      const [x, z] = tree && rand() < 0.75 ? [tree[0] + r * Math.cos(a), tree[1] + r * Math.sin(a)] : [eye.x + (3 + 6 * r) * Math.cos(a), eye.z + (3 + 6 * r) * Math.sin(a)];
      const at = new Vector3(x, heightAt(x, z) + some(FROM_M) * (1 - down), z);
      if (tooNear(at)) continue;
      list[free] = { at, sinks: some(SINKS), size: some([0.75, 1.3]), age: 0, lies: null, ends: Infinity, swing: rand() * 6.28, turn: rand() * 6.28 };
      return;
    }
  };

  const [place, turn, scale, way] = [new Matrix4(), new Quaternion(), new Vector3(), new Euler()];
  return {
    mesh,
    move(seconds, eye) {
      const high = eye.y - heightAt(eye.x, eye.z);
      mesh.visible = seconds !== null && high > -1 && high < NEAR_M;
      if (seconds === null || !mesh.visible) {
        last.seconds = NaN;
        return;
      }
      const gust = gustAt(eye.x, eye.z, seconds);
      const wanted = MathUtils.lerp(...IN_AIR, gust);
      const jump = !(eye.distanceTo(last.eye) < JUMP_M) || !(Math.abs(seconds - last.seconds) < 5);
      const step = jump ? 0 : MathUtils.clamp(seconds - last.seconds, 0, 0.1);
      last.seconds = seconds;
      last.eye.copy(eye);
      if (jump) {
        list.fill(undefined);
        last.due = 0;
        for (let i = 0; i < wanted; i++) comesOff(eye, rand() * 0.9);
      }
      last.due -= step;
      if (last.due <= 0 && list.filter((leaf) => leaf?.lies === null).length < Math.floor(wanted)) {
        comesOff(eye, 0);
        last.due = APART_S;
      }

      for (const leaf of list) {
        if (!leaf) continue;
        leaf.age += step;
        if (leaf.lies !== null) continue;
        const blows = gustAt(leaf.at.x, leaf.at.z, seconds);
        const drift = step * MathUtils.lerp(...DRIFTS, blows);
        const swing = leaf.swing + leaf.age * 2.7;
        const { x, z } = leaf.at;
        leaf.at.x += WIND.x * drift + step * 0.55 * Math.cos(swing);
        leaf.at.z += WIND.y * drift + step * 0.55 * Math.sin(swing * 0.83);
        // It glides: slower where it swings to the side, and a gust holds it up.
        leaf.at.y -= step * leaf.sinks * (1 - 0.45 * Math.sin(swing) - 0.35 * blows);
        if (tooNear(leaf.at)) leaf.ends = Math.min(leaf.ends, leaf.age + GROWS_S);
        // The side of what is paved higher holds it up: it comes down along that.
        if (heightAt(leaf.at.x, leaf.at.z) > leaf.at.y + 0.1) [leaf.at.x, leaf.at.z] = [x, z];
        const ground = heightAt(leaf.at.x, leaf.at.z) + 0.006;
        if (leaf.at.y > ground) continue;
        leaf.at.y = ground;
        leaf.lies = leaf.age;
        leaf.ends = Math.min(leaf.ends, leaf.age + some(LIES_S));
      }
      list.forEach((leaf, i) => {
        if (!leaf) return mesh.setMatrixAt(i, NONE);
        const { at, size, age, lies, ends, swing, turn: from } = leaf;
        if (age > ends || Math.hypot(at.x - eye.x, at.z - eye.z) > 1.5 * NEAR_M) {
          list[i] = undefined;
          return mesh.setMatrixAt(i, NONE);
        }
        const falls = lies ?? age;
        const flat = lies === null ? 1 : Math.max(0, 1 - (age - lies) / 0.3);
        way.set(flat * 0.9 * Math.sin(swing + falls * 2.7), from + falls * 1.9, flat * (0.5 + falls * 3.1 + swing), 'YXZ');
        const grows = Math.min(1, age / GROWS_S, (ends - age) / GROWS_S);
        mesh.setMatrixAt(i, place.compose(at, turn.setFromEuler(way), scale.setScalar(size * grows)));
      });
      mesh.instanceMatrix.needsUpdate = true;
    },
  };
}
