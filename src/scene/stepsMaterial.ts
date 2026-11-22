import { Box3, Vector3, type Material, type Mesh } from 'three';

/** Escalator step travel speed in service (VIEW-09, DESIGN "Alert pulse"); steps stop when out of service. */
export const STEP_SPEED_MPS = 0.5;
/** Step tread pitch drawn as a dark groove line (`assumption`). */
export const STEP_PITCH_M = 0.4;

export interface MovingSteps {
  mesh: Mesh;
  material: Material;
  original: Material | Material[];
  uniforms: { uPhase: { value: number }; uAxis: { value: Vector3 }; uPitch: { value: number } };
  axisReady: boolean;
}

/**
 * The steps mesh has no UVs and its material is shared (prop clones, landings), so each escalator gets its own
 * material clone whose shader draws groove lines along the run in world metres, shifted by `uPhase`.
 */
export function makeMovingSteps(mesh: Mesh): MovingSteps {
  const original = mesh.material;
  const base = Array.isArray(original) ? original[0] : original;
  if (!base) throw new Error('steps mesh without material');
  const material = base.clone();
  const uniforms = {
    uPhase: { value: 0 },
    uAxis: { value: new Vector3(1, 0, 0) },
    uPitch: { value: STEP_PITCH_M },
  };
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms);
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nuniform vec3 uAxis;\nvarying float vRunPos;')
      .replace(
        '#include <begin_vertex>',
        '#include <begin_vertex>\nvRunPos = dot((modelMatrix * vec4(transformed, 1.0)).xyz, uAxis);',
      );
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform float uPhase;\nuniform float uPitch;\nvarying float vRunPos;')
      .replace(
        '#include <color_fragment>',
        '#include <color_fragment>\nfloat stepS = fract((vRunPos - uPhase) / uPitch);\ndiffuseColor.rgb *= mix(0.45, 1.0, step(0.15, stepS));',
      );
  };
  material.customProgramCacheKey = () => 'moving-steps';
  mesh.material = material;
  return { mesh, material, original, uniforms, axisReady: false };
}

const box = new Box3();
const dir = new Vector3();

/** Run direction in world space: the local bbox diagonal in X/Y (steps rise toward +X), through the world matrix. */
export function updateStepsAxis(s: MovingSteps): void {
  const g = s.mesh.geometry;
  if (!g.boundingBox) g.computeBoundingBox();
  box.copy(g.boundingBox ?? box);
  dir.set(box.max.x - box.min.x, box.max.y - box.min.y, 0).transformDirection(s.mesh.matrixWorld);
  s.uniforms.uAxis.value.copy(dir);
  s.axisReady = true;
}

export function advanceSteps(s: MovingSteps, deltaS: number, running: boolean): void {
  if (!running) return;
  s.uniforms.uPhase.value = (s.uniforms.uPhase.value + STEP_SPEED_MPS * deltaS) % STEP_PITCH_M;
}

export function restoreSteps(s: MovingSteps): void {
  s.mesh.material = s.original;
  s.material.dispose();
}
