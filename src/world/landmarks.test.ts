import { gzipSync } from 'node:zlib';
import { ShaderLib, ShapeUtils, Texture, Vector3, type WebGLProgramParametersWithUniforms, type WebGLRenderer } from 'three';
import { describe, expect, it } from 'vitest';
import { facilityRect, inRect, WELLS, type Rect } from '../scene/layout';
import data from './landmarks.json';
import { LANDMARK_PARTS, landmarkGeometry, landmarks, plainParts, type LandmarkId } from './landmarks';
import { shopUniforms } from './shopWindows';
import street from './street.json';
import { ROAD, WALKS } from './thamrin';
import { corners } from './worldGeometry';

const inside = (x: number, y: number, ring: { x: number; y: number }[]): boolean =>
  ring.reduce((odd, a, i) => {
    const b = ring[(i + 1) % ring.length]!;
    return a.y > y !== b.y > y && x < ((b.x - a.x) * (y - a.y)) / (b.y - a.y) + a.x ? !odd : odd;
  }, false);

describe('the named buildings', () => {
  it('are a small file of heights and outlines only', () => {
    expect(gzipSync(JSON.stringify(data)).length).toBeLessThan(2000);
    expect(Object.values(data).flat(2).every(Number.isFinite)).toBe(true);
  });

  it.each([
    ['plaza-indonesia', 'west', 30],
    ['grand-hyatt', 'west', 122],
    ['the-plaza', 'west', 208],
    ['wisma-nusantara', 'east', 117.5],
    ['plaza-bank-index', 'east', 69],
    ['pertamina', 'east', 28],
  ] as [LandmarkId, 'west' | 'east', number][])('%s stands in the %s, %d m high', (id, side, height) => {
    const parts = LANDMARK_PARTS.filter((p) => p.id === id);
    expect(Math.max(...parts.map((p) => p.top))).toBe(height);
    // An outline holds x and −z: west is above 0.
    for (const { x, y } of parts.flatMap((p) => p.outline)) expect(side === 'west' ? y : -y, `${x} ${-y}`).toBeGreaterThan(20);
  });

  it('keep clear of the street made in code, of the stairs and lifts, of the other blocks and of one another', () => {
    const thamrin: Rect = { x: [...ROAD.x], z: [...WALKS] };
    const free = [thamrin, ...WELLS, facilityRect('LFT-2'), facilityRect('LFT-3')];
    const blocks = street.blocks.map(([, ...ring]) => corners(ring));
    for (const part of LANDMARK_PARTS) {
      const [xs, ys] = [part.outline.map((p) => p.x), part.outline.map((p) => p.y)];
      const others = LANDMARK_PARTS.filter((p) => p !== part && p.from < part.top && p.top > part.from).map((p) => p.outline);
      for (let x = Math.min(...xs) + 1; x < Math.max(...xs); x += 4) {
        for (let y = Math.min(...ys) + 1; y < Math.max(...ys); y += 4) {
          if (!inside(x, y, part.outline)) continue;
          expect(free.some((r) => inRect(r, x, -y)) || [...blocks, ...others].some((ring) => inside(x, y, ring)), `${part.id} ${x} ${-y}`).toBe(false);
        }
      }
    }
  });

  it('are closed and face outwards, from the ground to the roof', () => {
    for (const part of LANDMARK_PARTS) {
      const { index, attributes } = landmarkGeometry(() => 1, [part]);
      const corner = (i: number): Vector3 => new Vector3().fromBufferAttribute(attributes.position!, index!.getX(i));
      let volume = 0;
      for (let i = 0; i < index!.count; i += 3) volume += corner(i).dot(corner(i + 1).cross(corner(i + 2))) / 6;
      // The floor of a part is left out: nobody sees it.
      expect(volume / (ShapeUtils.area(part.outline) * (part.top - (part.from * 2) / 3)), part.id).toBeCloseTo(1, 4);
    }
  });

  it('only the ground floor of the mall beside the start view has tall panes with a hall behind them', () => {
    for (const part of LANDMARK_PARTS) {
      const { glass, position } = landmarkGeometry(() => 1, [part]).attributes;
      const tall = Array.from({ length: glass!.count }, (_, i) => i).filter((i) => glass!.getW(i) < 0);
      expect(tall.length > 0, part.id).toBe(part.id === 'plaza-indonesia');
      expect(Math.max(0, ...tall.map((i) => position!.getY(i)))).toBeLessThanOrEqual(5);
    }
  });

  it('stay light enough for a phone', () => {
    expect(landmarkGeometry(() => 1).index!.count / 3).toBeLessThan(3000);
    expect(landmarkGeometry(() => 1, plainParts(street)).index!.count / 3).toBeLessThan(7000);
  });

  it('are drawn together with the plain houses between them', () => {
    const triangles = (parts: Parameters<typeof landmarkGeometry>[1]): number => landmarkGeometry(() => 1, parts).index!.count;
    expect(landmarks(new Texture(), () => 1, street).geometry.index!.count).toBe(triangles(LANDMARK_PARTS) + triangles(plainParts(street)));
  });

  it('get their windows in the shader, where three has the places for them', () => {
    const shader = { uniforms: {}, vertexShader: ShaderLib.standard.vertexShader, fragmentShader: ShaderLib.standard.fragmentShader } as WebGLProgramParametersWithUniforms;
    landmarks(new Texture(), () => 1, street).material.onBeforeCompile(shader, {} as WebGLRenderer);
    for (const line of ['attribute vec4 glass;', 'attribute vec4 open;', 'vGlass = glass;', 'vOnWall = ']) expect(shader.vertexShader).toContain(line);
    for (const line of ['varying vec4 vGlass;', 'float pane = ', 'weathered() *', 'roughnessFactor = mix(', 'vec4 inGlass = pane * glazed * mirrored(', 'inGlass.rgb = pane * shopWindow(', 'totalEmissiveRadiance = totalEmissiveRadiance * pane']) expect(shader.fragmentShader).toContain(line);
    expect(shader.uniforms).toMatchObject(shopUniforms);
  });
});
