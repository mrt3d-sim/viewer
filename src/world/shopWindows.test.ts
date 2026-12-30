import { DirectionalLight, Group, HalfFloatType, Mesh, Scene, UnsignedInt101111Type, Vector2, Vector3, type PerspectiveCamera, type WebGLCubeRenderTarget, type WebGLRenderer } from 'three';
import { afterEach, describe, expect, it } from 'vitest';
import { PRESETS } from '../camera/presets';
import { SKY_RADIUS } from '../scene/Lighting';
import { COME_MS } from '../scene/warmUp';
import { LANDMARK_PARTS } from './landmarks';
import { BEHIND_PANES, shopUniforms, StreetPicture } from './shopWindows';

const { streetPicture, streetSeen } = shopUniforms;

/** A street with somebody in it, and what is drawn of it: one line for each side of the picture. */
function street({ renderable = true, phone = true } = {}) {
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
  put('SHELL-street', station);
  for (const name of ['sky', 'ground', 'landmarks']) put(name, world);
  const sky = scene.getObjectByName('sky')!;
  sky.position.set(30, 20, -21);
  for (const name of ['street', 'trees-far-1', 'cars', 'walk-crowd-office', 'glow']) put(name, objects);
  objects.getObjectByName('glow')!.visible = false;
  const drawn: { side: number; near: number; far: number; at: number[]; way: number[]; sky: number[]; shown: string[]; sun: boolean; maps: boolean; readable: boolean; smaller: boolean }[] = [];
  let side = -1;
  let into: WebGLCubeRenderTarget | null = null;
  const gl = {
    extensions: { has: () => renderable },
    shadowMap: { autoUpdate: true },
    getRenderTarget: () => null,
    setRenderTarget(target: WebGLCubeRenderTarget | null, face = -1) {
      side = face;
      into = target ?? into;
    },
    render(of: Scene, { near, far, matrixWorld }: PerspectiveCamera) {
      const shown: string[] = [];
      let lit = false;
      of.traverseVisible((o) => {
        if (o instanceof Mesh) shown.push(o.name);
        lit ||= o === sun;
      });
      drawn.push({
        side,
        near,
        far,
        // As the renderer has them, which does not work them out for a camera that hangs in another object.
        at: new Vector3().setFromMatrixPosition(matrixWorld).toArray(),
        way: new Vector3(0, 0, -1).transformDirection(matrixWorld).toArray().map(Math.round),
        sky: sky.position.toArray(),
        shown,
        sun: lit,
        maps: gl.shadowMap.autoUpdate,
        readable: streetPicture.value !== null,
        smaller: into!.texture.mipmapsAutoUpdate,
      });
    },
  };
  const picture = new StreetPicture(gl as unknown as WebGLRenderer, phone);
  const everything = (): string[] => {
    const all: string[] = [];
    scene.traverseVisible((o) => void all.push(o.name));
    return all;
  };
  return { scene, sky, gl, drawn, picture, everything, target: () => side, into: () => into! };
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
    open = picture;
    for (let i = 0; i < 7; i++) picture.take(scene, 720, i, false);
    for (const { at } of drawn) expect(at).toEqual([...BEHIND_PANES]);
    expect(drawn.map(({ way }) => way + '')).toEqual(['1,0,0', '-1,0,0', '0,1,0', '0,-1,0', '0,0,1', '0,0,-1']);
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
    const { scene, sky, gl, drawn, picture, everything, target } = street();
    open = picture;
    const before = everything();
    for (let i = 0; i < 9; i++) picture.take(scene, 458, 1000 + i, true);
    expect(drawn.map((d) => d.side)).toEqual([0, 1, 2, 3, 4, 5]);
    for (const d of drawn) expect(d).toMatchObject({ shown: ['street', 'trees-far-1', 'sky', 'ground', 'landmarks', 'SHELL-street'], sun: true, maps: false, readable: false });
    expect(drawn.map((d) => d.smaller), 'its smaller sizes are made once').toEqual([false, false, false, false, false, true]);
    expect(everything()).toEqual(before);
    expect(sky.position.toArray(), 'the sky is back round the visitor').toEqual([30, 20, -21]);
    expect([gl.shadowMap.autoUpdate, target()]).toEqual([true, -1]);
    expect(streetPicture.value).not.toBeNull();
  });

  it('has all of the sky in it, wherever the visitor is, whom that goes with', () => {
    const { scene, drawn, picture } = street();
    open = picture;
    for (let i = 0; i < 7; i++) picture.take(scene, 1200, i, false);
    for (const { sky, far } of drawn) {
      expect(sky).toEqual([...BEHIND_PANES]);
      expect(far).toBeGreaterThan(SKY_RADIUS);
    }
  });

  it('puts everything back when a side cannot be drawn, and goes on with the next one', () => {
    const { scene, sky, gl, drawn, picture, everything, target } = street();
    open = picture;
    const before = everything();
    picture.take(scene, 458, 1000, true);
    const { render } = gl;
    gl.render = () => {
      throw new Error('the graphics chip is gone');
    };
    expect(() => picture.take(scene, 458, 1001, true)).toThrow('is gone');
    expect([everything(), sky.position.x, target(), gl.shadowMap.autoUpdate]).toEqual([before, 30, -1, true]);
    gl.render = render;
    for (let i = 0; i < 9; i++) picture.take(scene, 458, 1002 + i, true);
    expect(drawn.map((d) => d.side)).toEqual([1, 2, 3, 4, 5]);
  });

  it('is smaller on a phone, and there in other bytes where the graphics chip cannot draw into those', () => {
    for (const [phone, renderable, size, type] of [[false, true, 1024, UnsignedInt101111Type], [true, true, 512, UnsignedInt101111Type], [true, false, 512, HalfFloatType]] as const) {
      const { scene, picture, into } = street({ phone, renderable });
      for (let i = 0; i < 2; i++) picture.take(scene, 458, i, false);
      expect([into().width, into().texture.type, into().texture.generateMipmaps]).toEqual([size, type, true]);
      picture.dispose();
    }
  });

  it('comes in softly once all of it is there, at once where people ask for less motion', () => {
    const { scene, picture } = street();
    for (let i = 0; i < 6; i++) picture.take(scene, 458, 1000 + i, true);
    expect(streetSeen.value).toBe(0);
    picture.take(scene, 458, 1005, true);
    picture.take(scene, 458, 1005 + COME_MS / 2, true);
    expect(streetSeen.value).toBeCloseTo(0.5);
    picture.take(scene, 458, 1006 + COME_MS / 2, false);
    expect(streetSeen.value).toBe(1);
    picture.dispose();
    expect([streetPicture.value, streetSeen.value]).toEqual([null, 0]);
  });

  it('is taken again when the light has changed, after the maps of the sun, and stays in the panes meanwhile', () => {
    const { scene, drawn, picture } = street();
    open = picture;
    for (let i = 0; i < 8; i++) picture.take(scene, 455, 1000 + i, false);
    for (const minute of [456, 459]) picture.take(scene, minute, 2000, false);
    expect(drawn).toHaveLength(6);
    picture.take(scene, 460, 3000, true);
    expect(drawn, 'the maps come at the end of this frame').toHaveLength(6);
    for (let i = 1; i < 8; i++) {
      picture.take(scene, 460, 3000 + i, true);
      expect([streetPicture.value !== null, streetSeen.value]).toEqual([true, 1]);
    }
    expect(drawn).toHaveLength(12);
  });
});
