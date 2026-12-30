import { Billboard } from '@react-three/drei';
import { useFrame } from '@react-three/fiber';
import { useEffect, useMemo, useRef } from 'react';
import {
  AdditiveBlending,
  CanvasTexture,
  Color,
  type Group,
  SRGBColorSpace,
  type Material,
  type Mesh,
  type MeshBasicMaterial,
  type MeshStandardMaterial,
  type Object3D,
} from 'three';
import type { StationFacilityId } from '../assets/facilityIds';
import type { Severity } from '../contracts/types';
import { inView } from '../scene/cutaway';
import { useFloor } from '../scene/floors';
import { FACILITY_BOXES } from '../scene/layout';
import { PickGeometry } from '../scene/PickGeometry';
import { outlineRegistry } from '../scene/picking';
import { useReducedMotion } from '../scene/useReducedMotion';
import { useStation } from '../state/StoreProvider';
import { markerFrame, markerPosition, markerScale, outageKey, parseOutageKey } from './outages';
import { TOKENS } from '../styles/tokens';

/** Light `--crit-signal` ring; the icon is dark `--crit-text` on an ink plate (light `--text`), the dark-ground pair. */
const SIGNAL = TOKENS.light['crit-signal'];
const SIGNAL_COLOR = new Color(SIGNAL);
const ICON = TOKENS.dark['crit-text'];
const PLATE = TOKENS.light.text;
const ICON_SIZE_M = 1.4;
const RING_SIZE_M = 1.8;
const TEXTURE_PX = 128;
/** Drawn last, depth-tested: walls and slabs hide it (owner review v2, shot 09); the ghosted cutaway does not. */
const RING_ORDER = 1000;
const ICON_ORDER = 1001;

const noRaycast = (): void => {};
const noGlow = (): void => {};

export function canvasTexture(draw: (ctx: CanvasRenderingContext2D) => void, [width, height]: readonly [number, number] = [TEXTURE_PX, TEXTURE_PX]): CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (ctx) draw(ctx);
  const texture = new CanvasTexture(canvas);
  texture.colorSpace = SRGBColorSpace;
  return texture;
}

/** x-octagon (lucide `octagon-x` geometry, 24 units) on a round ink plate. */
function drawIcon(ctx: CanvasRenderingContext2D): void {
  const c = TEXTURE_PX / 2;
  ctx.fillStyle = PLATE;
  ctx.beginPath();
  ctx.arc(c, c, c - 1, 0, 2 * Math.PI);
  ctx.fill();
  const unit = (TEXTURE_PX * 0.72) / 24;
  ctx.translate(c - 12 * unit, c - 12 * unit);
  ctx.scale(unit, unit);
  ctx.strokeStyle = ICON;
  ctx.lineWidth = 2.2;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.stroke(new Path2D('M8 2h8l6 6v8l-6 6H8l-6-6V8zM15 9l-6 6M9 9l6 6'));
}

function drawRing(ctx: CanvasRenderingContext2D): void {
  const c = TEXTURE_PX / 2;
  ctx.strokeStyle = SIGNAL;
  ctx.lineWidth = TEXTURE_PX / 10;
  ctx.beginPath();
  ctx.arc(c, c, c - ctx.lineWidth, 0, 2 * Math.PI);
  ctx.stroke();
}

interface Glow {
  set(intensity: number): void;
  restore(): void;
}

/** Emissive clones of the facility's own materials (shared with its siblings, so never edited in place). */
export function glowOn(roots: readonly Object3D[]): Glow {
  const clones = new Map<Material, MeshStandardMaterial>();
  const swapped: { mesh: Mesh; original: Material | Material[]; tinted: Material | Material[] }[] = [];
  const tint = (m: Material): Material => {
    if (!(m as MeshStandardMaterial).isMeshStandardMaterial) return m;
    let c = clones.get(m);
    if (!c) {
      c = (m as MeshStandardMaterial).clone();
      // A copy leaves this out: glass would look another way, and take another program in the middle of the picture. And what it mirrors may come later (FloorMirror.tsx).
      c.onBeforeCompile = m.onBeforeCompile;
      Object.defineProperty(c, 'envMap', Object.getOwnPropertyDescriptor(m, 'envMap')!);
      c.emissive.set(SIGNAL);
      c.emissiveIntensity = 0;
      // Emissive alone washes to white on the bright, env-lit scene (V3): lean the base colour red too.
      c.color.multiply(SIGNAL_COLOR);
      clones.set(m, c);
    }
    return c;
  };
  for (const root of roots) {
    root.traverse((o) => {
      const mesh = o as Mesh;
      if (!mesh.isMesh) return;
      const original = mesh.material;
      const tinted = Array.isArray(original) ? original.map(tint) : tint(original);
      mesh.material = tinted;
      swapped.push({ mesh, original, tinted });
    });
  }
  return {
    set(intensity) {
      for (const c of clones.values()) c.emissiveIntensity = intensity;
    },
    restore() {
      for (const { mesh, original, tinted } of swapped) if (mesh.material === tinted) mesh.material = original;
      for (const c of clones.values()) c.dispose();
    },
  };
}

interface MarkerProps {
  id: StationFacilityId;
  severity: Severity;
  /** When this is another one, the facility may be drawn with more models than before. */
  models: object;
  icon: CanvasTexture;
  ring: CanvasTexture;
}

