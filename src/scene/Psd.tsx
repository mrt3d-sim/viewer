import { useEffect, useMemo } from 'react';
import { Matrix4, type Object3D } from 'three';
import { registerOutline } from './picking';
import { useI18n } from '../i18n/I18nProvider';
import { createDisplays, displayText } from '../trains/doorDisplay';
import type { DoorLeaf } from '../trains/doors';
import { PSD_YAW, PSD_Z, psdBayCentres, type Track } from './layout';
import { Many, useMany, type Leaves } from './many';

/** Door leaves per track, filled while <Psd> is mounted; <Trains> moves them with the doors of the train behind them. */
export const psdLeaves: Record<Track, DoorLeaf[]> = { 1: [], 2: [] };

const TRACKS: readonly Track[] = [1, 2];
const LEAF_NAMES = ['psd-panel-leaf-left', 'psd-panel-leaf-right'];

/** The leaves of one track: nodes that are not drawn themselves, the instances follow them (panel frame; slideDistance ±1 m). */
const leavesOf = (panel: Object3D): Leaves =>
  new Map(
    LEAF_NAMES.map((name) => {
      const leaf = panel.getObjectByName(name);
      const slide: unknown = leaf?.userData['slideDistance'];
      if (!leaf || typeof slide !== 'number') return [name, []];
      return [name, psdBayCentres().map(() => ({ object: leaf.clone(false), closedX: leaf.position.x, slideDistance: slide }))];
    }),
  );

/** Over each doorway stands where the trains go: back along the line, which ends here. */
function useSign(panel: Object3D | undefined): void {
  const { t } = useI18n();
  const sign = useMemo(() => createDisplays(panel ? [panel] : []), [panel]);
  useEffect(() => () => sign.dispose(), [sign]);
  useEffect(() => {
    const back = displayText('boarding', 1, t);
    sign.show({ ...back, to: t('display.to', { name: back.to }) });
  }, [sign, t]);
}

/** 24 psd-panels per platform edge at the PSD bay centres; `near`: the model for those by the camera. */
export function Psd({ panel, near }: { panel: Object3D; near?: Object3D | undefined }) {
  // Before the parts are taken from the models: they come with the screen on them.
  useSign(panel);
  useSign(near);
  // Not anew when `near` comes: the doors may stand open then.
  const edges = useMemo(
    () =>
      TRACKS.map((track) => ({
        track,
        places: psdBayCentres().map((x) => new Matrix4().makeRotationY(PSD_YAW[track]).setPosition(x, 0, PSD_Z[track])),
        leaves: leavesOf(panel),
      })),
    [panel],
  );
  const panels = useMemo(() => edges.map(({ places, leaves }) => new Many('door', panel, near, places, leaves)), [edges, panel, near]);
  useMany(panels);

  useEffect(() => {
    const offs = edges.map(({ track }, i) => registerOutline(`facility:PSD-${track}`, [panels[i]!.group]));
    return () => offs.forEach((off) => off());
  }, [edges, panels]);

  useEffect(() => {
    for (const { track, leaves } of edges) psdLeaves[track] = [...leaves.values()].flat();
    return () => {
      for (const { track } of edges) psdLeaves[track] = [];
    };
  }, [edges]);

  return (
    <group name="psd">
      {edges.map(({ track }, i) => (
        <group key={track} name={`psd-track-${track}`}>
          <primitive object={panels[i]!.group} />
        </group>
      ))}
    </group>
  );
}
