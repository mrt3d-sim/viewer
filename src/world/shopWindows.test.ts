import { DirectionalLight, Group, Mesh, Scene, Vector2, type PerspectiveCamera, type WebGLRenderer } from 'three';
import { afterEach, describe, expect, it } from 'vitest';
import { PRESETS } from '../camera/presets';
import { COME_MS } from '../scene/warmUp';
import { LANDMARK_PARTS } from './landmarks';
import { BEHIND_PANES, shopUniforms, StreetPicture } from './shopWindows';

const { streetPicture, streetSeen } = shopUniforms;

/** A street with somebody in it, and what is drawn of it: one line for each side of the picture. */
function street(renderable = true) {
  const scene = new Scene();
  const put = (name: string, into: Group | Scene = scene): Mesh => {
    const mesh = Object.assign(new Mesh(), { name });
    into.add(mesh);
    return mesh;
  };
  const [world, objects, station] = [new Group(), new Group(), new Group()];
  world.add(objects);
  scene.add(world, station);
  const sun = new DirectionalLight();
  station.add(sun);
  put('platform', station);
  for (const name of ['sky', 'ground', 'landmarks']) put(name, world);
  for (const name of ['street', 'trees-far-1', 'cars', 'walk-crowd-office', 'glow']) put(name, objects);
  objects.getObjectByName('glow')!.visible = false;
  const drawn: { side: number; near: number; shown: string[]; sun: boolean; maps: boolean; readable: boolean }[] = [];
  let side = -1;
  const gl = {
    extensions: { has: () => renderable },
    shadowMap: { autoUpdate: true },
    getRenderTarget: () => null,
    setRenderTarget: (_: unknown, face = -1) => (side = face),
    render(of: Scene, { near }: PerspectiveCamera) {
      const shown: string[] = [];
      let lit = false;
      of.traverseVisible((o) => {
        if (o instanceof Mesh) shown.push(o.name);
        lit ||= o === sun;
      });
      drawn.push({ side, near, shown, sun: lit, maps: gl.shadowMap.autoUpdate, readable: streetPicture.value !== null });
    },
  };
  const picture = new StreetPicture(gl as unknown as WebGLRenderer, true);
  const everything = (): string[] => {
    const all: string[] = [];
    scene.traverseVisible((o) => void all.push(o.name));
    return all;
  };
  return { scene, gl, drawn, picture, everything, target: () => side };
}

let open: StreetPicture | undefined;
afterEach(() => open?.dispose());

describe('the picture of the street in the tall panes beside the start view', () => {
  it('is taken where the eye of that view lies in their mirror, and nothing of the house stands before it', () => {
    const at = ([x, , z]: readonly [number, number, number]): Vector2 => new Vector2(x, -z);
    const [eye, place] = [at(PRESETS['street-a'].eye), at(BEHIND_PANES)];
    const walls = LANDMARK_PARTS.filter((p) => p.look.foot).flatMap(({ outline }) =>
      outline.map((a, i) => {
        const b = outline[(i + 1) % outline.length]!;
        const along = b.clone().sub(a).normalize();
        return { a, b, along, out: new Vector2(along.y, -along.x) };
      }),
    );
    const beside = walls.filter(({ a, b, along, out }) => eye.clone().sub(a).dot(out) > 0 && eye.clone().sub(a).dot(along) > 0 && eye.clone().sub(b).dot(along) < 0);
    const [wall] = beside.sort((p, q) => eye.clone().sub(p.a).dot(p.out) - eye.clone().sub(q.a).dot(q.out));
    const mirrored = eye.clone().addScaledVector(wall!.out, -2 * eye.clone().sub(wall!.a).dot(wall!.out));
    expect(mirrored.distanceTo(place)).toBeLessThan(0.3);
    expect(BEHIND_PANES[1]).toBe(PRESETS['street-a'].eye[1]);

    // A wall is drawn only from its outer side.
    const { drawn, scene, picture } = street();
    (open = picture).take(scene, 720, 0, false);
    const length = wall!.a.distanceTo(wall!.b);
    for (let s = 1; s < length; s += 2) {
      const pane = wall!.a.clone().addScaledVector(wall!.along, s);
      const way = pane.clone().sub(place);
      for (const { a, b, out } of walls) {
        const share = a.clone().sub(place).dot(out) / way.dot(out);
        if (place.clone().sub(a).dot(out) <= 0 || !(share > 0 && share < 0.999)) continue;
        const hit = place.clone().addScaledVector(way, share);
        if (hit.clone().sub(a).dot(hit.clone().sub(b)) < 0) expect(share * way.length(), `behind the pane at ${s} m`).toBeLessThan(drawn[0]!.near);
      }
    }
  });

  it('shows what stands and is to be seen, in the light of the street, one side a frame, and leaves everything as it was', () => {
    const { scene, gl, drawn, picture, everything, target } = street();
    open = picture;
    const before = everything();
    for (let i = 0; i < 9; i++) picture.take(scene, 458, 1000 + i, true);
    expect(drawn.map((d) => d.side)).toEqual([0, 1, 2, 3, 4, 5]);
    for (const d of drawn) expect(d).toMatchObject({ shown: ['street', 'trees-far-1', 'sky', 'ground', 'landmarks'], sun: true, maps: false, readable: false });
    expect(everything()).toEqual(before);
    expect([gl.shadowMap.autoUpdate, target()]).toEqual([true, -1]);
    expect(streetPicture.value).not.toBeNull();
  });

  it('comes in softly once all of it is there, at once where people ask for less motion', () => {
    const { scene, picture } = street();
    for (let i = 0; i < 5; i++) picture.take(scene, 458, 1000 + i, true);
    expect(streetSeen.value).toBe(0);
    picture.take(scene, 458, 1005, true);
    picture.take(scene, 458, 1005 + COME_MS / 2, true);
    expect(streetSeen.value).toBeCloseTo(0.5);
    picture.take(scene, 458, 1006 + COME_MS / 2, false);
    expect(streetSeen.value).toBe(1);
    picture.dispose();
    expect([streetPicture.value, streetSeen.value]).toEqual([null, 0]);
  });

  it('is taken again when the light has changed, and stays in the panes meanwhile', () => {
    const { scene, drawn, picture } = street();
    open = picture;
    for (let i = 0; i < 8; i++) picture.take(scene, 455, 1000 + i, false);
    for (const minute of [456, 459]) picture.take(scene, minute, 2000, false);
    expect(drawn).toHaveLength(6);
    for (let i = 0; i < 8; i++) {
      picture.take(scene, 460, 3000 + i, false);
      expect([streetPicture.value !== null, streetSeen.value]).toEqual([true, 1]);
    }
    expect(drawn).toHaveLength(12);
  });
});
