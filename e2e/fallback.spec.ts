import {
  catalog,
  DISCLAIMER_EN,
  DISCLAIMER_ID,
  expect,
  gotoViewer,
  NARROW_VIEWPORTS,
  setLang,
  test,
  VIEWPORTS,
  waitScene,
} from './helpers';

const VIEWPORTS_ALL = [...VIEWPORTS, NARROW_VIEWPORTS[0]!];

for (const viewport of VIEWPORTS_ALL) {
  for (const lang of ['id', 'en'] as const) {
    test(`${viewport.width}x${viewport.height} ${lang}: lost WebGL context shows the scene fallback`, async ({
      page,
    }, testInfo) => {
      await page.setViewportSize(viewport);
      await setLang(page, lang);
      await gotoViewer(page);
      await waitScene(page);
      const logs: string[] = [];
      page.on('console', (m) => {
        if (m.type() === 'error' && m.text().startsWith('[viewer]')) logs.push(m.text());
      });

      const lost = await page.evaluate(() => {
        const canvas = document.querySelector<HTMLCanvasElement>('.scene-boundary canvas');
        const gl = canvas?.getContext('webgl2') ?? canvas?.getContext('webgl');
        const ext = gl?.getExtension('WEBGL_lose_context');
        ext?.loseContext();
        return ext != null;
      });
      expect(lost, 'WEBGL_lose_context available').toBe(true);

      const t = catalog(lang);
      const alert = page.locator('.scene-fallback [role="alert"]');
      await expect(alert).toContainText(t['error.scene.title']!);
      await expect(alert.getByRole('button', { name: t['error.reload'] })).toBeInViewport({ ratio: 1 });
      await expect(page.locator('.scene-boundary canvas')).toHaveCount(0);
      await expect(page.locator('.sign-band')).toBeVisible();

      const chip = page.locator('.disclaimer-chip');
      await expect(chip.getByText(DISCLAIMER_EN, { exact: true })).toBeInViewport({ ratio: 1 });
      if (lang === 'id') await expect(chip.getByText(DISCLAIMER_ID, { exact: true })).toBeInViewport({ ratio: 1 });

      const a = (await alert.boundingBox())!;
      const c = (await chip.boundingBox())!;
      const apart = a.x >= c.x + c.width || c.x >= a.x + a.width || a.y >= c.y + c.height || c.y >= a.y + a.height;
      expect(apart, `fallback ${JSON.stringify(a)} is clear of the chip ${JSON.stringify(c)}`).toBe(true);
      const covered = await chip.evaluate((el) => {
        const r = el.getBoundingClientRect();
        return [0.05, 0.5, 0.95].flatMap((fx) =>
          [0.15, 0.5, 0.85].filter((fy) => !el.contains(document.elementFromPoint(r.x + fx * r.width, r.y + fy * r.height))),
        );
      });
      expect(covered, 'covered disclaimer points').toEqual([]);
      expect(logs, 'logged once').toHaveLength(1);
      await page.screenshot({ path: testInfo.outputPath('scene-fallback.png') });
    });
  }
}
