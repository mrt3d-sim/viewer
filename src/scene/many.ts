import { useFrame } from '@react-three/fiber';
import { useEffect } from 'react';
import { Box3, Group, InstancedMesh, Matrix4, Sphere, type Mesh, type Object3D, type Vector3 } from 'three';
import type { DoorLeaf } from '../trains/doors';
import { fineness, isNear, NEAR_PRIORITY, SHADOW_LAYER, usePrograms, type NearKind } from './nearAndFar';

interface Part {
  mesh: InstancedMesh;
  /** Its place in the model. */
  own: Matrix4;
  /** What it slides with, for each place where the thing stands. */
  leaves: readonly DoorLeaf[] | undefined;
}

/** The leaves of a door that slides, by the name of its node: one for each place. */
export type Leaves = ReadonlyMap<string, readonly DoorLeaf[]>;

const at = new Matrix4();

/**
 * Many of one thing, each at its place, in one draw for each part of a model: for afar, and for close by where the camera is. The shadow is that of the
 * model for afar at any distance: so a change has no map of the sun drawn again.
 */
export class Many {
  readonly group = new Group();
  /** With the model for close by. */
  readonly near = new Group();
  private readonly drawnFar: Part[];
  private readonly drawnNear: Part[];
  private readonly thrown: Part[];
  private readonly boxes: Box3[];
  private readonly all = new Box3();
  /** Its middle is the place among them nearest to the camera: there three.js sorts their glass among all that one sees through. */
  private readonly front = new Sphere();
  /** Drawn from close by, for each place. */
  private readonly close: boolean[];
  private readonly sliding: readonly DoorLeaf[];
  /** Where they stood when they were last filled in. */
  private readonly stood: number[];

  constructor(
    private readonly kind: NearKind,
    far: Object3D,
    near: Object3D | undefined,
    private readonly places: readonly Matrix4[],
    private readonly leaves: Leaves = new Map(),
  ) {
    this.close = places.map(() => false);
    this.sliding = [...leaves.values()].flat();
    this.stood = this.sliding.map(({ object }) => object.position.x);
    this.boxes = places.map((place) => new Box3().setFromObject(far).applyMatrix4(place));
    for (const box of this.boxes) this.all.union(box);
    this.drawnFar = this.parts(far, this.group);
    this.drawnNear = near ? this.parts(near, this.near) : [];
    this.thrown = this.parts(far, this.group, true);
    for (const { mesh } of this.thrown) {
      mesh.castShadow = true;
      mesh.layers.set(SHADOW_LAYER);
    }
    this.group.add(this.near);
    this.fill(this.thrown);
    this.fill(this.drawnFar, false);
    this.fill(this.drawnNear, true);
  }

  /** All of a model, or only what throws a shadow. */
  private parts(model: Object3D, into: Group, thrown = false): Part[] {
    model.updateMatrixWorld(true);
    const meshes = (model.getObjectsByProperty('isMesh', true) as Mesh[]).filter(({ castShadow }) => castShadow || !thrown);
    return meshes.map(({ name, geometry, material, matrixWorld, parent }) => {
      const mesh = Object.assign(new InstancedMesh(geometry, material, this.places.length), { name, receiveShadow: true, boundingSphere: this.front });
      mesh.intersectsFrustum = (frustum) => frustum.intersectsBox(this.all);
      into.add(mesh);
      let leaf = parent;
      while (leaf && !this.leaves.has(leaf.name)) leaf = leaf.parent;
      return { mesh, own: matrixWorld.clone(), leaves: leaf ? this.leaves.get(leaf.name) : undefined };
    });
  }

  /** Those for `close`, or all of them. */
  private fill(parts: readonly Part[], close?: boolean): void {
    for (const { mesh, own, leaves } of parts) {
      let count = 0;
      this.places.forEach((place, i) => {
        if (close !== undefined && close !== this.close[i]) return;
        at.copy(own);
        const leaf = leaves?.[i];
        if (leaf) at.elements[12]! += leaf.object.position.x - leaf.closedX;
        mesh.setMatrixAt(count++, at.premultiply(place));
      });
      mesh.count = count;
      mesh.visible = count > 0;
      mesh.instanceMatrix.needsUpdate = true;
    }
  }

  /** Fills in anew what has slid or has come near or gone. */
  update(eye: Vector3, fine: number, ready: boolean): void {
    this.all.clampPoint(eye, this.front.center);
    let slid = false;
    let other = false;
    for (let i = 0; i < this.sliding.length; i++) {
      const { x } = this.sliding[i]!.object.position;
      if (this.stood[i] === x) continue;
      this.stood[i] = x;
      slid = true;
    }
    for (let i = 0; i < this.boxes.length; i++) {
      const now = this.close[i]!;
      const close = ready && this.drawnNear.length > 0 && isNear(this.kind, this.boxes[i]!.distanceToPoint(eye), now, fine);
      if (close === now) continue;
      this.close[i] = close;
      other = true;
    }
    if (slid) this.fill(this.thrown);
    if (!slid && !other) return;
    this.fill(this.drawnFar, false);
    this.fill(this.drawnNear, true);
  }

  dispose(): void {
    for (const { mesh } of [...this.drawnFar, ...this.drawnNear, ...this.thrown]) mesh.dispose();
  }
}

export function useMany(many: readonly Many[]): void {
  const ready = usePrograms(many);
  useEffect(() => () => many.forEach((one) => one.dispose()), [many]);
  useFrame((state) => {
    const fine = fineness(state);
    for (const one of many) one.update(state.camera.position, fine, ready.current);
  }, NEAR_PRIORITY);
}
