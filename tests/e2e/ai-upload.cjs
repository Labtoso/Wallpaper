// Browser check for the free image description in /admin (runs in CI, where
// dist/ai/ has the real model). GitHub is mocked; nothing is committed.
// Usage: node tests/e2e/ai-upload.cjs   (after npm run build + node scripts/ai-prepare.mjs)
const { chromium } = require('playwright');
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');

const dist = path.resolve(__dirname, '../../dist');
const assets = path.resolve(__dirname, '../../assets');
const types = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.wasm': 'application/wasm', '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.webp': 'image/webp', '.onnx': 'application/octet-stream' };
const server = http.createServer((req, res) => {
  let p = decodeURIComponent(new URL(req.url, 'http://x').pathname);
  let f = path.join(dist, p);
  if (fs.existsSync(f) && fs.statSync(f).isDirectory()) f = path.join(f, 'index.html');
  if (!f.startsWith(dist) || !fs.existsSync(f)) { res.writeHead(404); return res.end(); }
  res.writeHead(200, { 'content-type': types[path.extname(f)] || 'application/octet-stream' });
  fs.createReadStream(f).pipe(res);
});

function sampleImages() {
  const out = [];
  for (const d of [assets, ...fs.readdirSync(assets, { withFileTypes: true }).filter(e => e.isDirectory()).map(e => path.join(assets, e.name))]) {
    const f = fs.readdirSync(d).filter(n => /\.(jpe?g|png|webp)$/i.test(n)).slice(0, 2);
    out.push(...f.map(n => path.join(d, n)));
  }
  return out.slice(0, 4);
}

(async () => {
  await new Promise(r => server.listen(4180, '127.0.0.1', r));
  const browser = await chromium.launch();
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 } });
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
  const site = fs.readFileSync(path.resolve(__dirname, '../../content/site.json'), 'utf8');
  await ctx.route('https://api.github.com/**', route => {
    const req = route.request(); const p = new URL(req.url()).pathname;
    const json = b => route.fulfill({ status: 200, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: JSON.stringify(b) });
    if (req.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' } });
    if (p === '/user') return json({ id: 235880825, login: 'Labtoso', name: 'Test', avatar_url: '/favicon.svg?v=1' });
    if (p.endsWith('/wallpaper') || p.endsWith('/Wallpaper')) return json({ permissions: { push: true } });
    if (p.endsWith('/git/ref/heads/main')) return json({ object: { sha: 'c0' } });
    if (p.endsWith('/git/commits/c0')) return json({ tree: { sha: 't0' } });
    if (p.includes('/git/trees/')) return json({ tree: [] });
    if (p.endsWith('/contents/content/site.json')) return route.fulfill({ status: 200, headers: { 'access-control-allow-origin': '*' }, body: site });
    if (p.endsWith('/commits')) return json([]);
    if (p.endsWith('/actions/workflows/static.yml/runs')) return json({ workflow_runs: [] });
    return json({});
  });
  await page.goto('http://127.0.0.1:4180/admin/');
  await page.fill('input[placeholder^="github_pat"]', 'github_pat_' + 'A'.repeat(40));
  await page.click('text=Anmelden');
  await page.waitForSelector('.adm-nav');
  await page.click('.nav-b:has-text("Inhalte")');
  await page.locator('select').filter({ has: page.locator('option[value=ai]') }).selectOption('ai');
  const files = sampleImages();
  await page.setInputFiles('.drop input', files);
  const t0 = Date.now();
  await page.waitForFunction(() => /beschrieben|nicht verfügbar/.test(document.querySelector('#ai-status')?.textContent || ''), null, { timeout: 240000 });
  const status = await page.textContent('#ai-status');
  const rows = await page.$$eval('#names tbody tr', trs => trs.map(tr => [...tr.children].map(td => td.textContent).join(' → ')));
  const disabled = await page.$$eval('#up-actions button', bs => bs.map(b => b.disabled));
  console.log(`::notice::KI im Browser (${((Date.now() - t0) / 1000).toFixed(1)} s): ${status} || ${rows.join(' | ')} || Knöpfe gesperrt: ${disabled}`);
  if (errors.length) console.log(`::warning::Browser-Fehler: ${errors.slice(0, 5).join(' | ')}`);
  await browser.close(); server.close();
  if (!/beschrieben/.test(status)) process.exit(1);
})().catch(e => { console.log(`::error::${e.message}`); process.exit(1); });