function OutageMarker({ id, severity, models, icon, ring }: MarkerProps) {
  const reduced = useReducedMotion();
  const onConcourse = useFloor() === 'concourse';
  const root = useRef<Group>(null);
  const ringRef = useRef<Mesh>(null);
  const boxRef = useRef<Mesh>(null);
  const setGlow = useRef<(intensity: number) => void>(noGlow);
  const start = useRef<number | null>(null);

  useEffect(() => {
    // Outline-only proxies (stairs) sit off layer 0; those facilities glow as their pick volume instead.
    const roots = (outlineRegistry.get(`facility:${id}`) ?? []).filter((r) => r.layers.isEnabled(0));
    const volume = boxRef.current;
    if (roots.length === 0 && volume) {
      volume.visible = true;
      const material = volume.material as MeshStandardMaterial;
      setGlow.current = (v) => {
        material.emissiveIntensity = v;
      };
      return () => {
        volume.visible = false;
        setGlow.current = noGlow;
      };
    }
    const g = glowOn(roots);
    setGlow.current = g.set;
    return () => {
      setGlow.current = noGlow;
      g.restore();
    };
  }, [id, models]);

  useFrame(() => {
    if (root.current) root.current.visible = inView({ kind: 'facility', id });
    const now = performance.now();
    start.current ??= now;
    const f = markerFrame(now - start.current, severity, reduced.current);
    const r = ringRef.current;
    if (r) {
      r.scale.setScalar(f.ringScale);
      (r.material as MeshBasicMaterial).opacity = f.ringOpacity;
    }
    setGlow.current(f.glow);
  });

  return (
    <group ref={root} name={`outage:${id}`}>
      <mesh ref={boxRef} visible={false} position={FACILITY_BOXES[id].centre} raycast={noRaycast}>
        <PickGeometry id={id} />
        <meshStandardMaterial
          color="#000000"
          emissive={SIGNAL}
          emissiveIntensity={0}
          transparent
          opacity={0.3}
          depthWrite={false}
        />
      </mesh>
      <Billboard position={markerPosition(id, onConcourse)} scale={markerScale(id)}>
        <mesh ref={ringRef} renderOrder={RING_ORDER} raycast={noRaycast}>
          <planeGeometry args={[RING_SIZE_M, RING_SIZE_M]} />
          <meshBasicMaterial map={ring} transparent opacity={0} blending={AdditiveBlending} depthWrite={false} />
        </mesh>
        <mesh renderOrder={ICON_ORDER} raycast={noRaycast}>
          <planeGeometry args={[ICON_SIZE_M, ICON_SIZE_M]} />
          <meshBasicMaterial map={icon} transparent depthWrite={false} />
        </mesh>
      </Billboard>
    </group>
  );
}

/** Frames drawn with the warm-up visible: enough for the composer to render it once in every pass. */
const WARM_FRAMES = 3;

/**
 * The marker's materials, drawn fully transparent in the first frames under the splash and kept alive after:
 * their shader programs are then compiled in the real render path and survive markers coming and going.
 * Compiling them at the first outage stalled a frame for 150-200 ms (NFR-01).
 */
function WarmMarker({ icon, ring }: { icon: CanvasTexture; ring: CanvasTexture }) {
  const group = useRef<Group>(null);
  const frames = useRef(0);
  useFrame(() => {
    const g = group.current;
    if (!g || !g.visible) return;
    frames.current += 1;
    if (frames.current > WARM_FRAMES) g.visible = false;
  });
  const hidden = { frustumCulled: false, raycast: noRaycast };
  return (
    <group ref={group} name="outage-marker-warm-up">
      <mesh {...hidden} renderOrder={RING_ORDER}>
        <planeGeometry args={[RING_SIZE_M, RING_SIZE_M]} />
        <meshBasicMaterial map={ring} transparent opacity={0} blending={AdditiveBlending} depthWrite={false} />
      </mesh>
      <mesh {...hidden} renderOrder={ICON_ORDER}>
        <planeGeometry args={[ICON_SIZE_M, ICON_SIZE_M]} />
        <meshBasicMaterial map={icon} transparent opacity={0} depthWrite={false} />
      </mesh>
      <mesh {...hidden}>
        <boxGeometry args={[1, 1, 1]} />
        <meshStandardMaterial color="#000000" emissive={SIGNAL} emissiveIntensity={0} transparent opacity={0} depthWrite={false} />
      </mesh>
    </group>
  );
}

/** One marker per out-of-service facility, mounted on the store version that carries the change (NFR-07). */
export function OutageMarkers({ models }: Pick<MarkerProps, 'models'>) {
  const key = useStation((s) => (s.station ? outageKey(s.station.snapshot) : ''));
  const outages = useMemo(() => parseOutageKey(key), [key]);
  const textures = useMemo(() => ({ icon: canvasTexture(drawIcon), ring: canvasTexture(drawRing) }), []);
  useEffect(
    () => () => {
      textures.icon.dispose();
      textures.ring.dispose();
    },
    [textures],
  );
  return (
    <group name="outage-markers">
      <WarmMarker icon={textures.icon} ring={textures.ring} />
      {outages.map(({ id, severity }) => (
        <OutageMarker key={id} id={id} severity={severity} models={models} icon={textures.icon} ring={textures.ring} />
      ))}
    </group>
  );
}
