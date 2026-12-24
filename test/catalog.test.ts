import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import en from '../src/i18n/en.json';
import id from '../src/i18n/id.json';

const DISCLAIMER_EN = 'Concept/demo — not an official MRT Jakarta product; data simulated.';
const DISCLAIMER_ID = 'Konsep/demo — bukan produk resmi MRT Jakarta; data disimulasikan.';

const catalogs = { id, en } as Record<string, Record<string, string>>;
const idCat = catalogs.id as Record<string, string>;
const enCat = catalogs.en as Record<string, string>;

const ENUMS = ['AlertKey', 'TrainState', 'CrowdLevel', 'Severity', 'FacilityType', 'DayType'] as const;

function readEnum(name: string): string[] {
  const yamlPath = resolve(__dirname, '../../platform/contracts/openapi.yaml');
  if (existsSync(yamlPath)) {
    const yaml = readFileSync(yamlPath, 'utf8');
    const block = new RegExp(`^ {4}${name}:\\n((?: {6,}.*\\n)+)`, 'm').exec(yaml)?.[1] ?? '';
    const inline = /enum:\s*\[([^\]]*)\]/.exec(block)?.[1];
    if (inline) return inline.split(',').map((s) => s.trim());
    const list = [...block.matchAll(/^ {8}- (\S+)\s*$/gm)].map((m) => m[1] as string);
    if (list.length > 0) return list;
  }
  const dts = readFileSync(resolve(__dirname, '../src/contracts/schema.d.ts'), 'utf8');
  const line = new RegExp(`^\\s+${name}: (.+);$`, 'm').exec(dts)?.[1] ?? '';
  return [...line.matchAll(/"([^"]+)"/g)].map((m) => m[1] as string);
}

/** Key families built from a template in the source. */
const DYNAMIC_PREFIXES = ['lang.', 'train.state.', 'crowd.', 'alert.severity.', 'facility.type.', 'level.inline.', 'daytype.', 'mode.', 'panel.tab.', 'incident.type.', 'tour.', 'floor.', 'text.floor.'];

function sourceFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) return sourceFiles(p);
    return /\.(ts|tsx)$/.test(p) && !/\.test\.tsx?$/.test(p) && !p.endsWith('.d.ts') ? [p] : [];
  });
}

const REQUIRED = [
  'app.title', 'hud.speed', 'hud.clock', 'splash.loading', 'splash.download', 'splash.decode', 'splash.warm', 'error.load.title', 'error.load.body', 'error.retry', 'camera.group',
  'camera.overview', 'camera.concourse', 'camera.platform', 'popup.close', 'popup.train.title',
  'popup.field.state', 'popup.field.track', 'popup.field.load', 'popup.field.delay',
  'popup.field.type', 'popup.field.status', 'popup.field.incident', 'popup.incident.none',
  'nav.web', 'nav.dashboard', 'scene.label', 'alerts.resolved', 'hud.wib', 'closed.title', 'mode.return',
  'facility.name', 'level.inline.concourse', 'level.inline.platform',
];

const placeholders = (s: string) => [...s.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort();

describe('catalogs', () => {
  it('have the same key set', () => {
    expect(Object.keys(idCat).sort()).toEqual(Object.keys(enCat).sort());
  });

  it('have no empty values', () => {
    for (const [lang, cat] of Object.entries(catalogs)) {
      for (const [k, v] of Object.entries(cat)) expect(v.trim(), `${lang}:${k}`).not.toBe('');
    }
  });

  it('use the same placeholders per key', () => {
    for (const k of Object.keys(idCat)) {
      expect(placeholders(enCat[k] ?? ''), k).toEqual(placeholders(idCat[k] ?? ''));
    }
  });

  it.each(ENUMS)('cover every %s value', (name) => {
    const values = readEnum(name);
    expect(values.length).toBeGreaterThan(0);
    const prefix: Record<string, string> = {
      AlertKey: '',
      TrainState: 'train.state.',
      CrowdLevel: 'crowd.',
      Severity: 'alert.severity.',
      FacilityType: 'facility.type.',
      DayType: 'daytype.',
    };
    for (const v of values) {
      const key = `${prefix[name]}${v}`;
      expect(idCat, key).toHaveProperty([key]);
      expect(enCat, key).toHaveProperty([key]);
    }
  });

  it('have no unreferenced keys', () => {
    const code = sourceFiles(resolve(__dirname, '../src'))
      .map((f) => readFileSync(f, 'utf8'))
      .join('\n');
    const unused = Object.keys(idCat).filter(
      (k) =>
        !DYNAMIC_PREFIXES.some((p) => k.startsWith(p)) &&
        !new RegExp(`['"\`]${k.replace(/\./g, '\\.')}['"\`]`).test(code),
    );
    expect(unused).toEqual([]);
  });

  it('carry the disclaimers verbatim', () => {
    expect(enCat['disclaimer.en']).toBe(DISCLAIMER_EN);
    expect(idCat['disclaimer.en']).toBe(DISCLAIMER_EN);
    expect(enCat['disclaimer.id']).toBe(DISCLAIMER_ID);
    expect(idCat['disclaimer.id']).toBe(DISCLAIMER_ID);
  });

  it('carry the viewer keys', () => {
    for (const k of REQUIRED) {
      expect(idCat, k).toHaveProperty([k]);
      expect(enCat, k).toHaveProperty([k]);
    }
  });

  it('avoid official-product wording outside the disclaimers', () => {
    for (const [lang, cat] of Object.entries(catalogs)) {
      for (const [k, v] of Object.entries(cat)) {
        if (k.startsWith('disclaimer.')) continue;
        expect(v, `${lang}:${k}`).not.toMatch(/resmi|official|real-?time|live data|data nyata/i);
      }
    }
  });
});
