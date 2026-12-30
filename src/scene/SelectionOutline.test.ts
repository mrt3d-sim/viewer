import { describe, expect, it } from 'vitest';
import { OutlineEffect, ToneMappingMode, type EffectComposer } from 'postprocessing';
import { BoxGeometry, Group, HalfFloatType, InstancedMesh, Mesh, MeshBasicMaterial, PerspectiveCamera, RGBFormat, Scene, ShaderChunk, ShaderLib, UnsignedInt101111Type, WebGLRenderTarget, type ShaderMaterial } from 'three';
import { SHADOW_LAYER } from './nearAndFar';
import { registerOutline } from './picking';
import { cutWithFloor, OUTLINE_COLOR, OUTLINE_HIDDEN_COLOR, outlined, outlinedKeys, rootsFor, slimBuffer, toneMappingFor } from './SelectionOutline';

describe('SelectionOutline', () => {
  it('draws occluded edges clearly dimmer than visible ones', () => {
    const lum = (hex: string) => [1, 3, 5].reduce((a, i) => a + parseInt(hex.slice(i, i + 2), 16), 0);
    expect(lum(OUTLINE_HIDDEN_COLOR)).toBeLessThan(lum(OUTLINE_COLOR) * 0.5);
  });

  it('outlines open and hovered targets once each', () => {
    const train = { kind: 'train', id: 'TS-01' } as const;
    expect(outlinedKeys({ open: [train], hovered: train })).toBe('train:TS-01');
    expect(outlinedKeys({ open: [], hovered: { kind: 'platform', track: 2 } })).toBe('platform:2');
  });

  it('goes round what is drawn, one or many of a kind, and not round what only throws a shadow', () => {
    const [geometry, material] = [new BoxGeometry(), new MeshBasicMaterial()];
    const [gate, doors] = [new Mesh(geometry, material), new InstancedMesh(geometry, material, 24)];
    const off = registerOutline('facility:GATE-1', [new Group().add(gate, doors)]);
    expect([...outlined(rootsFor('facility:GATE-1'))]).toEqual([gate, doors]);
    gate.layers.set(SHADOW_LAYER);
    expect([...outlined(rootsFor('facility:GATE-1'))]).toEqual([doors]);
    off();
  });

  it('is cut by the plane that cuts the floor', () => {
    const fx = new OutlineEffect(new Scene(), new PerspectiveCamera());
    cutWithFloor(fx);
    const { overrideMaterial: mask } = (fx as unknown as { maskPass: { overrideMaterial: ShaderMaterial } }).maskPass;
    expect(mask.clipping).toBe(true);
    expect(mask.vertexShader).toContain('clipping_planes_vertex');
    expect(mask.fragmentShader).toContain('clipping_planes_fragment');
  });

  it.each([
    ['takes 4 bytes for a colour', [8, 4], UnsignedInt101111Type],
    ['stays with half floats where the graphics chip cannot draw into those', null, HalfFloatType],
    ['or not with as many samples', [2], HalfFloatType],
  ] as const)('the picture of the scene leaves its depth behind and %s', (_, samples, type) => {
    const inputBuffer = new WebGLRenderTarget(1, 1, { type: HalfFloatType, samples: 4 });
    slimBuffer({ inputBuffer, getRenderer: () => ({ getContext: () => ({ getInternalformatParameter: () => samples }) }) } as unknown as EffectComposer);
    expect([inputBuffer.resolveDepthBuffer, inputBuffer.texture.type, inputBuffer.texture.format === RGBFormat]).toEqual([false, type, type !== HalfFloatType]);
  });

  it('hides the steps of those 4 bytes under a grain in every material', () => {
    expect(ShaderChunk.premultiplied_alpha_fragment).toContain('gl_FragCoord');
    for (const kind of ['basic', 'lambert', 'physical'] as const) expect(ShaderLib[kind].fragmentShader, kind).toContain('#include <premultiplied_alpha_fragment>');
  });

  it('maps tones with Khronos Neutral in light and ACES in dark (decision 161)', () => {
    expect(toneMappingFor('light')).toBe(ToneMappingMode.NEUTRAL);
    expect(toneMappingFor('dark')).toBe(ToneMappingMode.ACES_FILMIC);
  });
});
