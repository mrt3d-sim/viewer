import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { gunzipSync } from 'node:zlib';
import { describe, expect, it } from 'vitest';
import { HASHED_DIR, packStation, splitLightmaps } from './packStation';

function glb(json: object, bin: Buffer): Buffer {
  const pad = (b: Buffer, fill: number) => Buffer.concat([b, Buffer.alloc(-b.length & 3, fill)]);
  const chunk = (type: number, data: Buffer) => {
    const head = Buffer.alloc(8);
    head.writeUInt32LE(data.length, 0);
    head.writeUInt32LE(type, 4);
    return Buffer.concat([head, data]);
  };
  const chunks = Buffer.concat([chunk(0x4e4f534a, pad(Buffer.from(JSON.stringify(json)), 0x20)), chunk(0x004e4942, pad(bin, 0))]);
  const head = Buffer.alloc(12);
  head.write('glTF');
  head.writeUInt32LE(2, 4);
  head.writeUInt32LE(12 + chunks.length, 8);
  return Buffer.concat([head, chunks]);
}

interface Parsed {
  buffers: { byteLength: number }[];
  bufferViews: { byteOffset: number; byteLength: number; extensions?: { EXT_meshopt_compression: { byteOffset: number; byteLength: number } } }[];
  materials: { name?: string; occlusionTexture?: object; extras?: { lightMap?: string } }[];
}
function open(file: Buffer): { json: Parsed; bin: Buffer } {
  const n = file.readUInt32LE(12);
  return { json: JSON.parse(file.subarray(20, 20 + n).toString()) as Parsed, bin: file.subarray(28 + n) };
}

const basisu = (source: number) => ({ extensions: { KHR_texture_basisu: { source } } });
/** Buffer 0: floor (5 bytes), lightmap (9), a compressed vertex view (3). Buffer 1 is the meshopt fallback, without bytes. */
const shell = () =>
  glb(
    {
      buffers: [{ byteLength: 27 }, { byteLength: 12 }],
      bufferViews: [
        { buffer: 0, byteOffset: 0, byteLength: 5 },
        { buffer: 0, byteOffset: 8, byteLength: 9 },
        { buffer: 1, byteOffset: 0, byteLength: 12, extensions: { EXT_meshopt_compression: { buffer: 0, byteOffset: 24, byteLength: 3 } } },
      ],
      images: [{ name: 'floor', bufferView: 0 }, { name: 'lightmap-platform', bufferView: 1 }],
      textures: [basisu(1), basisu(0)],
      materials: [
        { name: 'a', occlusionTexture: { index: 0, texCoord: 1 }, extras: { lightMap: 'lightmap-platform' } },
        { name: 'b', occlusionTexture: { index: 0, texCoord: 1 }, extras: { lightMap: 'lightmap-platform' } },
        { name: 'c', occlusionTexture: { index: 1 } },
      ],
    },
    Buffer.from('floor\0\0\0lightmap!\0\0\0\0\0\0\0vtx'),
  );

describe('splitLightmaps', () => {
  it('lifts each lightmap once and keeps every other byte where the file says it is', () => {
    const out = splitLightmaps(shell());
    expect(out.lightmaps.map((l) => [l.name, l.data.toString()])).toEqual([['lightmap-platform', 'lightmap!']]);
    const { json, bin } = open(out.glb);
    expect(out.glb.readUInt32LE(8)).toBe(out.glb.length);
    const view = (i: number) => {
      const v = json.bufferViews[i]!;
      const r = v.extensions?.EXT_meshopt_compression ?? v;
      return bin.subarray(r.byteOffset, r.byteOffset + r.byteLength).toString();
    };
    expect([view(0), view(1), view(2)]).toEqual(['floor', '', 'vtx']);
    expect(json.buffers.map((b) => b.byteLength)).toEqual([16, 12]);
    expect(json.materials.map((m) => [m.occlusionTexture !== undefined, m.extras?.lightMap])).toEqual([
      [false, 'lightmap-platform'],
      [false, 'lightmap-platform'],
      [true, undefined],
    ]);
  });
});

describe('packStation', () => {
  it('puts a gzip twin beside each model, for the web server of the image', () => {
    const dir = mkdtempSync(join(tmpdir(), 'packed-'));
    try {
      mkdirSync(join(dir, 'in'));
      writeFileSync(join(dir, 'in/shell.glb'), shell());
      writeFileSync(join(dir, 'in/manifest.json'), JSON.stringify({ assets: [{ kind: 'shell', lods: [{ path: 'shell.glb', bytes: 0 }] }] }));
      packStation(join(dir, 'in'), join(dir, 'out'));
      const files = join(dir, 'out', HASHED_DIR);
      const [model, twin, lightmap] = readdirSync(files).sort((a, b) => Number(a.endsWith('.ktx2')) - Number(b.endsWith('.ktx2')) || a.length - b.length);
      expect(twin).toBe(`${model}.gz`);
      expect(lightmap, 'KTX2 is packed inside already').toMatch(/\.ktx2$/);
      expect(gunzipSync(readFileSync(join(files, twin!))).equals(readFileSync(join(files, model!)))).toBe(true);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});

const dist = resolve(process.cwd(), '../assets/dist');

describe.skipIf(!existsSync(join(dist, 'manifest.json')))('packStation on the station of ../assets', () => {
  it('gives every model a hashed name with its real size, and the shell its lightmaps beside it', () => {
    const out = mkdtempSync(join(tmpdir(), 'packed-'));
    try {
      packStation(dist, out);
      const manifest = JSON.parse(readFileSync(join(out, 'manifest.json'), 'utf8')) as {
        assets: { kind: string; lods: { path: string; bytes: number }[]; lightmaps?: { name: string; path: string; bytes: number }[] }[];
      };
      for (const asset of manifest.assets) {
        for (const file of [...asset.lods, ...(asset.lightmaps ?? [])]) {
          expect(file.path).toMatch(/^h\/[\w.-]+\.[0-9a-f]{10}\.(glb|ktx2)$/);
          expect(readFileSync(join(out, file.path)).length, file.path).toBe(file.bytes);
        }
      }
      const shellAsset = manifest.assets.find((a) => a.kind === 'shell')!;
      expect(shellAsset.lightmaps?.map((l) => l.name).sort()).toEqual(['lightmap-concourse', 'lightmap-platform']);
      expect(shellAsset.lods[0]!.bytes, 'the first frame needs little of the shell').toBeLessThan(1_000_000);
    } finally {
      rmSync(out, { recursive: true, force: true });
    }
  });
});
