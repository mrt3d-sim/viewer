import { useFrame } from '@react-three/fiber';
import { EffectComposer, Outline, ToneMapping } from '@react-three/postprocessing';
import { BlendFunction, ToneMappingMode, type EffectComposer as Composer, type OutlineEffect } from 'postprocessing';
import { useCallback, useRef } from 'react';
import { RGBFormat, ShaderChunk, UnsignedInt101111Type, Vector3, type Mesh, type Object3D, type ShaderMaterial } from 'three';
import { targetKey, type SelectionState } from '../selection/selection';
import { useSelectionStore } from '../selection/SelectionProvider';
import { insideBox } from '../trains/trackMath';
import { getShellView, inView, withoutGhosts, type ShellView } from './cutaway';
import { SHADOW_LAYER } from './nearAndFar';
import { outlineRegistry, outlineRegistryVersion, pickRegistryVersion } from './picking';
import { TOKENS } from '../styles/tokens';
import { useTheme, type ResolvedTheme } from '../theme/theme';

/** DESIGN "Selection": light `--accent`, 3.34:1 on the platform floor. */
export const OUTLINE_COLOR = TOKENS.light.accent;
/**
 * Occluded edges (behind PSD glass, floors, other props): the outline teal at ~45 % on the scene, so a
 * train behind the screen doors still reads as selected while floors don't show a full-strength outline.
 */
export const OUTLINE_HIDDEN_COLOR = '#033236';
/** Half a Ratangga car (20 m): a car is outlined only while it lies wholly inside the box (x = ±150). */
const CAR_HALF_M = 10;

/** Hovered + selected keys as one string, newest last. */
export function outlinedKeys(s: SelectionState): string {
  const keys = s.open.map(targetKey);
  if (s.hovered) keys.push(targetKey(s.hovered));
  return [...new Set(keys)].join('|');
}

/**
 * Decision 161: Khronos PBR Neutral in light (ACES lifts the white ghost shell toward the pale sky, Neutral keeps it
 * white against a deeper one), ACES in dark.
 */
export const toneMappingFor = (theme: ResolvedTheme): ToneMappingMode =>
  theme === 'light' ? ToneMappingMode.NEUTRAL : ToneMappingMode.ACES_FILMIC;

interface OutlineRoot {
  root: Object3D;
  meshes: Mesh[];
  /** Train cars: outline only while inside the station box (their materials clip at x = ±150). */
  clip: boolean;
}

export function rootsFor(keys: string): OutlineRoot[] {
  if (keys === '') return [];
  return keys.split('|').flatMap((k) =>
    (outlineRegistry.get(k) ?? []).map((root) => {
      const meshes: Mesh[] = [];
      root.traverse((o) => {
        // For the steps of an escalator a band stands in (Escalators.tsx).
        if ((o as Mesh).isMesh && !o.userData['banded']) meshes.push(o as Mesh);
      });
      return { root, meshes, clip: k.startsWith('train:') };
    }),
  );
}

const world = new Vector3();

/** What the outline goes round in this frame. The effect draws all of that itself: so nothing that only throws a shadow. */
export function outlined(roots: readonly OutlineRoot[]): Set<Mesh> {
  const meshes = new Set<Mesh>();
  for (const r of roots) {
    if (r.clip && !insideBox(r.root.getWorldPosition(world).x, -CAR_HALF_M)) continue;
    for (const m of r.meshes) if (!m.layers.isEnabled(SHADOW_LAYER)) meshes.add(m);
  }
  return meshes;
}

/** The effect's depth pass must not see the ghosted shell. Returns the undo. */
function seeThroughGhosts(fx: OutlineEffect): () => void {
  const update = fx.update.bind(fx);
  fx.update = (...args) => withoutGhosts(() => update(...args));
  return () => {
    fx.update = update;
  };
}

/** The mask of the outlined meshes is a material of its own, which leaves out the renderer's clipping planes unless told not to. */
export function cutWithFloor(fx: OutlineEffect): void {
  (fx as unknown as { maskPass: { overrideMaterial: ShaderMaterial } }).maskPass.overrideMaterial.clipping = true;
}

const SAMPLES = 4;

