import type { Response } from '@playwright/test';
import { expect, gotoViewer, test, waitHooks } from './helpers';

const MAX_BYTES = 40_000_000;

test('initial payload is at most 40 MB and same-host only (NFR-02)', async ({ page }) => {
  const responses: Response[] = [];
  page.on('response', (r) => responses.push(r));
  await gotoViewer(page);
  await waitHooks(page);
  const mode = await page.evaluate(() => window.__viewer!.assetsMode);
  test.skip(mode === 'placeholder', 'no station assets: placeholder scene');

  const untilReady = responses.filter((r) => r.url().startsWith('http'));
  expect(untilReady.filter((r) => r.url().endsWith('.glb')).length, 'station models loaded').toBeGreaterThanOrEqual(8);
  let bytes = 0;
  for (const r of untilReady) bytes += (await r.body()).length;
  console.log(`NFR-02 payload until ready: ${bytes} B in ${untilReady.length} responses`);
  expect(bytes).toBeLessThanOrEqual(MAX_BYTES);
  // Requests to other hosts fail every test through the guard in helpers.ts.
});
