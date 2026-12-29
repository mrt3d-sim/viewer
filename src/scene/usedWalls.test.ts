import { MeshStandardMaterial, ShaderLib, type WebGLProgramParametersWithUniforms, type WebGLRenderer } from 'three';
import { expect, it } from 'vitest';
import { wearWalls } from './usedWalls';

function compiled(material: MeshStandardMaterial): WebGLProgramParametersWithUniforms {
  const { vertexShader, fragmentShader } = ShaderLib.physical;
  const shader = { uniforms: {}, vertexShader, fragmentShader } as WebGLProgramParametersWithUniforms;
  material.onBeforeCompile(shader, {} as WebGLRenderer);
  return shader;
}

it('walls and columns of the hall and the platform get joints, a skirting and scuffs from their own floor up; all else stays as it is', () => {
  const [hall, column, platform, floor, frame, street] = ['mat.wall-white@concourse', 'mat.wall-panel@concourse', 'mat.wall-panel@platform', 'mat.floor-concourse@concourse', 'mat.metal@concourse', 'mat.wall-white@street'].map((name) => new MeshStandardMaterial({ name })) as [MeshStandardMaterial, MeshStandardMaterial, MeshStandardMaterial, MeshStandardMaterial, MeshStandardMaterial, MeshStandardMaterial];
  wearWalls([hall, column, platform, floor, frame, street]);
  for (const [material, foot] of [[hall, '8.0'], [column, '8.0'], [platform, '0.0']] as const) {
    const { vertexShader, fragmentShader, uniforms } = compiled(material);
    expect(vertexShader).toContain('vAtWall = ');
    expect(fragmentShader).toContain(`diffuseColor.rgb = used(diffuseColor.rgb, ${foot});`);
    expect(uniforms['grain']!.value.isTexture).toBe(true);
  }
  for (const material of [floor, frame, street]) expect(compiled(material).fragmentShader).toBe(ShaderLib.physical.fragmentShader);
  expect(hall.customProgramCacheKey(), 'each room has its own floor in its program').not.toBe(platform.customProgramCacheKey());
});
