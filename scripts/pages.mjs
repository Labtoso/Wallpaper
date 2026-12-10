// Writes one HTML file per route so /pack/<name> and /kategorie/<pfad> work on
// GitHub Pages with their own title and preview image, plus 404, robots and sitemap.
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { palette, paletteCss } from '../src/palette.js';

export const ORIGIN = 'https://wallpaper.labtoso.de';

const esc = s => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

export function pageHtml(template, { settings, title, description, image, url, noindex = false }) {
  const s = settings;
  const head = [
    '<base href="/">',
    `<meta property="og:type" content="website">`,
    `<meta property="og:title" content="${esc(title)}">`,
    `<meta property="og:description" content="${esc(description)}">`,
    url ? `<link rel="canonical" href="${esc(ORIGIN + url)}">` : '',
    url ? `<meta property="og:url" content="${esc(ORIGIN + url)}">` : '',
    image ? `<meta property="og:image" content="${esc(ORIGIN + '/' + image)}">` : '',
    `<meta name="twitter:card" content="summary_large_image">`,
    noindex ? '<meta name="robots" content="noindex">' : '',
    `<style id="palette">${paletteCss(s.design)}</style>`,
  ].filter(Boolean).join('\n  ');
  return template
    .replace(/<meta name="theme-color" content="[^"]*">/, `<meta name="theme-color" content="${palette(s.design).dark.bg}">`)
    .replace(/<html lang="de"[^>]*>/, `<html lang="de" data-theme="dark" data-default-theme="${s.design.theme}" data-font="${s.design.font}" data-radius="${s.design.radius}" data-intro="${s.intro.style}" data-height="${s.intro.height}">`)
    .replace(/<title>[^<]*<\/title>/, `<title>${esc(title)}</title>`)
    .replace(/<meta name="description" content="[^"]*">/, `<meta name="description" content="${esc(description)}">`)
    .replace('<meta charset="utf-8">', `<meta charset="utf-8">\n  ${head}`);
}

async function put(file, text) {
  await mkdir(path.dirname(file), { recursive: true });
  await writeFile(file, text);
}

export async function renderPages({ root, out, manifest }) {
  const template = await readFile(path.join(root, 'index.html'), 'utf8');
  const { settings } = manifest;
  const site = settings.seo.title;
  const thumbOf = slug => manifest.motifs.find(m => m.slug === slug)?.variants[0]?.preview || '';
  const urls = ['/'];

  await put(path.join(out, 'index.html'), pageHtml(template, { settings, title: site, description: settings.seo.description, image: manifest.motifs[0]?.variants[0]?.preview, url: '/' }));
  await put(path.join(out, '404.html'), pageHtml(template, { settings, title: site, description: settings.seo.description, noindex: true }));

  for (const p of manifest.packs) {
    const url = `/pack/${p.slug}/`;
    const description = p.description || `${p.name}: ${p.count} Wallpaper für Desktop und Handy.`;
    await put(path.join(out, 'pack', p.slug, 'index.html'), pageHtml(template, { settings, title: `${p.name} · ${site}`, description, image: thumbOf(p.cover), url, noindex: p.hidden }));
    if (!p.hidden) urls.push(url);
  }
  for (const c of manifest.categories) {
    const url = `/kategorie/${c.path}/`;
    const description = c.description || `${c.name}: ${c.packs} Packs, ${c.count} Wallpaper.`;
    await put(path.join(out, 'kategorie', ...c.path.split('/'), 'index.html'), pageHtml(template, { settings, title: `${c.name} · ${site}`, description, image: thumbOf(c.covers[0]), url }));
    if (c.count) urls.push(url);
  }

  // Admin: not linked, not in the sitemap, noindex. Robots.txt deliberately does
  // not name it, because robots.txt is public and would advertise the path.
  const admin = await readFile(path.join(root, 'admin', 'index.html'), 'utf8');
  await put(path.join(out, 'admin', 'index.html'), admin);

  await put(path.join(out, 'robots.txt'), `User-agent: *\nAllow: /\n\nSitemap: ${ORIGIN}/sitemap.xml\n`);
  await put(path.join(out, 'sitemap.xml'), `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls.map(u => `  <url><loc>${ORIGIN}${encodeURI(u)}</loc></url>`).join('\n')}\n</urlset>\n`);
}
