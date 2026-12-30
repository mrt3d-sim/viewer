import { BoxGeometry, Group, InstancedMesh, Matrix4, Mesh, MeshBasicMaterial, Object3D, Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import { Many } from './many';
import { NEAR_M, SHADOW_LAYER } from './nearAndFar';
import { shadowWatch } from './shadowWatch';

/** A door 2 m wide: a post, and a leaf whose panel is half a metre beside its middle. */
function door(name: string): Object3D {
  const mesh = (part: string) => Object.assign(new Mesh(new BoxGeometry(0.2, 2, 0.1), new MeshBasicMaterial()), { name: `${name}-${part}`, castShadow: true });
  const [post, panel] = [mesh('post'), mesh('panel')];
  post.position.x = -1;
  panel.position.x = 0.5;
  return new Group().add(post, Object.assign(new Group(), { name: 'leaf' }).add(panel));
}

const X = [0, 10, 20];
/** The last one is turned round. */
const make = () => {
  const leaves = X.map(() => ({ object: new Object3D(), closedX: 0, slideDistance: 1 }));
  const places = X.map((x, i) => new Matrix4().makeRotationY(i === 2 ? Math.PI : 0).setPosition(x, 0, 0));
  return { leaves, many: new Many('door', door('far'), door('near'), places, new Map([['leaf', leaves]])) };
};

/** Where each part stands that the camera draws, or that the light sees. */
function standing(many: Many, layer = 0): Record<string, number[]> {
  const out: Record<string, number[]> = {};
  many.group.traverse((o) => {
    if (!(o instanceof InstancedMesh) || !o.visible || !o.layers.isEnabled(layer)) return;
    const at = new Matrix4();
    out[o.name] = Array.from({ length: o.count }, (_, i) => (o.getMatrixAt(i, at), Number(at.elements[12]!.toFixed(3))));
  });
  return out;
}

const before = (x: number, metres = 1) => new Vector3(x, 0, metres);

describe('Many', () => {
  it('draws each of them once, those by the camera with the model for close by, and throws the shadow of all with the one for afar', () => {
    const { many } = make();
    const shadow = { 'far-post': [-1, 9, 21], 'far-panel': [0.5, 10.5, 19.5] };
    expect(standing(many)).toEqual(shadow);
    many.update(before(10), 1, true);
    expect(standing(many)).toEqual({ 'far-post': [-1, 21], 'far-panel': [0.5, 19.5], 'near-post': [9], 'near-panel': [10.5] });
    expect(standing(many, SHADOW_LAYER)).toEqual(shadow);
    many.update(before(10), 10, true);
    expect(standing(many), 'in a very fine picture').toEqual({ 'near-post': [-1, 9, 21], 'near-panel': [0.5, 10.5, 19.5] });
    many.update(before(10, 100), 1, true);
    expect(standing(many)).toEqual(shadow);
  });

  it('has the leaves in both models and in the shadow where they stand just then', () => {
    const { many, leaves } = make();
    leaves.forEach(({ object }, i) => object.position.setX([0, 0.25, 0.75][i]!));
    many.update(before(10), 1, true);
    expect(standing(many)).toMatchObject({ 'far-panel': [0.5, 18.75], 'near-panel': [10.75], 'far-post': [-1, 21] });
    expect(standing(many, SHADOW_LAYER)).toMatchObject({ 'far-panel': [0.5, 10.75, 18.75] });
    many.update(before(10, 100), 1, true);
    expect(standing(many)).toMatchObject({ 'far-panel': [0.5, 10.75, 18.75] });
  });

  it('has a leaf where it stands from the first picture on, when the model for close by comes to an open door', () => {
    const { leaves } = make();
    leaves[0]!.object.position.x = 1;
    const many = new Many('door', door('far'), door('near'), [new Matrix4()], new Map([['leaf', leaves.slice(0, 1)]]));
    expect(standing(many)).toEqual({ 'far-post': [-1], 'far-panel': [1.5] });
  });

  it('is left alone while nothing slides, and only a leaf that slides has its shadow drawn again', () => {
    const { many, leaves } = make();
    const versions = () => many.group.getObjectsByProperty('isInstancedMesh', true).map((o) => (o as InstancedMesh).instanceMatrix.version);
    const changed = shadowWatch();
    const shadows = () => changed(many.group, [-Infinity, Infinity]);
    shadows();
    many.update(before(10), 1, true);
    expect(shadows()).toBe(false);
    const stood = versions();
    many.update(before(10.5), 1, true);
    expect(versions()).toEqual(stood);
    leaves[1]!.object.position.x = 0.5;
    many.update(before(10.5), 1, true);
    expect(shadows()).toBe(true);
  });

  it('stays with the model for afar until the programs are there, and where there is no other', () => {
    const { many } = make();
    many.update(before(10), 1, false);
    expect(Object.keys(standing(many))).toEqual(['far-post', 'far-panel']);
    const alone = new Many('door', door('far'), undefined, [new Matrix4()]);
    alone.update(before(0), 1, true);
    expect(Object.keys(standing(alone))).toEqual(['far-post', 'far-panel']);
  });

  it('throws no shadow of a part that throws none', () => {
    const flat = door('far');
    flat.children[0]!.castShadow = false;
    const many = new Many('door', flat, undefined, [new Matrix4()]);
    expect([standing(many), standing(many, SHADOW_LAYER)].map(Object.keys)).toEqual([['far-post', 'far-panel'], ['far-panel']]);
  });

  it('is sorted among what one sees through by the place nearest to the camera', () => {
    const { many } = make();
    many.update(before(15, NEAR_M.door), 1, true);
    for (const o of many.group.getObjectsByProperty('isInstancedMesh', true)) expect((o as InstancedMesh).boundingSphere?.center.x).toBe(15);
  });
});