/**
 * The scene is drawn into a picture of many samples, which goes to the memory and back in every frame: with half floats and its depth that was half of what a frame costs
 * (M1, resolution 2). Nobody reads the depth, and of the colour 4 bytes are enough, if the graphics chip can draw into them.
 */
export function slimBuffer(composer: Composer | null): void {
  if (!composer) return;
  const { inputBuffer } = composer;
  inputBuffer.resolveDepthBuffer = false;
  const gl = composer.getRenderer().getContext() as WebGL2RenderingContext;
  const samples = gl.getInternalformatParameter(gl.RENDERBUFFER, gl.R11F_G11F_B10F, gl.SAMPLES) as Int32Array | null;
  if (!samples || !(samples[0]! >= SAMPLES)) return;
  inputBuffer.texture.format = RGBFormat;
  inputBuffer.texture.type = UnsignedInt101111Type;
}
/**
 * Those 4 bytes make steps that one sees on a smooth wall, 1/64 to 1/128 of the light and twice that in blue: a grain as fine as one step hides them. It only adds, as what lies between two steps
 * is cut off. That happens again with each layer that is mixed in: behind several panes of glass up to 6 of 255 of the blue are lost. All materials of three.js have this piece near their end;
 * the lamps' glow, the jets and the names of the street have shaders of their own without it, and so have the passes of the composer.
 */
const GRAIN = /* glsl */ `
  gl_FragColor.rgb *= 1.0 + vec3(1.0, 1.0, 2.0) / 90.0 * fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))));`;
// Once, also when this file is loaded again while somebody works on it.
if (!ShaderChunk.premultiplied_alpha_fragment.includes(GRAIN)) ShaderChunk.premultiplied_alpha_fragment += GRAIN;

/**
 * Post-process outline on the real geometry of hovered + selected targets (DESIGN "Selection"); hidden parts
 * get the dim OUTLINE_HIDDEN_COLOR. The selection is synced per frame (moving cars enter/leave the box). The composer
 * renders to a target, which skips the renderer's tone mapping, so it is applied here as the last effect.
 */
export function SelectionOutline() {
  const selection = useSelectionStore();
  const { resolved } = useTheme();
  const effect = useRef<OutlineEffect>(null);
  const cache = useRef({ keys: '', pickV: -1, outlineV: -1, roots: [] as OutlineRoot[] });
  const shell = useRef<ShellView>('solid');

  const attach = useCallback((fx: OutlineEffect | null) => {
    if (!fx) return;
    effect.current = fx;
    cutWithFloor(fx);
    const undo = seeThroughGhosts(fx);
    return () => {
      effect.current = null;
      undo();
    };
  }, []);

  useFrame(() => {
    const fx = effect.current;
    if (!fx) return;
    if (shell.current !== getShellView()) {
      shell.current = getShellView();
      // Hover is resolved against what blocks; it returns with the next pointer move.
      const { hovered } = selection.getState();
      if (hovered) selection.hoverEnd(hovered);
    }
    const { open, hovered } = selection.getState();
    const keys = outlinedKeys({ open: open.filter(inView), hovered: hovered && inView(hovered) ? hovered : null });
    const c = cache.current;
    const pickV = pickRegistryVersion();
    const outlineV = outlineRegistryVersion();
    if (keys !== c.keys || pickV !== c.pickV || outlineV !== c.outlineV) {
      c.keys = keys;
      c.pickV = pickV;
      c.outlineV = outlineV;
      c.roots = rootsFor(keys);
    }
    const want = outlined(c.roots);
    for (const o of [...fx.selection]) if (!want.has(o as Mesh)) fx.selection.delete(o);
    for (const m of want) if (!fx.selection.has(m)) fx.selection.add(m);
  });

  return (
    <EffectComposer ref={slimBuffer} autoClear={false} multisampling={SAMPLES}>
      {/* ALPHA, not the default SCREEN (a screened dark teal vanishes on the light interior); strength 1 keeps the edge alpha in 0–1, higher overshoots into colour fringes. */}
      <Outline
        ref={attach}
        blendFunction={BlendFunction.ALPHA}
        visibleEdgeColor={OUTLINE_COLOR}
        hiddenEdgeColor={OUTLINE_HIDDEN_COLOR}
        edgeStrength={2}
        xRay
      />
      <ToneMapping mode={toneMappingFor(resolved)} />
    </EffectComposer>
  );
}
