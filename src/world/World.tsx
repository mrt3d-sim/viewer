import { useFrame, useThree } from '@react-three/fiber';
import { useEffect, useEffectEvent, useMemo, useRef } from 'react';
import { DataTexture, LinearFilter, LinearMipmapLinearFilter, MeshStandardMaterial, RepeatWrapping, type BufferGeometry, type Group, type Mesh } from 'three';
import { getShellView } from '../scene/cutaway';
import { fadeMap, GROUND_Y, groundFade } from '../scene/Ground';
import { useReducedMotion } from '../scene/useReducedMotion';
import { programsReady, startPrograms } from '../scene/warmUp';
import street from './street.json';
import { blockGeometry, flatGeometry } from './worldGeometry';

/** DESIGN `--dur-slow` is for the page; a street that comes in needs longer (assumption, by eye). */
const FADE_MS = 600;

/** One storey, with a faint line at its floor. */
function storeyMap(): DataTexture {
  const px = 32;
  const data = new Uint8Array(px * 4).fill(255).fill(205, 0, 3 * 4);
  const map = new DataTexture(data, 1, px);
  map.wrapT = RepeatWrapping;
  map.magFilter = LinearFilter;
  map.minFilter = LinearMipmapLinearFilter;
  map.generateMipmaps = true;
  map.anisotropy = 8;
  map.needsUpdate = true;
  return map;
}

function build() {
  const fade = fadeMap();
  const storey = storeyMap();
  return {
    flat: flatGeometry(street),
    blocks: blockGeometry(street, groundFade),
    // All of it lies at one height, on the ground: the later shape wins, and none can flicker.
    paint: new MeshStandardMaterial({ vertexColors: true, roughness: 0.95, alphaMap: fade, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -8 }),
    walls: new MeshStandardMaterial({ vertexColors: true, roughness: 0.9, map: storey, transparent: true }),
    fade,
    storey,
  };
}

function setOpacity(group: Group, opacity: number): void {
  for (const mesh of group.children as Mesh<BufferGeometry, MeshStandardMaterial>[]) mesh.material.opacity = opacity;
}

/**
 * The streets round the station (`?world=1`): roads, pavements, the round pond and plain blocks from OpenStreetMap, mirrored
 * as our station is. Drawn only with the street, so never in a room, in the cutaway or on another floor.
 */
export function World({ onShow }: { onShow(shown: boolean): void }) {
  const get = useThree((s) => s.get);
  const group = useRef<Group>(null);
  const state = useRef({ ready: false, shown: false, since: 0, opacity: 0 });
  const reduced = useReducedMotion();
  const parts = useMemo(() => build(), []);

  useEffect(() => {
    let live = true;
    const { gl, scene, camera } = get();
    if (group.current) startPrograms(gl, group.current, camera, scene);
    void programsReady(gl).then(() => {
      if (live) state.current.ready = true;
    });
    return () => {
      live = false;
      for (const part of Object.values(parts)) part.dispose();
    };
  }, [get, parts]);

  const show = useEffectEvent(onShow);
  useEffect(() => () => show(false), []);

  useFrame(() => {
    const s = state.current;
    const shown = s.ready && getShellView() === 'street';
    if (shown !== s.shown) {
      s.shown = shown;
      group.current!.visible = shown;
      onShow(shown);
    }
    if (!shown || s.opacity === 1) return;
    s.since ||= performance.now();
    s.opacity = reduced.current ? 1 : Math.min(1, (performance.now() - s.since) / FADE_MS);
    setOpacity(group.current!, s.opacity);
  });

  return (
    <group ref={group} name="world" position={[0, GROUND_Y, 0]} visible={false}>
      <mesh geometry={parts.flat} material={parts.paint} renderOrder={-1} receiveShadow />
      <mesh geometry={parts.blocks} material={parts.walls} renderOrder={-0.5} />
    </group>
  );
}
