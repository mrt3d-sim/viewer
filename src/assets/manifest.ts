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

/** Crowd figures: loaded at every LOD, instanced by the viewer (assets README "Outputs"). */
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

export interface StationManifest {
  urls: Record<AssetId, string>;
  /** LOD 0, 1, 2 urls per crowd figure. */
  crowdUrls: Record<CrowdId, string[]>;
  /** Sum of the bytes of every file above: what the viewer downloads. */
  payloadBytes: number;
}

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

function lodAt(asset: Record<string, unknown>, level: number): { path: string; bytes: number } | null {
  if (!Array.isArray(asset['lods'])) return null;
  for (const lod of asset['lods'] as unknown[]) {
    if (!isRecord(lod) || lod['level'] !== level) continue;
    const path = lod['path'];
    const bytes = lod['bytes'];
    if (typeof path !== 'string' || path === '' || typeof bytes !== 'number' || !(bytes >= 0)) return null;
    return { path, bytes };
  }
  return null;
}

export function parseManifest(raw: unknown, baseUrl = '/assets'): StationManifest | null {
  if (!isRecord(raw) || raw['schemaVersion'] !== 1 || !Array.isArray(raw['assets'])) return null;
  const byId = new Map<string, Record<string, unknown>>();
  for (const a of raw['assets'] as unknown[]) {
    if (isRecord(a) && typeof a['id'] === 'string') byId.set(a['id'], a);
  }
  const base = baseUrl.replace(/\/+$/, '');
  let payloadBytes = 0;
  const url = (id: string, level: number): string | null => {
    const asset = byId.get(id);
    const lod = asset ? lodAt(asset, level) : null;
    if (!lod) return null;
    payloadBytes += lod.bytes;
    return `${base}/${lod.path.replace(/^\/+/, '')}`;
  };
  const urls = {} as Record<AssetId, string>;
  for (const id of ASSET_IDS) {
    const u = url(id, 0);
    if (!u) return null;
    urls[id] = u;
  }
  const crowdUrls = {} as Record<CrowdId, string[]>;
  for (const id of CROWD_IDS) {
    const lods = CROWD_LODS.map((level) => url(id, level));
    if (lods.some((u) => u === null)) return null;
    crowdUrls[id] = lods as string[];
  }
  return { urls, crowdUrls, payloadBytes };
}

export async function loadManifest(baseUrl: string): Promise<StationManifest | null> {
  const url = `${baseUrl.replace(/\/+$/, '')}/manifest.json`;
  try {
    const res = await fetch(url);
    if (!res.ok) {
      console.warn(`[viewer] assets manifest ${url} returned ${res.status}; using placeholder scene`);
      return null;
    }
    const manifest = parseManifest(await res.json(), baseUrl);
    if (!manifest) console.warn(`[viewer] assets manifest ${url} is invalid; using placeholder scene`);
    return manifest;
  } catch (err) {
    console.warn(`[viewer] assets manifest ${url} unavailable (${String(err)}); using placeholder scene`);
    return null;
  }
}
