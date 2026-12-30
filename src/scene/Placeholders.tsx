import { BoxGeometry, CapsuleGeometry, Group, Mesh, MeshStandardMaterial, type Material } from 'three';
import { layoutAnchors } from '../assets/anchors';
import { CROWD_IDS, CROWD_LODS } from '../assets/manifest';
import type { PropId, StationAssets } from '../assets/useStationAssets';
import {
  BOX_CENTRE_X,
  BOX_LENGTH,
  CONCOURSE_PUBLIC,
  CONCOURSE_Y,
  PLATFORM_EDGE,
  PLATFORM_LENGTH,
  RAIL_Y,
  STREET_Y,
  TRACKBED_Z,
  type Vec3,
} from './layout';

/** DESIGN "3D look" material tokens (base colour, metalness, roughness). */
export const MATERIAL_TOKENS = {
  stainless: { color: '#B8BCC2', metalness: 1, roughness: 0.25 },
  glass: { color: '#2A3237', metalness: 0, roughness: 0.05, opacity: 0.12 },
  /** Clear like the rest, one sees only the bars of a shaft. */
  liftGlass: { color: '#6E8F9A', metalness: 0, roughness: 0.05, opacity: 0.25 },
  signPanel: { color: '#111721', metalness: 0, roughness: 0.4 },
  baffle: { color: '#D7DADF', metalness: 0.8, roughness: 0.3 },
  floorPlatform: { color: '#B9BCC4', metalness: 0, roughness: 0.5 },
  floorConcourse: { color: '#7A6A60', metalness: 0, roughness: 0.55 },
  wallPanel: { color: '#C9CCD1', metalness: 0.6, roughness: 0.35 },
  trainBody: { color: '#C4C8CE', metalness: 1, roughness: 0.3 },
} as const;

type Token = keyof typeof MATERIAL_TOKENS;

export function tokenMaterial(token: Token): MeshStandardMaterial {
  const t: { color: string; metalness: number; roughness: number; opacity?: number } = MATERIAL_TOKENS[token];
  const m = new MeshStandardMaterial({ color: t.color, metalness: t.metalness, roughness: t.roughness });
  if (t.opacity !== undefined) {
    m.transparent = true;
    m.opacity = t.opacity;
    m.depthWrite = false;
  }
  return m;
}

function box(name: string, size: Vec3, position: Vec3, material: Material): Mesh {
  const mesh = new Mesh(new BoxGeometry(...size), material);
  mesh.name = name;
  mesh.position.set(...position);
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  return mesh;
}

/**
 * Sloped stainless escalator primitive in the prop convention (length x 1.6 m footprint centred on the
 * root, lower end −X at y 0, upper end +X at `rise`), with a `<name>-steps` node like the props.
 */
export function slopedEscalator(name: string, rise: number, length: number): Group {
  const root = new Group();
  root.name = name;
  const slope = new Group();
  slope.position.set(0, rise / 2, 0);
  slope.rotation.z = Math.atan2(rise, length);
  const run = Math.hypot(length, rise);
  const stainless = tokenMaterial('stainless');
  const glass = tokenMaterial('glass');
  const dark = tokenMaterial('signPanel');
  // Step path along the truss top, as the props' `-steps` extras; the `-step` tread sits at its end.
  const stepPitch = 0.4;
  const part = (Math.floor(run / stepPitch) * stepPitch) / run;
  const [x, y] = [length * (part - 0.5), rise * part];
  const steps = new Group();
  steps.name = `${name}-steps`;
  steps.userData = { path: [-length / 2, 0, x, y], stepPitch };
  steps.add(box(`${name}-step`, [0.36, 0.08, 1.0], [x, y + 0.04, 0], tokenMaterial('baffle')));
  root.add(steps);
  // One `-handrails` node with the props' scroll extras (assets README); the dark rails carry no map to scroll.
  const handrails = new Group();
  handrails.name = `${name}-handrails`;
  handrails.userData = { scrollAxis: 'u', speedMatchesSteps: true, uPerMetre: 4 };
  handrails.add(
    box(`${name}-handrail-l`, [run, 0.06, 0.08], [0, 0.93, -0.75], dark),
    box(`${name}-handrail-r`, [run, 0.06, 0.08], [0, 0.93, 0.75], dark),
  );
  slope.add(
    box(`${name}-truss`, [run, 0.6, 1.6], [0, -0.3, 0], stainless),
    box(`${name}-balustrade-l`, [run, 0.9, 0.04], [0, 0.45, -0.75], glass),
    box(`${name}-balustrade-r`, [run, 0.9, 0.04], [0, 0.45, 0.75], glass),
    handrails,
  );
  root.add(slope);
  return root;
}

