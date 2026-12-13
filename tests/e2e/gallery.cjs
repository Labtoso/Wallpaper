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
        const dual = { ...motif, slug: 'fixture-dual-format', title: 'Format test', alt: 'Format test',
          variants: [motif.variants[0], { ...motif.variants[0], width: 900, height: 1600,
            thumb: motif.variants[0].thumb + '?fixture=portrait' }] };
        manifest.motifs.unshift(dual);
        const mixed = { ...motif, slug: 'fixture-minecraft-lighthouse', title: 'Minecraft Lighthouse', alt: 'Minecraft Lighthouse' };
        pack.cover = mixed.slug;
        pack.count++;
        manifest.motifs.unshift(mixed);
        await route.fulfill({ response, json: manifest });
      });
      let releasePortrait;
      const portraitAllowed = new Promise(resolve => { releasePortrait = resolve; });
      await page.route(/fixture=portrait/, async route => { await portraitAllowed; await route.continue().catch(() => {}); });
      const filter = id => page.locator('#tabs .tab').filter({ has: page.locator('.tab-n', { hasText: id }) });
      await page.goto(origin);
      await page.locator('#sheet .frame').first().waitFor();
      assert.equal(await page.locator('#sheet [data-slug="fixture-minecraft-lighthouse"]').count(), 1);
      const svg = filter('SVG Scenes'), all = filter(/^Alle$/), minecraft = filter(/^Minecraft$/);
      await page.locator('#hero.ready').waitFor();
      const minecraftCount = await minecraft.locator('sup').textContent();
      await minecraft.click();
      await page.waitForFunction(count => document.querySelector('#hero.ready') && document.querySelector('#hero-count').textContent.startsWith(count + ' '), minecraftCount);
      const switchStart = Date.now();
      await svg.click();
      await page.waitForFunction(() => document.querySelector('#hero.ready') && !document.querySelector('#deck [aria-label*="Minecraft"]'));
      if (reducedMotion !== 'reduce') assert.ok(Date.now() - switchStart > 850, 'category switch is too abrupt');
      await all.click();
      await svg.click();
      await page.waitForFunction(() => document.querySelector('#hero.ready') && !document.querySelector('#deck [aria-label*="Minecraft"]'));
      assert.equal(await svg.getAttribute('aria-pressed'), 'true');
      assert.equal(await page.locator('#sheet .frame').filter({ hasText: /minecraft/i }).count(), 0);

      const format = key => page.locator(`#f-format button[data-v="${key}"]`);
      const dual = page.locator('[data-slug="fixture-dual-format"]');
      await format('desktop').scrollIntoViewIfNeeded();
      await format('desktop').click();
      const start = await page.evaluate(() => scrollY);
      await format('mobile').click();
      assert.equal(await format('mobile').getAttribute('aria-pressed'), 'true');
      assert.equal(await page.locator('#sheet .frame:not(.tall)').count(), 0);
      assert.equal(await page.locator('#sheet .frame[style*="position: absolute"]').count(), 0);
      // The browser must visibly animate entering/leaving cards, except when
      // the OS is configured for reduced motion.
      if (reducedMotion === 'reduce') assert.equal(await page.locator('.gallery-leaving').count(), 0);
      else assert.ok(await page.evaluate(() => !!document.querySelector('.gallery-leaving') ||
        [...document.querySelectorAll('#sheet .frame')].some(card => card.style.transform)),
      'format filter changed without a visible card transition');
      assert.equal(await dual.locator('.cap-r').textContent(), '900×1600');
      assert.ok(await dual.locator('img').evaluate(img =>
        img.hasAttribute('data-variant-pending') || (img.complete && !!img.naturalWidth && img.currentSrc.includes('portrait'))
      ), 'previous landscape image must never be shown in the portrait frame');
      assert.ok(Math.abs(await page.evaluate(() => scrollY) - start) < 3, 'format switch moved the page');
      await format('all').click();
      await format('mobile').click();
      await format('desktop').click();
      releasePortrait();
      await page.waitForFunction(() => {
        const a = document.querySelector('[data-slug="fixture-dual-format"]');
        const image = a.querySelector('img');
        return image.complete && image.naturalWidth && !image.currentSrc.includes('portrait') &&
          !image.hasAttribute('data-variant-pending') && a.style.position !== 'absolute';
      });
      assert.equal(await page.locator('#sheet .frame.tall').count(), 0);
      assert.equal(new URL(page.url()).searchParams.get('format'), 'desktop');
      await page.locator('.gallery-leaving').waitFor({ state: 'detached' });
      await format('mobile').click();
      await page.waitForFunction(() => {
        const a = document.querySelector('[data-slug="fixture-dual-format"]');
        const image = a.querySelector('img');
        return image.naturalWidth && image.currentSrc.includes('portrait') && !image.hasAttribute('data-variant-pending');
      });
      await format('all').click();
      // Sort and search use the same motion path as the format selector.
      if (mobile) await page.locator('#f-sort-m').selectOption('name');
      else await page.locator('#f-sort button[data-v="name"]').click();
      assert.equal(new URL(page.url()).searchParams.get('sort'), 'name');
      await page.locator('#q').fill('Mountain');
      await page.waitForFunction(() => new URL(location.href).searchParams.get('q') === 'Mountain');
      assert.ok(await page.locator('#sheet .frame').count());
      await page.locator('#q').fill('');
      await page.waitForFunction(() => !new URL(location.href).searchParams.has('q'));
      const colorToggle = page.locator('#color-toggle');
      await colorToggle.click();
      const swatch = page.locator('#f-color button:not(.swatch-all)').first();
      const color = await swatch.getAttribute('data-v');
      await swatch.click();
      assert.equal(new URL(page.url()).searchParams.get('farbe'), color);
      await page.waitForFunction(() => document.querySelector('#color-toggle').getAttribute('aria-expanded') === 'false');
      await colorToggle.click();
      await page.locator('#f-color .swatch-all').click();
      assert.equal(new URL(page.url()).searchParams.get('farbe'), null);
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
