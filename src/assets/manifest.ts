export const ASSET_IDS = [
  'shell',
  'signage',
  'escalator',
  'escalator-concourse',
  'lift',
  'entrance-stub',
  'psd-panel',
  'ticket-gate',
  'ratangga-head',
  'ratangga-middle',
  'bench',
] as const;

export type AssetId = (typeof ASSET_IDS)[number];

export interface StationManifest {
  urls: Record<AssetId, string>;
  /** Sum of the level-0 bytes of the assets above: what the viewer downloads. */
  payloadBytes: number;
}

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

function levelZero(asset: Record<string, unknown>): { path: string; bytes: number } | null {
  if (!Array.isArray(asset['lods'])) return null;
  for (const lod of asset['lods'] as unknown[]) {
    if (!isRecord(lod) || lod['level'] !== 0) continue;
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
  const urls = {} as Record<AssetId, string>;
  let payloadBytes = 0;
  for (const id of ASSET_IDS) {
    const asset = byId.get(id);
    const lod = asset ? levelZero(asset) : null;
    if (!lod) return null;
    urls[id] = `${base}/${lod.path.replace(/^\/+/, '')}`;
    payloadBytes += lod.bytes;
  }
  return { urls, payloadBytes };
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