function psdPanel(): Group {
  const root = new Group();
  root.name = 'psd-panel';
  const stainless = tokenMaterial('stainless');
  const glass = tokenMaterial('glass');
  root.add(
    box('psd-panel-frame', [5, 0.3, 0.12], [0, 2.25, 0], stainless),
    box('psd-panel-fixed-glass-l', [1.5, 2.1, 0.03], [-1.75, 1.05, -0.05], glass),
    box('psd-panel-fixed-glass-r', [1.5, 2.1, 0.03], [1.75, 1.05, -0.05], glass),
    box('psd-panel-jamb-l', [0.06, 2.1, 0.1], [-2.47, 1.05, 0], stainless),
    box('psd-panel-jamb-r', [0.06, 2.1, 0.1], [2.47, 1.05, 0], stainless),
  );
  for (const [side, dir] of [['left', -1], ['right', 1]] as const) {
    const leaf = new Group();
    leaf.name = `psd-panel-leaf-${side}`;
    leaf.userData = { slideAxis: 'x', slideDistance: dir };
    leaf.add(
      box(`psd-panel-leaf-${side}-glass`, [1, 2.1, 0.03], [dir * 0.5, 1.05, 0.05], glass),
      box(`psd-panel-leaf-${side}-frame`, [0.05, 2.1, 0.05], [dir * 0.025, 1.05, 0.05], stainless),
    );
    root.add(leaf);
  }
  return root;
}

function ticketGate(): Group {
  const root = new Group();
  root.name = 'ticket-gate';
  root.add(
    box('ticket-gate-body', [1.6, 0.95, 0.3], [0, 0.475, 0], tokenMaterial('stainless')),
    box('ticket-gate-top', [1.6, 0.05, 0.34], [0, 0.975, 0], tokenMaterial('signPanel')),
  );
  return root;
}

/** Glass shaft 2 x 2 m, `height` tall (lift 11 m, lift-street 13 m incl. shaft head), car at the floor; doors +Z. */
function lift(name: string, height: number): Group {
  const root = new Group();
  root.name = name;
  root.add(
    box(`${name}-glass`, [2, height, 2], [0, height / 2, 0], tokenMaterial('liftGlass')),
    box(`${name}-car`, [1.7, 2.4, 1.7], [0, 1.2, 0], tokenMaterial('stainless')),
  );
  return root;
}

/** Car 20 x 3.7 x 3.0 m on the rail (y 0), floor 1.15 m (assets README "Ratangga cars"). */
function car(name: string): Group {
  const root = new Group();
  root.name = name;
  root.add(
    box(`${name}-skirt`, [20, 0.8, 2.8], [0, 0.4, 0], tokenMaterial('signPanel')),
    box(`${name}-body`, [20, 2.9, 3.0], [0, 2.25, 0], tokenMaterial('trainBody')),
  );
  return root;
}

/** One box of the prop's budget size (assets config/budget.yaml), base on y 0. */
function block(name: string, size: Vec3, token: Token): Group {
  const root = new Group();
  root.name = name;
  root.add(box(`${name}-body`, size, [0, size[1] / 2, 0], tokenMaterial(token)));
  return root;
}

