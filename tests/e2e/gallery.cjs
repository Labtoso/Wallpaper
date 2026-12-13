// Run against a served build: GALLERY_URL=http://127.0.0.1:8137 node tests/e2e/gallery.cjs
// Requires playwright-core (or PLAYWRIGHT_MODULE pointing to it) and Chromium.
const assert = require('node:assert/strict');
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright-core');

(async () => {
  const origin = process.env.GALLERY_URL || 'http://127.0.0.1:8137';
  const browser = await chromium.launch({ executablePath: process.env.CHROMIUM || '/usr/bin/chromium' });
  try {
    for (const [width, height, mobile, reducedMotion] of [[1440, 900, false, 'no-preference'], [390, 844, true, 'reduce'], [390, 844, true, 'no-preference']]) {
      const page = await browser.newPage({ viewport: { width, height }, hasTouch: mobile, isMobile: mobile, reducedMotion });
      const errors = [];
      page.on('pageerror', e => errors.push(e.message));
      // Exercise a mixed pack regardless of what the owner currently publishes.
      await page.route(/\/manifest\.json\?/, async route => {
        const response = await route.fetch();
        const manifest = await response.json();
        const pack = manifest.packs.find(p => p.category === 'svg-scenes' && !p.hidden);
        assert.ok(pack, 'fixture needs a publicly listed SVG pack');
        const motif = manifest.motifs.find(m => m.pack === pack.slug);
        const mixed = { ...motif, slug: 'fixture-minecraft-lighthouse', title: 'Minecraft Lighthouse', alt: 'Minecraft Lighthouse' };
        pack.cover = mixed.slug;
        pack.count++;
        manifest.motifs.unshift(mixed);
        await route.fulfill({ response, json: manifest });
      });
      const filter = id => page.locator('#tabs .tab').filter({ has: page.locator('.tab-n', { hasText: id }) });
      await page.goto(origin);
      await page.locator('#sheet .frame').first().waitFor();
      assert.equal(await page.locator('#sheet [data-slug="fixture-minecraft-lighthouse"]').count(), 1);
      const svg = filter('SVG Scenes'), all = filter(/^Alle$/);
      await svg.click();
      await all.click();
      await svg.click();
      await page.waitForFunction(() => document.querySelector('#hero.ready') && !document.querySelector('#deck [aria-label*="Minecraft"]'));
      assert.equal(await svg.getAttribute('aria-pressed'), 'true');
      assert.equal(await page.locator('#sheet .frame').filter({ hasText: /minecraft/i }).count(), 0);

      const first = page.locator('#sheet .frame').first();
      await first.click();
      await page.locator('#viewer[open]').waitFor();
      const original = await page.locator('#v-title').textContent();
      const canStep = await page.locator('#next').isVisible();
      if (canStep) {
        for (const key of ['ArrowRight', 'ArrowRight', 'ArrowLeft', 'ArrowRight', 'ArrowRight', 'ArrowLeft']) await page.keyboard.press(key);
        await page.waitForFunction(() => {
          const image = document.querySelector('#v-img');
          return image.complete && image.naturalWidth && image.alt === document.querySelector('#v-title').textContent;
        });
      }
      await page.keyboard.press('Escape');
      await page.locator('#viewer[open]').waitFor({ state: 'detached' });
      await page.waitForFunction(() => document.documentElement.style.overflow !== 'hidden' && !location.hash);
      assert.ok(original);
      assert.deepEqual(errors, []);
      await page.close();
      console.log(`Pass: ${width}px, motion=${reducedMotion}`);
    }
  } finally { await browser.close(); }
})().catch(err => { console.error(err); process.exitCode = 1; });
