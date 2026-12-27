import { expect, openViewer, test } from './helpers';

// As in platform/deploy/Caddyfile: scripts from files only; 'unsafe-eval' is for three's texture decoder (embind builds functions).
const POLICY = "script-src 'self' 'wasm-unsafe-eval' 'unsafe-eval'; worker-src 'self' blob:";

test('the page needs no inline script: theme, 3D and workers run', async ({ page }) => {
  await page.route((url) => url.pathname === '/', async (route) => {
    const response = await route.fetch();
    await route.fulfill({ response, headers: { ...response.headers(), 'content-security-policy': POLICY } });
  });
  await page.addInitScript(() => {
    const w = window as Window & { __refused?: string[] };
    w.__refused = [];
    document.addEventListener('securitypolicyviolation', (e) => w.__refused!.push(`${e.effectiveDirective} ${e.blockedURI} ${e.sourceFile}`));
  });
  // The streets bring the one worker that is a file of its own.
  await openViewer(page, { theme: 'dark', world: '1' });
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
  expect(await page.evaluate(() => (window as Window & { __refused?: string[] }).__refused)).toEqual([]);
  // The policy is on: the browser refuses an inline script.
  await page.evaluate(() => {
    const s = document.createElement('script');
    s.textContent = 'window.__inline = true';
    document.head.append(s);
  });
  expect(await page.evaluate(() => '__inline' in window)).toBe(false);
});
