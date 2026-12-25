import { useFrame, useThree } from '@react-three/fiber';
import { useEffect, useMemo } from 'react';
import { CanvasTexture, DynamicDrawUsage, InstancedBufferAttribute, InstancedBufferGeometry, LinearFilter, Mesh, PlaneGeometry, ShaderMaterial, SRGBColorSpace, Vector2, Vector3, type PerspectiveCamera } from 'three';
import { useI18n, type Lang } from '../i18n/I18nProvider';
import { useReducedMotion } from '../scene/useReducedMotion';
import { TOKENS } from '../styles/tokens';
import { labelHeight, labelLines, LABEL_PX, LABELS, NARROW_PX, placeLabels, type Label, type Place } from './labelPlaces';

const FONT = '600 13px "Archivo Variable", Archivo, system-ui, sans-serif';
const PAD_PX = 8;
/** Metres: only what is this near to the eye hides a name. Farther off, leaves or the building's own wall would cut it. */
export const NEAR_M = 1.5;
/** Pixels of the picture of the names per CSS pixel: sharp on a screen with two. */
const SCALE = 2;

/** All names below one another in one picture, `tops` in CSS pixels, each on a dark plate; how wide each is. */
function draw(canvas: HTMLCanvasElement, names: readonly string[][], tops: readonly number[]): number[] {
  const ctx = canvas.getContext('2d');
  if (!ctx) return names.map(() => 0);
  ctx.font = FONT;
  const widths = names.map((lines) => Math.ceil(Math.max(...lines.map((line) => ctx.measureText(line).width))) + 2 * PAD_PX);
  canvas.width = Math.max(...widths) * SCALE;
  canvas.height = tops.at(-1)! * SCALE;
  ctx.scale(SCALE, SCALE);
  ctx.font = FONT;
  ctx.textBaseline = 'middle';
  names.forEach((lines, i) => {
    const y = tops[i]!;
    ctx.fillStyle = `${TOKENS.light.text}D9`;
    ctx.beginPath();
    ctx.roundRect(0.5, y + 0.5, widths[i]! - 1, labelHeight(lines) - 1, 4);
    ctx.fill();
    ctx.fillStyle = '#FFFFFF';
    lines.forEach((line, k) => ctx.fillText(line, PAD_PX, y + LABEL_PX.height / 2 + 1 + k * LABEL_PX.line));
  });
  return widths;
}

/** Seconds from one look for the places of the names to the next: it takes too long for every frame. */
const LOOK_S = 0.1;
/** Metres from one frame to the next that only a cut of the camera makes, no flight. */
const CUT_M = 20;

