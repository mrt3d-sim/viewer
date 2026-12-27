import { useFrame } from '@react-three/fiber';
import { EffectComposer, Outline, ToneMapping } from '@react-three/postprocessing';
import { BlendFunction, ToneMappingMode, type OutlineEffect } from 'postprocessing';
import { useCallback, useRef } from 'react';
import { Vector3, type InstancedMesh, type Mesh, type Object3D, type ShaderMaterial } from 'three';
import { targetKey, type SelectionState } from '../selection/selection';
import { useSelectionStore } from '../selection/SelectionProvider';
import { insideBox } from '../trains/trackMath';
import { getShellView, inView, withoutGhosts, type ShellView } from './cutaway';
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
        // The only instanced ones are the steps of an escalator: a band stands in for them (Escalators.tsx).
        if ((o as Mesh).isMesh && !(o as InstancedMesh).isInstancedMesh) meshes.push(o as Mesh);
      });
      return { root, meshes, clip: k.startsWith('train:') };
    }),
  );
}

const world = new Vector3();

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
    const want = new Set<Mesh>();
    for (const r of c.roots) {
      if (r.clip && !insideBox(r.root.getWorldPosition(world).x, -CAR_HALF_M)) continue;
      for (const m of r.meshes) want.add(m);
    }
    for (const o of [...fx.selection]) if (!want.has(o as Mesh)) fx.selection.delete(o);
    for (const m of want) if (!fx.selection.has(m)) fx.selection.add(m);
  });

  return (
    <EffectComposer autoClear={false} multisampling={4}>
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