/** Capsule figure 1.7 m tall standing on y 0, the old crowd marker. */
function figure(): Group {
  const root = new Group();
  root.name = 'crowd-figure';
  const mesh = new Mesh(new CapsuleGeometry(0.22, 1.26, 2, 6), tokenMaterial('wallPanel'));
  mesh.position.y = 0.85;
  root.add(mesh);
  return root;
}

/** Placeholder mode (no manifest): primitive props in the same convention and layout anchors. */
export function createPlaceholderAssets(): StationAssets {
  const props: Record<PropId, Group> = {
    escalator: slopedEscalator('escalator', CONCOURSE_Y, 17.5),
    'escalator-concourse': slopedEscalator('escalator-concourse', STREET_Y - CONCOURSE_Y, 21),
    lift: lift('lift', 11),
    'lift-street': lift('lift-street', 13),
    'psd-panel': psdPanel(),
    'ticket-gate': ticketGate(),
    'ticket-gate-wide': block('ticket-gate-wide', [2, 1, 1.5], 'stainless'),
    'ratangga-head': car('ratangga-head'),
    'ratangga-middle': car('ratangga-middle'),
    'platform-bench': block('platform-bench', [1.57, 0.5, 0.47], 'stainless'),
    tvm: block('tvm', [1.0, 1.9, 0.9], 'wallPanel'),
    'service-booth': block('service-booth', [1.95, 2.5, 1.6], 'wallPanel'),
    'waste-bin': block('waste-bin', [0.6, 0.95, 0.5], 'stainless'),
    planter: block('planter', [1.0, 1.4, 1.0], 'signPanel'),
    'extinguisher-cabinet': block('extinguisher-cabinet', [0.6, 0.9, 0.35], 'signPanel'),
    'crowd-wheelchair': block('crowd-wheelchair', [0.73, 1.3, 1.15], 'signPanel'),
  };
  const lods = CROWD_LODS.map(figure);
  const crowd = Object.fromEntries(CROWD_IDS.map((id) => [id, lods])) as unknown as StationAssets['crowd'];
  return { mode: 'placeholder', shell: null, signage: null, props, near: {}, crowd, vehicles: null, lit: true, whole: true, anchors: layoutAnchors() };
}

/** Shell slabs from layout.ts: platform, trackbeds and the public concourse floor (named as in the shell, for the cutaway). */
export function PlaceholderShell() {
  const trackbedWidth = TRACKBED_Z[2][1] - TRACKBED_Z[2][0];
  const platform = MATERIAL_TOKENS.floorPlatform;
  const concourse = MATERIAL_TOKENS.floorConcourse;
  return (
    <group name="placeholder-shell">
      <mesh position={[0, RAIL_Y / 2, 0]} receiveShadow>
        <boxGeometry args={[PLATFORM_LENGTH, -RAIL_Y, PLATFORM_EDGE * 2]} />
        <meshStandardMaterial color={platform.color} roughness={platform.roughness} />
      </mesh>
      {([1, 2] as const).map((track) => (
        <mesh
          key={track}
          position={[BOX_CENTRE_X, RAIL_Y - 0.25, (TRACKBED_Z[track][0] + TRACKBED_Z[track][1]) / 2]}
          receiveShadow
        >
          <boxGeometry args={[BOX_LENGTH, 0.5, trackbedWidth]} />
          <meshStandardMaterial color="#3A3F47" roughness={0.9} />
        </mesh>
      ))}
      <group name="SHELL-concourse-floor">
        {CONCOURSE_PUBLIC.map((r, i) => (
          <mesh key={i} position={[(r.x[0] + r.x[1]) / 2, CONCOURSE_Y - 0.5, (r.z[0] + r.z[1]) / 2]} receiveShadow>
            <boxGeometry args={[r.x[1] - r.x[0], 1, r.z[1] - r.z[0]]} />
            <meshStandardMaterial color={concourse.color} roughness={concourse.roughness} />
          </mesh>
        ))}
      </group>
    </group>
  );
}
