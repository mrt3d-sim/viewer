import { BoxGeometry, Matrix4, MeshStandardMaterial, ShaderLib, Uint8BufferAttribute, type WebGLProgramParametersWithUniforms, type WebGLRenderer, type BufferGeometry } from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { expect, it } from 'vitest';
import type { MeshPart } from '../scene/meshPart';
import { skyUniforms } from '../scene/skyLook';
import { alive, living, PARTS, seated, type Paint } from './living';

type V3 = [number, number, number];
const LOOK: Paint = { sleeve: 0.9, eyes: [0.04, 1.59], faceless: true, torn: [0, 1.1, 0.03, 0.1] };
/** Part of the body, its joints as in the files, and its box: middle and size. */
const BODY: readonly [number, V3, V3, V3][] = [
  [0, [80, 140, 90], [0, 1.2, 0], [0.4, 1, 0.2]],
  [4, [107, 90, 90], [0.2, 0.95, 0], [0.08, 0.26, 0.08]],
  [8, [107, 90, 90], [-0.2, 0.95, 0], [0.08, 0.26, 0.08]],
];
/** In half its size, turned back by the matrix of its node, as a file may have it. */
function figure(): MeshPart {
  const boxes = BODY.map(([part, joints, middle, size]) => {
    const box: BufferGeometry = new BoxGeometry(...size).translate(...middle);
    return box.setAttribute(PARTS, new Uint8BufferAttribute(Array.from({ length: 24 }, () => [part, ...joints]).flat(), 4));
  });
  return { geometry: mergeGeometries(boxes).scale(0.5, 0.5, 0.5), material: new MeshStandardMaterial(), matrix: new Matrix4().makeScale(2, 2, 2) };
}
const compiled = ({ material }: MeshPart): WebGLProgramParametersWithUniforms => {
  const { vertexShader, fragmentShader } = ShaderLib.standard;
  const shader = { uniforms: {}, vertexShader, fragmentShader } as unknown as WebGLProgramParametersWithUniforms;
  material.onBeforeCompile(shader, null as unknown as WebGLRenderer);
  return shader;
};

it('a figure gets a phone into its right hand, and nothing else about it changes', () => {
  const part = figure();
  const { geometry, matrix } = alive(part, LOOK);
  const at = geometry.getAttribute('position');
  const parts = geometry.getAttribute(PARTS);
  expect(matrix.equals(new Matrix4()), 'its corners are in metres').toBe(true);
  expect(at.count).toBe(part.geometry.getAttribute('position').count + 24);
  const own = part.geometry.getAttribute('position');
  for (let i = 0; i < own.count; i++) expect([at.getX(i), at.getY(i), at.getZ(i)].map((v) => v.toFixed(5))).toEqual([own.getX(i), own.getY(i), own.getZ(i)].map((v) => (v * 2).toFixed(5)));
  const phone = Array.from({ length: 24 }, (_, i) => own.count + i);
  expect(new Set(phone.map((i) => parts.getX(i))), 'its body and its lit front').toEqual(new Set([9, 10]));
  for (const i of phone) {
    expect([parts.getY(i), parts.getZ(i), parts.getW(i)], 'it hangs on the forearm').toEqual([107, 90, 90]);
    expect(Math.hypot(at.getX(i) + 0.2, at.getY(i) - 0.82, at.getZ(i)), 'at the hand').toBeLessThan(0.15);
  }
});

it('is made alive once, and what stands in for a figure stays as it is', () => {
  const part = figure();
  expect(alive({ ...part }, LOOK)).toBe(alive({ ...part }, LOOK));
  const box = { geometry: new BoxGeometry(), material: new MeshStandardMaterial(), matrix: new Matrix4() };
  expect(alive(box, LOOK)).toBe(box);
  expect(box.material.userData).toEqual({});
});

it('every hook of its shader is there, and a copy of its material lives too, with the same face', () => {
  const one = alive(figure(), LOOK);
  const copy = living({ ...one, material: one.material.clone() }, false);
  for (const [part, phones] of [[one, 1], [copy, 0]] as const) {
    const { vertexShader, fragmentShader, uniforms } = compiled(part);
    for (const code of ['vec3 living(', 'objectNormal = living(', 'transformed = _part.x > 8.5']) expect(vertexShader).toContain(code);
    for (const code of ['varying vec3 vRest', 'vec3 BROWN', 'max(roughnessFactor, 0.85)', 'max(metalnessFactor, dull)']) expect(fragmentShader).toContain(code);
    expect(uniforms).toMatchObject({ look: { value: [0.04, 1.59, 0.9] }, torn: { value: LOOK.torn }, phones: { value: phones } });
    expect(uniforms['skyTime'], 'they breathe by the clock of the page').toBe(skyUniforms.skyTime);
    expect(vertexShader.match(/step\(4\.5, distance\(place/g), 'no phone at the two checks').toHaveLength(2);
    expect(part.material.customProgramCacheKey()).toContain('living');
  }
  expect(copy.geometry).toBe(one.geometry);
});

it('who sits in a wheelchair is in metres too, once, and gets a face and hair', () => {
  const box = { geometry: new BoxGeometry(2, 2, 2), material: new MeshStandardMaterial(), matrix: new Matrix4().makeScale(0.5, 0.5, 0.5) };
  const one = seated(box);
  expect(seated({ ...box })).toBe(one);
  one.geometry.computeBoundingBox();
  expect(one.geometry.boundingBox!.max.toArray()).toEqual([0.5, 0.5, 0.5]);
  expect(one.matrix.equals(new Matrix4())).toBe(true);
  const { vertexShader, fragmentShader, uniforms } = compiled(one);
  for (const code of ['objectNormal = seated(', 'transformed = seated(']) expect(vertexShader).toContain(code);
  expect(fragmentShader).toMatch(/vec3 BROWN[^]*0\.022, 0\.018, 0\.015[^]*include <roughnessmap_fragment>/);
  expect(uniforms).toMatchObject({ look: { value: [0.036, 1.185, 9] } });
});
