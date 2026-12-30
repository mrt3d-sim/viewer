export const ASSET_IDS = [
  'shell',
  'signage',
  'escalator',
  'escalator-concourse',
  'lift',
  'lift-street',
  'psd-panel',
  'ticket-gate',
  'ticket-gate-wide',
  'ratangga-head',
  'ratangga-middle',
  'platform-bench',
  'tvm',
  'service-booth',
  'waste-bin',
  'planter',
  'extinguisher-cabinet',
  'crowd-wheelchair',
] as const;

export type AssetId = (typeof ASSET_IDS)[number];

/** Furniture and seated passengers inside the station: loaded after the first frame, each shown as it arrives; on phones first at LOD 1. */
export const LATE_IDS = [
  'platform-bench',
  'tvm',
  'service-booth',
  'waste-bin',
  'planter',
  'extinguisher-cabinet',
  'crowd-wheelchair',
] as const satisfies readonly AssetId[];
export type LateId = (typeof LATE_IDS)[number];
/** What the first frame waits for: the shell, the signs, the trains and the small moving parts. */
export type FirstId = Exclude<AssetId, LateId>;
export const FIRST_IDS = ASSET_IDS.filter((id): id is FirstId => !(LATE_IDS as readonly string[]).includes(id));

/**
 * Drawn with two models, by distance (scene/nearAndFar.ts): the first frame waits for the one for afar, and the one for close by comes late, LOD 0 on a
 * desktop and never on a phone. Here: the LOD for afar, and the one that a phone has close by. The one left out is hardly calmer or smaller than the next.
 */
const AFAR = {
  'ratangga-head': [2, 1],
  'ratangga-middle': [2, 1],
  'psd-panel': [2, 1],
  'ticket-gate': [1, null],
  'ticket-gate-wide': [1, null],
  lift: [1, null],
  'lift-street': [1, null],
} as const satisfies Partial<Record<FirstId, readonly [afar: number, phone: number | null]>>;
/** The ticket machine too, all of it late: from afar with the LOD that a phone starts with. */
export type NearId = keyof typeof AFAR | 'tvm';

/** Crowd figures: loaded at every LOD (LOD 0 on phones only from close by), instanced by the viewer (assets README "Outputs"). */
export const CROWD_IDS = [
  'crowd-office',
  'crowd-hijab',
  'crowd-student',
  'crowd-elder',
  'crowd-casual',
  'crowd-woman-casual',
] as const;
export type CrowdId = (typeof CROWD_IDS)[number];
export const CROWD_LODS = [0, 1, 2] as const;
export type CloseId = LateId | CrowdId;

export interface StationManifest {
  /** What the start loads of each asset: LOD 0, or the one for afar; on phones LOD 1 of the late ones. */
  urls: Record<AssetId, string>;
  /** The models for close by, as far as this device draws them. */
  nearUrls: Partial<Record<NearId, string>>;
  /** LOD 0, 1, 2 urls per crowd figure. */
  crowdUrls: Record<CrowdId, string[]>;
  /** The cars, buses and scooters: the finest models, which a phone does without, and the two coarser levels. null: this station has none. */
  vehicleUrls: { finest: string | null; others: readonly [string, string] } | null;
  /** The shell's baked light by name, in files of their own (vite-plugins/packStation.ts). */
  lightmapUrls: Record<string, string>;
  /** On phones, LOD 0 of the late assets and the crowd figures: loaded once the camera comes close to one. Else empty. */
  closeUrls: Partial<Record<CloseId, string>>;
  /** Size of each file above, and of the LODs that only the other kind of device starts with. */
  bytes: Record<string, number>;
}

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

function entry(list: unknown, key: string, value: unknown): { path: string; bytes: number } | null {
  if (!Array.isArray(list)) return null;
  for (const file of list as unknown[]) {
    if (!isRecord(file) || file[key] !== value) continue;
    const path = file['path'];
    const bytes = file['bytes'];
    if (typeof path !== 'string' || path === '' || typeof bytes !== 'number' || !(bytes >= 0)) return null;
    return { path, bytes };
  }
  return null;
}

