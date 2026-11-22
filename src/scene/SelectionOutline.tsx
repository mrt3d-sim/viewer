import { EffectComposer, Outline, ToneMapping } from '@react-three/postprocessing';
import { ToneMappingMode } from 'postprocessing';
import { useMemo } from 'react';
import type { Mesh, Object3D } from 'three';
import { targetKey, type SelectionState } from '../selection/selection';
import { useSelection } from '../selection/SelectionProvider';
import { pickRegistry } from './Pickable';

/** DESIGN `--color-queue-line` (dark), the selected/hovered object outline. */
export const OUTLINE_COLOR = '#F5C662';

/** Hovered + selected keys as one string so the selector result is stable. */
function outlinedKeys(s: SelectionState): string {
  const keys = s.open.map(targetKey);
  if (s.hovered) keys.push(targetKey(s.hovered));
  return [...new Set(keys)].join('|');
}

function meshesOf(root: Object3D): Mesh[] {
  const out: Mesh[] = [];
  root.traverse((o) => {
    if ((o as Mesh).isMesh) out.push(o as Mesh);
  });
  return out;
}

/**
 * Post-process outline on hovered + selected objects (DESIGN "Selection"). The composer renders to a
 * target, which skips the renderer's tone mapping, so ACES is applied here as the last effect.
 */
export function SelectionOutline() {
  const keys = useSelection(outlinedKeys);
  const selection = useMemo(
    () =>
      keys === ''
        ? []
        : keys.split('|').flatMap((k) => {
            const obj = pickRegistry.get(k);
            return obj ? meshesOf(obj) : [];
          }),
    [keys],
  );
  return (
    <EffectComposer autoClear={false} multisampling={4}>
      <Outline
        selection={selection}
        visibleEdgeColor={OUTLINE_COLOR}
        hiddenEdgeColor={OUTLINE_COLOR}
        edgeStrength={4}
        xRay
      />
      <ToneMapping mode={ToneMappingMode.ACES_FILMIC} />
    </EffectComposer>
  );
}
