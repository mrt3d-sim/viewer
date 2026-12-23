import { BoxGeometry, BufferGeometry, Color, CylinderGeometry, DoubleSide, Float32BufferAttribute, Matrix4, MeshStandardMaterial, Quaternion, Vector3, type ColorRepresentation, type IUniform } from 'three';

export type P3 = readonly [number, number, number];

/** What makes a face shine: nothing, the night, or a crossing light at "walk" or at "wait". Kept in the alpha of its colour. */
export const SHINE = { no: 0, night: 1, walk: 2, wait: 3 } as const;
export type Shine = (typeof SHINE)[keyof typeof SHINE];

const UP = new Vector3(0, 1, 0);

/** Coloured parts that end as one mesh, so as one draw. */
export class Solid {
  private readonly position: number[] = [];
  private readonly normal: number[] = [];
  private readonly color: number[] = [];
  private readonly index: number[] = [];

  add(part: BufferGeometry, color: string, shine: Shine = SHINE.no): this {
    const { r, g, b } = new Color(color);
    const { position, normal } = part.attributes;
    const first = this.position.length / 3;
    for (let i = 0; i < position!.count; i++) {
      this.position.push(position!.getX(i), position!.getY(i), position!.getZ(i));
      this.normal.push(normal!.getX(i), normal!.getY(i), normal!.getZ(i));
      this.color.push(r, g, b, 1 + shine);
    }
    for (let i = 0; i < part.index!.count; i++) this.index.push(first + part.index!.getX(i));
    return this;
  }

  box([x0, y0, z0]: P3, [x1, y1, z1]: P3, color: string, shine?: Shine): this {
    return this.add(new BoxGeometry(x1 - x0, y1 - y0, z1 - z0).translate((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2), color, shine);
  }

  /** Round, from one point to another. */
  tube(from: P3, to: P3, r0: number, r1: number, sides: number, color: string, shine?: Shine): this {
    const axis = new Vector3(...to).sub(new Vector3(...from));
    const length = axis.length();
    const part = new CylinderGeometry(r1, r0, length, sides).translate(0, length / 2, 0);
    part.applyQuaternion(new Quaternion().setFromUnitVectors(UP, axis.divideScalar(length))).translate(...from);
    return this.add(part, color, shine);
  }

  /** A flat face; its corners go round against the clock, seen from the side that shows. `normal`: lit as if it lay that way. */
  quad(a: P3, b: P3, c: P3, d: P3, color: ColorRepresentation, normal?: P3): this {
    const at = [a, b, c, d].map((p) => new Vector3(...p));
    const n = normal ?? at[1]!.clone().sub(at[0]!).cross(at[2]!.clone().sub(at[0]!)).normalize().toArray();
    const { r, g, b: blue } = new Color(color);
    const first = this.position.length / 3;
    for (const p of at) {
      this.position.push(p.x, p.y, p.z);
      this.normal.push(...n);
      this.color.push(r, g, blue, 1);
    }
    this.index.push(first, first + 1, first + 2, first, first + 2, first + 3);
    return this;
  }

  /** A top with four corners, against the clock from above, and its walls down to `low`. */
  block(top: readonly [P3, P3, P3, P3], low: number, color: string): this {
    this.quad(...top, color);
    top.forEach((from, i) => {
      const to = top[(i + 1) % 4]!;
      this.quad(from, [from[0], low, from[2]], [to[0], low, to[2]], to, color);
    });
    return this;
  }

  /** The parts of another one, turned and moved; its front, +x, comes to look `degrees` from +x towards +z. */
  put(other: Solid, [x, y, z]: P3, degrees = 0): this {
    const first = this.position.length / 3;
    const place = placing(x, y, z, degrees);
    const p = new Vector3();
    for (let i = 0; i < other.position.length; i += 3) {
      this.position.push(...p.fromArray(other.position, i).applyMatrix4(place).toArray());
      this.normal.push(...p.fromArray(other.normal, i).transformDirection(place).toArray());
    }
    for (const c of other.color) this.color.push(c);
    for (const i of other.index) this.index.push(first + i);
    return this;
  }

  geometry(): BufferGeometry {
    const geometry = new BufferGeometry();
    geometry.setAttribute('position', new Float32BufferAttribute(this.position, 3));
    geometry.setAttribute('normal', new Float32BufferAttribute(this.normal, 3));
    geometry.setAttribute('color', new Float32BufferAttribute(this.color, 4));
    geometry.setIndex(this.index);
    return geometry;
  }
}

/** Where a thing stands and how far it is turned from +x (north) towards +z (east). */
export function placing(x: number, y: number, z: number, degrees = 0, scale = 1): Matrix4 {
  return new Matrix4().makeRotationY((-degrees * Math.PI) / 180).scale(new Vector3(scale, scale, scale)).setPosition(x, y, z);
}

/** For everything made of `Solid`. `shine`: how bright the faces are that the night, "walk" and "wait" light up. */
export function solidMaterial(shine: IUniform<Vector3>): MeshStandardMaterial {
  // Shadows from both sides, as the street model throws them: another kind would need programs of its own, in the first frame.
  const material = new MeshStandardMaterial({ vertexColors: true, roughness: 0.85, transparent: true, shadowSide: DoubleSide });
  material.onBeforeCompile = (shader) => {
    shader.uniforms['shine'] = shine;
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', 'uniform vec3 shine;\n#include <common>')
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
        int lamp = int(vColor.a + 0.5) - 1;
        float lit = lamp == 1 ? shine.x : lamp == 2 ? shine.y : lamp == 3 ? shine.z : 0.0;
        if (lamp > 1) diffuseColor.rgb *= 0.12;
        diffuseColor.a = opacity;`,
      )
      .replace('#include <emissivemap_fragment>', 'totalEmissiveRadiance += vColor.rgb * lit;');
  };
  return material;
}
