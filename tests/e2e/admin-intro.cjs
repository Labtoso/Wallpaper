// Run against a built site: GALLERY_URL=http://127.0.0.1:8137 node tests/e2e/admin-intro.cjs
// Test-only GitHub routes: no real token, commit or publication.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright-core');

(async () => {
  const browser = await chromium.launch({ executablePath: process.env.CHROMIUM || '/usr/bin/chromium' });
  try {
    const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
    const origin = process.env.GALLERY_URL || 'http://127.0.0.1:8137';
    const raw = JSON.parse(fs.readFileSync(require.resolve('../../content/site.json')));
    raw.settings.intro = { ...raw.settings.intro, style: 'collage', speed: 1 };
    const errors = [];
    let saved, published = false;
    page.on('pageerror', e => errors.push(e.message));
    await page.route('https://api.github.com/**', route => {
      const req = route.request(), action = req.method(), path = new URL(req.url()).pathname;
      const headers = { 'access-control-allow-origin': '*', 'access-control-allow-methods': 'GET, POST, PATCH, OPTIONS', 'access-control-allow-headers': '*' };
      const json = body => route.fulfill({ json: body, headers });
      if (action === 'OPTIONS') return route.fulfill({ status: 204, headers });
      if (path === '/user') return json({ id: 235880825, login: 'Labtoso', name: 'Test' });
      if (/\/wallpaper$/i.test(path)) return json({ permissions: { push: true } });
      if (path.endsWith('/git/ref/heads/main')) return json({ object: { sha: published ? 'commit1' : 'commit0' } });
      if (path.includes('/git/commits/') && action === 'GET') return json({ tree: { sha: 'tree0' } });
      if (path.includes('/git/trees/') && action === 'GET') return json({ tree: [] });
      if (path.endsWith('/contents/content/site.json')) return json(published ? saved : raw);
      if (path.endsWith('/git/trees') && action === 'POST') {
        saved = JSON.parse(req.postDataJSON().tree.find(entry => entry.path === 'content/site.json').content);
        return json({ sha: 'tree1' });
      }
      if (path.endsWith('/git/commits') && action === 'POST') return json({ sha: 'commit1', html_url: 'https://github.com/Labtoso/Wallpaper' });
      if (path.endsWith('/git/refs/heads/main') && action === 'PATCH') { published = true; return json({}); }
      return json([]);
    });
    await page.addInitScript(() => {
      let started = 0;
      const observer = new MutationObserver(() => {
        if (!started && document.querySelector('#deck .card')) started = performance.now();
        if (started && document.querySelector('#hero.ready')) {
          window.measuredIntro = performance.now() - started;
          observer.disconnect();
        }
      });
      observer.observe(document, { subtree: true, childList: true, attributes: true });
    });
    await page.goto(origin + '/admin/');
    await page.locator('input[placeholder^="github_pat"]').fill('github_pat_' + 'A'.repeat(40));
    await page.getByRole('button', { name: 'Anmelden', exact: true }).click();
    await page.locator('.nav-b').filter({ hasText: 'Design & Seite' }).click();
    const iframe = page.locator('iframe[title="Vorschau"]');
    await iframe.scrollIntoViewIfNeeded();
    const frame = page.frameLocator('iframe[title="Vorschau"]');
    await frame.locator('#hero.ready').waitFor();
    const first = await frame.locator('body').evaluate(() => window.measuredIntro);
    assert.ok(first > 1450, `the default intro is too quick: ${first}ms`);
    const speed = page.locator('label.f').filter({ has: page.getByText('Tempo der Startanimation', { exact: true }) });
    const old = await iframe.getAttribute('src');
    for (let i = 0; i < 5; i++) await speed.getByRole('button', { name: 'weniger' }).click();
    await page.waitForFunction(src => document.querySelector('iframe[title="Vorschau"]').getAttribute('src') !== src, old);
    await frame.locator('#hero.ready').waitFor();
    const slow = await frame.locator('body').evaluate(() => window.measuredIntro);
    assert.ok(slow > first + 700, `preview ignored the tempo control: ${Math.round(first)}ms vs ${Math.round(slow)}ms`);
    for (const [label, expected] of [['Panorama', 'panorama'], ['Filmstaffel', 'filmreveal']]) {
      await page.getByRole('radio', { name: new RegExp('^' + label) }).click();
      await frame.locator(`[data-intro="${expected}"] #hero.ready`).waitFor();
      assert.ok(await frame.locator('#deck .card').count(), label + ' has no cards');
    }
    assert.ok(await page.getByRole('radio', { name: /^Collage/ }).isVisible(), 'old intro is missing');
    const categorySpeed = page.locator('label.f').filter({ has: page.getByText('Tempo beim Kategorienwechsel', { exact: true }) });
    await categorySpeed.getByRole('button', { name: 'weniger' }).click();
    await page.getByRole('radio', { name: /^Kino/ }).click();
    await frame.locator('html[data-gallery-transition="cinema"]').waitFor({ state: 'attached' });
    await frame.locator('#f-format button[data-v="desktop"]').click();
    assert.equal(await frame.locator('#f-format button[data-v="desktop"]').getAttribute('aria-pressed'), 'true');
    const motion = page.getByRole('checkbox', { name: 'Animierte Galerie-Übergänge' });
    assert.ok(await motion.isChecked());
    await page.getByText('Animierte Galerie-Übergänge', { exact: true }).click();
    assert.ok(!(await motion.isChecked()));
    await frame.locator('html[data-gallery-motion="false"]').waitFor({ state: 'attached' });
    await frame.locator('#f-format button[data-v="mobile"]').click();
    assert.equal(await frame.locator('.gallery-leaving').count(), 0);
    assert.equal(await frame.locator('#f-format button[data-v="mobile"]').getAttribute('aria-pressed'), 'true');
    await page.getByRole('button', { name: 'Veröffentlichen', exact: true }).click();
    await page.getByRole('link', { name: 'Auf GitHub ansehen' }).waitFor();
    assert.ok(published);
    assert.equal(saved.settings.intro.speed, 0.5);
    assert.equal(saved.settings.gallery.motion, false);
    assert.equal(saved.settings.gallery.transition, 'cinema');
    assert.equal(saved.settings.intro.style, 'filmreveal');
    assert.equal(saved.settings.intro.switchSpeed, 0.5);
    assert.deepEqual(errors, []);
    console.log(`Pass: start animation ${Math.round(first)}ms @ 1×, ${Math.round(slow)}ms @ 0.5×; mock publish saved 0.5×.`);
  } finally { await browser.close(); }
})().catch(err => { console.error(err); process.exitCode = 1; });
