import { createHash } from 'node:crypto';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const THEMES = ['light', 'dark'] as const;
const png = (t: string) => `src/assets/brand/logo-${t}.png`;
const upstream = (t: string) => `../assets/dist/brand/logo-${t}.png`;

const sha256 = (path: string): string => createHash('sha256').update(readFileSync(path)).digest('hex');
const isLfsPointer = (path: string): boolean =>
  readFileSync(path).subarray(0, 24).toString('utf8').startsWith('version https://git-lfs');

describe.each(THEMES)('brand mark (%s)', (theme) => {
  const raw = readFileSync(`src/assets/brand/logo-${theme}.provenance.json`, 'utf8');
  const provenance = JSON.parse(raw) as Record<string, unknown>;

  it('is the original project mark, not a downloaded logo', () => {
    expect(provenance.name).toBe('MRT3D Sim project mark');
    expect(provenance.note).toBe('original project mark');
    expect(provenance.variant).toBe(theme);
    expect(provenance).not.toHaveProperty('url');
    expect(raw).not.toMatch(/jakartamrt/i);
  });

  it('provenance sha256 matches the PNG', () => {
    expect(sha256(png(theme))).toBe(provenance.sha256);
  });

  it.skipIf(!existsSync(upstream(theme)) || isLfsPointer(upstream(theme)))('matches the assets build', () => {
    expect(sha256(png(theme))).toBe(sha256(upstream(theme)));
  });
});

describe('brand', () => {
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
