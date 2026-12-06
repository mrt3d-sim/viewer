import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { Response } from '@playwright/test';
import { ASSET_IDS, CROWD_IDS, CROWD_LODS } from '../src/assets/manifest';
import { expect, gotoViewer, test, waitHooks } from './helpers';

const MAX_BYTES = 40_000_000;
const REPO = fileURLToPath(new URL('../', import.meta.url));
const MANIFEST_FILE = resolve(REPO, process.env['ASSETS_DIR'] ?? '../assets/dist', 'manifest.json');

test('initial payload is at most 40 MB and same-host only (NFR-02)', async ({ page }) => {
  const responses: Response[] = [];
  page.on('response', (r) => responses.push(r));
  const manifest = page.waitForResponse((r) => new URL(r.url()).pathname === '/assets/manifest.json');
  await gotoViewer(page);
  const status = (await manifest).status();
  // The only skip: there is no manifest to serve. One that exists, or is served, must load in full.
  test.skip(status === 404 && !existsSync(MANIFEST_FILE), 'no assets manifest: placeholder scene');
  expect(status, 'assets manifest served').toBe(200);
  await waitHooks(page);
  expect(await page.evaluate(() => window.__viewer!.assetsMode), 'a served manifest loads every asset').toBe('manifest');

  const untilReady = responses.filter((r) => r.url().startsWith('http'));
  expect(untilReady.filter((r) => r.url().endsWith('.glb')).length, 'station models loaded').toBeGreaterThanOrEqual(ASSET_IDS.length + CROWD_IDS.length * CROWD_LODS.length);
  let bytes = 0;
  for (const r of untilReady) bytes += (await r.body()).length;
  console.log(`NFR-02 payload until ready: ${bytes} B in ${untilReady.length} responses`);
  expect(bytes).toBeLessThanOrEqual(MAX_BYTES);
  // Requests to other hosts fail every test through the guard in helpers.ts.
});
