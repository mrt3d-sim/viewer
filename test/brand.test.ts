import { createHash } from 'node:crypto';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const PNG = 'src/assets/brand/logo-white.png';
const PROVENANCE = 'src/assets/brand/logo-white.provenance.json';
const UPSTREAM_PNG = '../assets/dist/brand/logo-white.png';

const sha256 = (path: string): string => createHash('sha256').update(readFileSync(path)).digest('hex');
const isLfsPointer = (path: string): boolean =>
  readFileSync(path).subarray(0, 24).toString('utf8').startsWith('version https://git-lfs');

describe('brand mark', () => {
  const raw = readFileSync(PROVENANCE, 'utf8');
  const provenance = JSON.parse(raw) as Record<string, unknown>;

  it('is the original project mark, not a downloaded logo', () => {
    expect(provenance.name).toBe('MRT3D Sim project mark');
    expect(provenance.note).toBe('original project mark');
    expect(provenance).not.toHaveProperty('url');
    expect(raw).not.toMatch(/jakartamrt/i);
  });

  it('provenance sha256 matches the PNG', () => {
    expect(sha256(PNG)).toBe(provenance.sha256);
  });

  it.skipIf(!existsSync(UPSTREAM_PNG) || isLfsPointer(UPSTREAM_PNG))('matches the assets build', () => {
    expect(sha256(PNG)).toBe(sha256(UPSTREAM_PNG));
  });

  it('has no logo download script', () => {
    expect(readdirSync('scripts').filter((f) => /logo/i.test(f))).toEqual([]);
  });

  it('alt text names the project mark in both catalogs', () => {
    for (const lang of ['id', 'en']) {
      const catalog = JSON.parse(readFileSync(`src/i18n/${lang}.json`, 'utf8')) as Record<string, string>;
      expect(catalog['brand.logo_alt']).toBe('MRT3D Sim');
    }
  });
});