export function parseManifest(raw: unknown, baseUrl = '/assets', phone = false): StationManifest | null {
  if (!isRecord(raw) || raw['schemaVersion'] !== 1 || !Array.isArray(raw['assets'])) return null;
  const byId = new Map<string, Record<string, unknown>>();
  for (const a of raw['assets'] as unknown[]) {
    if (isRecord(a) && typeof a['id'] === 'string') byId.set(a['id'], a);
  }
  const base = baseUrl.replace(/\/+$/, '');
  const bytes: Record<string, number> = {};
  const add = (file: { path: string; bytes: number } | null): string | null => {
    if (!file) return null;
    const url = `${base}/${file.path.replace(/^\/+/, '')}`;
    bytes[url] = file.bytes;
    return url;
  };
  const url = (id: string, level: number): string | null => add(entry(byId.get(id)?.['lods'], 'level', level));
  const urls = {} as Record<AssetId, string>;
  for (const id of ASSET_IDS) {
    const u = url(id, 0);
    if (!u) return null;
    urls[id] = u;
  }
  const nearUrls: StationManifest['nearUrls'] = {};
  for (const [id, [afar, onPhone]] of Object.entries(AFAR) as [keyof typeof AFAR, readonly [number, number | null]][]) {
    // Named on every device: prune would drop what the other kind of window has stored.
    const [far, small] = [url(id, afar), onPhone === null ? null : url(id, onPhone)];
    // A station from before has LOD 0 alone.
    if (!far) continue;
    const near = phone ? small : urls[id];
    if (near) nearUrls[id] = near;
    urls[id] = far;
  }
  const closeUrls: StationManifest['closeUrls'] = {};
  for (const id of LATE_IDS) {
    const u = url(id, 1);
    if (!u) return null;
    if (phone) closeUrls[id] = urls[id];
    else if (id === 'tvm') nearUrls[id] = urls[id];
    else continue;
    urls[id] = u;
  }
  const crowdUrls = {} as Record<CrowdId, string[]>;
  for (const id of CROWD_IDS) {
    const lods = CROWD_LODS.map((level) => url(id, level));
    if (lods.some((u) => u === null)) return null;
    crowdUrls[id] = lods as string[];
    if (phone) closeUrls[id] = crowdUrls[id][0]!;
  }
  const [finest, middle, coarse] = CROWD_LODS.map((level) => url('vehicles', level));
  const vehicleUrls = finest && middle && coarse ? { finest: phone ? null : finest, others: [middle, coarse] as const } : null;
  const lightmapUrls: Record<string, string> = {};
  const lightmaps = byId.get('shell')?.['lightmaps'];
  for (const l of Array.isArray(lightmaps) ? (lightmaps as unknown[]) : []) {
    const name = isRecord(l) ? l['name'] : null;
    const u = typeof name === 'string' ? add(entry(lightmaps, 'name', name)) : null;
    if (!u) return null;
    lightmapUrls[name as string] = u;
  }
  return { urls, nearUrls, crowdUrls, closeUrls, vehicleUrls, lightmapUrls, bytes };
}

/** null: this server has no station (or not one this viewer can read), so the placeholder scene stands in. Rejects when it cannot be reached. */
export async function loadManifest(baseUrl: string, phone: boolean): Promise<StationManifest | null> {
  const url = `${baseUrl.replace(/\/+$/, '')}/manifest.json`;
  const res = await fetch(url);
  if (!res.ok && res.status !== 404) throw new Error(`${url} returned ${res.status}`);
  const manifest = res.ok ? parseManifest(await res.json().catch(() => null), baseUrl, phone) : null;
  if (!manifest) console.warn(`[viewer] assets manifest ${url} is ${res.ok ? 'invalid' : 'missing'}; using placeholder scene`);
  return manifest;
}