/** One draw: a plate for each name, always turned to the camera and always of one size. Nearer things hide it. `across`: how wide the picture is, for their lines. */
export function createLabels(labels: readonly Label[], lang: Lang, across: number) {
  const names = labels.map(({ name, en }) => labelLines((lang === 'en' && en) || name, across));
  const tops = names.reduce((at, lines) => [...at, at.at(-1)! + labelHeight(lines)], [0]);
  const canvas = document.createElement('canvas');
  const picture = new CanvasTexture(canvas);
  picture.colorSpace = SRGBColorSpace;
  picture.minFilter = LinearFilter;
  picture.generateMipmaps = false;
  const plane = new PlaneGeometry(1, 1).translate(0, 0.5, 0);
  const geometry = new InstancedBufferGeometry();
  geometry.setIndex(plane.index);
  geometry.setAttribute('position', plane.attributes.position!);
  geometry.setAttribute('uv', plane.attributes.uv!);
  /** In CSS pixels: how wide and how high each is, and how far down in the picture of all. */
  const size = new InstancedBufferAttribute(new Float32Array(names.length * 3), 3);
  const place = new InstancedBufferAttribute(new Float32Array(names.length * 4), 4).setUsage(DynamicDrawUsage);
  geometry.setAttribute('size', size);
  geometry.setAttribute('place', place);
  geometry.instanceCount = names.length;
  const material = new ShaderMaterial({
    uniforms: { picture: { value: picture }, page: { value: new Vector2(1, 1) }, sheet: { value: new Vector2(1, tops.at(-1)!) } },
    transparent: true,
    depthWrite: false,
    vertexShader: /* glsl */ `
      uniform vec2 page;
      uniform vec2 sheet;
      attribute vec3 size;
      attribute vec4 place;
      varying vec2 vAt;
      varying float vShow;
      void main() {
        vShow = place.w;
        vAt = vec2(uv.x * size.x, sheet.y - size.z - (1.0 - uv.y) * size.y) / sheet;
        vec4 seen = modelViewMatrix * vec4(place.xyz, 1.0);
        gl_Position = projectionMatrix * seen;
        // What stands right before the eye hides it, such as a roof. Whether a building does was asked before: half a name says nothing.
        vec4 nearer = projectionMatrix * vec4(seen.xyz * min(0.95, ${NEAR_M.toFixed(1)} / length(seen.xyz)), 1.0);
        gl_Position.z = nearer.z / nearer.w * gl_Position.w;
        gl_Position.xy += vec2(position.x * size.x, position.y * size.y + ${LABEL_PX.lift.toFixed(1)}) * 2.0 / page * gl_Position.w;
      }`,
    fragmentShader: /* glsl */ `
      uniform sampler2D picture;
      varying vec2 vAt;
      varying float vShow;
      void main() {
        gl_FragColor = texture2D(picture, vAt);
        gl_FragColor.a *= vShow;
        #include <colorspace_fragment>
      }`,
  });
  const mesh = new Mesh(geometry, material);
  mesh.name = 'labels';
  mesh.frustumCulled = false;
  mesh.renderOrder = 1;
  mesh.raycast = () => {};
  let sizes: [number, number][] = [];
  const redraw = (): void => {
    sizes = draw(canvas, names, tops).map((width, i) => [width, labelHeight(names[i]!)]);
    sizes.forEach(([width, height], i) => size.setXYZ(i, width, height, tops[i]!));
    size.needsUpdate = true;
    (material.uniforms['sheet']!.value as Vector2).x = Math.max(1, ...sizes.map(([width]) => width));
    // The picture may have another size than before.
    picture.dispose();
    picture.needsUpdate = true;
  };
  redraw();
  // Once more in the page's own face, when that comes later.
  document.fonts?.load(FONT).then(redraw, () => {});
  const page = material.uniforms['page']!.value as Vector2;
  const eye = new Vector3(Infinity);
  let places: Place[] = [];
  let look = 0;
  return {
    mesh,
    /** `k`: how much of the way to the new places it goes, 0 … 1; `gone`: to nothing, where they are. */
    update(camera: PerspectiveCamera, width: number, height: number, dt: number, k: number, gone = false): void {
      const cut = camera.position.distanceTo(eye) > CUT_M;
      eye.copy(camera.position);
      if (cut || gone) names.forEach((_, i) => place.setW(i, cut ? 0 : place.getW(i) * (1 - k)));
      if (gone) {
        place.needsUpdate = true;
        return;
      }
      look -= dt;
      if (cut || look <= 0 || page.x !== width || page.y !== height) {
        look = LOOK_S;
        page.set(width, height);
        const panel = document.querySelector<HTMLElement>('.station-panel[data-expanded="true"]');
        places = placeLabels(labels, camera, width, height, sizes, panel ? width - panel.offsetLeft : 0, cut ? [] : places);
      }
      places.forEach(({ at, show }, i) => {
        const now = place.getW(i);
        const step = now < 0.01 ? 1 : k;
        if (show > 0) at.forEach((v, axis) => place.setComponent(i, axis, place.getComponent(i, axis) + (v - place.getComponent(i, axis)) * step));
        place.setW(i, now + (show - now) * k);
      });
      place.needsUpdate = true;
    },
    dispose(): void {
      picture.dispose();
      geometry.dispose();
      material.dispose();
    },
  };
}

/** Per second: names come, go and slide along their walls in about a fifth of a second. */
const PACE = 14;
/** And with the page, before the shot at the roundabout: in the time that its bars take (assumption, by eye). */
const GONE_PACE = 3;

/** The names of the buildings (decision 602): the best known ones, the others, or both. Part of the streets, so never in a room or on another floor. */
export function Labels({ known, others, gone }: { known: boolean; others: boolean; gone: boolean }) {
  const { lang } = useI18n();
  const { width, height } = useThree((s) => s.size);
  const reduced = useReducedMotion();
  const across = width < NARROW_PX ? 0 : Infinity;
  const labels = useMemo(() => createLabels(LABELS.filter((l) => (l.known ? known : others)), lang, across), [lang, known, others, across]);
  useEffect(() => () => labels.dispose(), [labels]);
  useFrame(({ camera }, dt) => {
    if (!labels.mesh.parent?.visible) return;
    labels.update(camera as PerspectiveCamera, width, height, dt, reduced.current ? 1 : 1 - Math.exp(-dt * (gone ? GONE_PACE : PACE)), gone);
  });
  return <primitive object={labels.mesh} />;
}
