import { createHash } from 'node:crypto';
import { cpSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { basename, extname, join } from 'node:path';
import { gzipSync } from 'node:zlib';

/** Folder of the files whose name holds a hash of their content: Caddy sends them as immutable, the viewer keeps them in Cache Storage. */
export const HASHED_DIR = 'h';

const JSON_CHUNK = 0x4e4f534a;
const BIN_CHUNK = 0x004e4942;

interface View {
  buffer: number;
  byteOffset?: number;
  byteLength: number;
  extensions?: { EXT_meshopt_compression?: { buffer: number; byteOffset?: number; byteLength: number } };
}
interface Gltf {
  buffers: { byteLength: number }[];
  bufferViews: View[];
  images?: { name?: string; bufferView: number }[];
  textures?: { extensions?: { KHR_texture_basisu?: { source: number } } }[];
  materials?: { occlusionTexture?: { index: number }; extras?: { lightMap?: string } }[];
}
interface Lod {
  path: string;
  bytes: number;
}
interface Manifest {
  assets: { kind: string; lods: Lod[]; lightmaps?: (Lod & { name: string })[] }[];
}

const padded = (n: number, to: number): number => Math.ceil(n / to) * to;

function chunk(type: number, data: Buffer, fill: number): Buffer {
  const out = Buffer.alloc(8 + padded(data.length, 4), fill);
  out.writeUInt32LE(out.length - 8, 0);
  out.writeUInt32LE(type, 4);
  data.copy(out, 8);
  return out;
}

/**
 * Takes the baked lightmaps out of the shell, byte for byte, so that they can load after the first frame: they are most
 * of its size and light only the inside. The materials keep `extras.lightMap`, the name the viewer puts them back by.
 */
export function splitLightmaps(glb: Buffer): { glb: Buffer; lightmaps: { name: string; data: Buffer }[] } {
  const jsonLength = glb.readUInt32LE(12);
  const json = JSON.parse(glb.subarray(20, 20 + jsonLength).toString('utf8')) as Gltf;
  const bin = glb.subarray(20 + jsonLength + 8);
  const bytes = (r: { byteOffset?: number; byteLength: number }): Buffer => bin.subarray(r.byteOffset ?? 0, (r.byteOffset ?? 0) + r.byteLength);

  const lifted = new Map<number, { name: string; data: Buffer }>();
  for (const material of json.materials ?? []) {
    const name = material.extras?.lightMap;
    if (!name || !material.occlusionTexture) continue;
    const source = json.textures?.[material.occlusionTexture.index]?.extensions?.KHR_texture_basisu?.source;
    const image = source === undefined ? undefined : json.images?.[source];
    if (!image) throw new Error(`packStation: no KTX2 image behind the lightmap ${name}`);
    if (!lifted.has(image.bufferView)) lifted.set(image.bufferView, { name, data: bytes(json.bufferViews[image.bufferView]!) });
    delete material.occlusionTexture;
  }

  const parts: Buffer[] = [];
  let at = 0;
  json.bufferViews.forEach((view, i) => {
    const range = view.extensions?.EXT_meshopt_compression ?? view;
    if (range.buffer !== 0) return;
    // The image and texture entries stay, unused, so that no index in the file has to move.
    const data = lifted.has(i) ? Buffer.alloc(0) : bytes(range);
    range.byteOffset = at;
    range.byteLength = data.length;
    const part = Buffer.alloc(padded(data.length, 8));
    data.copy(part);
    parts.push(part);
    at += part.length;
  });
  json.buffers[0]!.byteLength = at;

  const chunks = [chunk(JSON_CHUNK, Buffer.from(JSON.stringify(json)), 0x20), chunk(BIN_CHUNK, Buffer.concat(parts), 0)];
  const header = Buffer.alloc(12);
  header.write('glTF', 0, 'latin1');
  header.writeUInt32LE(2, 4);
  header.writeUInt32LE(12 + chunks[0]!.length + chunks[1]!.length, 8);
  return { glb: Buffer.concat([header, ...chunks]), lightmaps: [...lifted.values()] };
}

/** Writes the station of the `assets` repo as the viewer serves it: models under hashed names, the lightmaps beside the shell. */
export function packStation(src: string, out: string): void {
  const manifest = JSON.parse(readFileSync(join(src, 'manifest.json'), 'utf8')) as Manifest;
  mkdirSync(join(out, HASHED_DIR), { recursive: true });
  const put = (name: string, data: Buffer): Lod => {
    const ext = extname(name);
    const hash = createHash('sha256').update(data).digest('hex').slice(0, 10);
    const path = `${HASHED_DIR}/${basename(name, ext)}.${hash}${ext}`;
    writeFileSync(join(out, path), data);
    // Meshopt leaves the last packing to the transport, and Caddy does not pack models. The web server of the image (busybox httpd) sends this twin to
    // whoever takes gzip: 0.6 MB less before the first frame.
    if (ext === '.glb') writeFileSync(join(out, `${path}.gz`), gzipSync(data));
    return { path, bytes: data.length };
  };
  for (const asset of manifest.assets) {
    for (const lod of asset.lods) {
      let data: Buffer = readFileSync(join(src, lod.path));
      if (asset.kind === 'shell') {
        const split = splitLightmaps(data);
        data = split.glb;
        asset.lightmaps = split.lightmaps.map((l) => ({ name: l.name, ...put(`${l.name}.ktx2`, l.data) }));
      }
      Object.assign(lod, put(lod.path, data));
    }
  }
  // The loading screen draws the mark itself (index.html).
  cpSync(src, out, { recursive: true, filter: (file) => !['.glb', '.lottie'].includes(extname(file)) });
  writeFileSync(join(out, 'manifest.json'), JSON.stringify(manifest));
}

// `node packStation.ts <assets dist> <output>`: the Dockerfile packs the station outside the app build.
if (import.meta.main) packStation(process.argv[2]!, process.argv[3]!);
