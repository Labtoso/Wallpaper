// Builds the static site into dist/.
// Every image below assets/ is detected automatically: folders become packs,
// size variants of the same picture are grouped, previews and ZIPs are generated.
import { cp, mkdir, readFile, rm, writeFile, copyFile, access, rename } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import sharp from 'sharp';
import { scan } from './catalog.mjs';
import { writeZip } from './zip.mjs';
import { CONTENT_FILE, normalizeContent, resolveSettings, categoryTree, subtree, slugify, motifInCategory } from '../src/shared.js';
import { renderPages } from './pages.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const assetsDir = path.join(root, 'assets');
const cacheDir = path.join(root, '.cache', 'img');
const THUMB = 900;     // grid previews, fit inside THUMB x THUMB
const PREVIEW = 2560;  // viewer, fit inside PREVIEW x PREVIEW

sharp.concurrency(0);
sharp.cache(false);

const webUrl = u => (/^https?:\/\/[^\s"<>]+$/i.test(u || '') ? u : '');
const exists = file => access(file).then(() => true, () => false);
const encodePath = rel => rel.split('/').map(encodeURIComponent).join('/');

export function colorFamily([r, g, b]) {
  const max = Math.max(r, g, b) / 255, min = Math.min(r, g, b) / 255;
  const l = (max + min) / 2;
  const d = max - min;
  const s = d === 0 ? 0 : d / (1 - Math.abs(2 * l - 1));
  if (s < 0.16 || l < 0.08 || l > 0.94) return 'neutral';
  let h;
  if (max === r / 255) h = ((g - b) / 255 / d) % 6;
  else if (max === g / 255) h = (b - r) / 255 / d + 2;
  else h = (r - g) / 255 / d + 4;
  h = (h * 60 + 360) % 360;
  if (h < 15 || h >= 340) return 'rot';
  if (h < 42) return 'orange';
  if (h < 68) return 'gelb';
  if (h < 160) return 'gruen';
  if (h < 200) return 'tuerkis';
  if (h < 255) return 'blau';
  if (h < 295) return 'violett';
  return 'pink';
}

// Weighted histogram: saturated colours count more than grey, so a sunset
// wins over a large dark foreground. Returns the dominant and the mean colour.
export function palette(pixels) {
  const bins = new Map();
  const mean = [0, 0, 0];
  const count = pixels.length / 3;
  for (let i = 0; i < pixels.length; i += 3) {
    const r = pixels[i], g = pixels[i + 1], b = pixels[i + 2];
    mean[0] += r; mean[1] += g; mean[2] += b;
    const max = Math.max(r, g, b), min = Math.min(r, g, b);
    const weight = 0.25 + (max ? (max - min) / max : 0) * (max / 255);
    const key = (r >> 5) << 6 | (g >> 5) << 3 | (b >> 5);
    const bin = bins.get(key) || { w: 0, r: 0, g: 0, b: 0, n: 0 };
    bin.w += weight; bin.r += r; bin.g += g; bin.b += b; bin.n++;
    bins.set(key, bin);
  }
  let best = null;
  for (const bin of bins.values()) if (!best || bin.w > best.w) best = bin;
  return {
    dominant: best ? [best.r / best.n, best.g / best.n, best.b / best.n] : [0, 0, 0],
    mean: mean.map(v => v / Math.max(1, count)),
  };
}

const hex = rgb => '#' + rgb.map(v => Math.round(v).toString(16).padStart(2, '0')).join('');

// Creates (or reuses from cache) the previews and metadata for one original.
async function derive(file) {
  const data = await readFile(file.abs);
  const hash = createHash('sha1').update(data).digest('hex').slice(0, 16);
  const metaFile = path.join(cacheDir, `${hash}.json`);
  if (await exists(metaFile)) {
    const meta = JSON.parse(await readFile(metaFile, 'utf8'));
    if (meta.v === 3) return meta;
  }
  await mkdir(cacheDir, { recursive: true });
  const image = sharp(data, { failOn: 'none', limitInputPixels: false, animated: false }).rotate();
  const info = await image.metadata();
  const swap = (info.orientation || 1) >= 5;
  const width = swap ? info.height : info.width;
  const height = swap ? info.width : info.height;
  await image.clone().resize(THUMB, THUMB, { fit: 'inside', withoutEnlargement: true }).webp({ quality: 74, effort: 5 })
    .toFile(path.join(cacheDir, `${hash}-t.webp`));
  await image.clone().resize(PREVIEW, PREVIEW, { fit: 'inside', withoutEnlargement: true }).webp({ quality: 84, effort: 5 })
    .toFile(path.join(cacheDir, `${hash}-p.webp`));
  const small = await image.clone().resize(64, 64, { fit: 'inside' }).removeAlpha().raw().toBuffer({ resolveWithObject: true });
  const { dominant, mean } = palette(small.data);
  const luminance = (0.2126 * mean[0] + 0.7152 * mean[1] + 0.0722 * mean[2]) / 255;
  const meta = {
    v: 3, hash, width, height,
    format: (info.format === 'jpeg' ? 'jpg' : info.format) || path.extname(file.rel).slice(1).toLowerCase(),
    color: hex(dominant), average: hex(mean), family: colorFamily(dominant), light: luminance > 0.55,
  };
  await writeFile(metaFile, JSON.stringify(meta));
  return meta;
}

async function mapLimit(items, limit, fn) {
  const results = new Array(items.length);
  let next = 0;
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (next < items.length) { const i = next++; results[i] = await fn(items[i], i); }
  }));
  return results;
}

export async function build({ out = path.join(root, 'dist'), log = console.log, packZips = true } = {}) {
  const started = Date.now();
  const scanned = await scan(assetsDir);
  const content = normalizeContent(await readFile(path.join(root, CONTENT_FILE), 'utf8').then(JSON.parse, () => null));
  const settings = resolveSettings(content.settings);
  // Hidden in the admin panel: whole packs, or single files of a pack. They stay
  // in the repository but are left out of the site, its pages, counts and ZIPs.
  const shownFile = f => {
    const meta = content.packs[f.pack] || {};
    if (meta.hidden) return false;
    const inPack = f.pack ? f.rel.slice(f.pack.length + 1) : f.rel;
    return !(Array.isArray(meta.hiddenFiles) && meta.hiddenFiles.includes(inPack));
  };
  const motifs = scanned.motifs.map(m => ({ ...m, files: m.files.filter(shownFile) })).filter(m => m.files.length);
  const packs = scanned.packs.filter(p => motifs.some(m => m.pack === p.slug));
  const files = motifs.flatMap(m => m.files);
  const derived = await mapLimit(files, 3, derive);
  const metaOf = new Map(files.map((f, i) => [f, derived[i]]));

  const staging = `${out}.tmp-${process.pid}`;
  await rm(staging, { recursive: true, force: true });
  await mkdir(path.join(staging, 'img'), { recursive: true });

  // Site shell
  for (const file of ['favicon.svg', 'favicon.ico', 'apple-touch-icon.png', 'site.webmanifest']) await copyFile(path.join(root, file), path.join(staging, file));
  await cp(path.join(root, 'icons'), path.join(staging, 'icons'), { recursive: true });
  await cp(path.join(root, 'src'), path.join(staging, 'src'), { recursive: true });
  await mkdir(path.join(staging, 'vendor'), { recursive: true });
  for (const file of ['gsap', 'Flip', 'SplitText', 'Draggable', 'InertiaPlugin', 'ScrollTrigger']) {
    await copyFile(path.join(root, 'node_modules', 'gsap', 'dist', `${file}.min.js`), path.join(staging, 'vendor', `${file}.min.js`));
  }

  // Originals and previews
  for (const file of files) {
    const meta = metaOf.get(file);
    await mkdir(path.dirname(path.join(staging, 'assets', file.rel)), { recursive: true });
    await copyFile(file.abs, path.join(staging, 'assets', file.rel));
    for (const kind of ['t', 'p']) await copyFile(path.join(cacheDir, `${meta.hash}-${kind}.webp`), path.join(staging, 'img', `${meta.hash}-${kind}.webp`));
  }

  // On Pages, do not ship a second copy of the originals as prebuilt ZIPs.
  const tree = categoryTree(content.categories);
  const packOut = [];
  for (const pack of packs) {
    const own = motifs.filter(m => m.pack === pack.slug);
    const entries = own.flatMap(m => m.files).map(f => ({
      file: f.abs, name: pack.id ? f.rel.slice(pack.id.length + 1) : f.rel, bytes: f.bytes,
    }));
    const zip = packZips ? `packs/${pack.slug}.zip` : null;
    // Format is ZIP 'stored': 30-byte local header, 46-byte central header, and
    // both copies of the UTF-8 name; the archive has a single 22-byte footer.
    const zipBytes = zip
      ? await writeZip(path.join(staging, zip), entries)
      : entries.reduce((sum, entry) => sum + entry.bytes + 76 + 2 * Buffer.byteLength(entry.name), 22);
    const meta = content.packs[pack.id || ''] || {};
    const cover = (meta.cover && own.find(m => m.files.some(f => f.rel.endsWith('/' + meta.cover) || f.rel === meta.cover))) || own.find(m => m.files.some(f => { const d = metaOf.get(f); return d.width >= d.height; })) || own[0];
    packOut.push({
      slug: pack.slug, folder: pack.id, name: meta.title || pack.name, count: own.length, files: entries.length, zip, zipBytes,
      cover: cover?.slug || '', category: tree.byId.has(meta.category) ? meta.category : '',
      description: String(meta.description || ''), credits: Array.isArray(meta.credits) ? meta.credits.filter(c => c && c.name).map(c => ({ name: String(c.name), role: String(c.role || ''), url: webUrl(c.url), note: String(c.note || '') })) : [],
      license: meta.license || '', licenseUrl: webUrl(meta.licenseUrl), source: meta.source || '',
      layout: meta.layout || '', header: meta.header || '', captions: meta.captions || '', accent: /^#[0-9a-f]{6}$/i.test(meta.accent || '') ? meta.accent : '',
      hidden: Boolean(meta.unlisted), added: meta.added || '', order: Number(meta.order) || 0, tags: Array.isArray(meta.tags) ? meta.tags : [],
    });
  }
  packOut.sort((a, b) => a.order - b.order);
  const packCategory = new Map(packOut.map(p => [p.slug, p.category]));
  for (const m of motifs) m.category = packCategory.get(m.pack) || '';
  const categories = [...tree.byId.values()].filter(c => c.path).map(c => {
    const ids = new Set(subtree(tree, c.id));
    const listed = new Set(packOut.filter(p => !p.hidden).map(p => p.slug));
    const matches = motifs.filter(m => listed.has(m.pack) && motifInCategory(m, ids, tree));
    const matchingSlugs = new Set(matches.map(m => m.slug));
    const inside = new Set(matches.map(m => m.pack));
    return {
      id: c.id, name: c.name, slug: c.slug || slugify(c.name), parent: tree.byId.has(c.parent) ? c.parent : '', path: c.path,
      trail: c.trail, description: c.description || '', order: c.order ?? 0, accent: c.accent || '',
      count: matches.length, packs: inside.size,
      covers: [...new Set([...packOut.map(p => p.cover).filter(slug => matchingSlugs.has(slug)), ...matchingSlugs])].slice(0, 4),
    };
  });

  const manifest = {
    generated: new Date().toISOString(),
    revision: /^[0-9a-f]{40}$/i.test(process.env.GITHUB_SHA || '') ? process.env.GITHUB_SHA : null,
    settings,
    categories,
    packs: packOut,
    motifs: motifs.map(m => {
      const variants = m.files.map(f => {
        const meta = metaOf.get(f);
        return {
          src: `assets/${encodePath(f.rel)}`, name: path.posix.basename(f.rel), bytes: f.bytes,
          packPath: f.pack ? f.rel.slice(f.pack.length + 1) : f.rel,
          width: meta.width, height: meta.height, format: meta.format,
          thumb: `img/${meta.hash}-t.webp`, preview: `img/${meta.hash}-p.webp`,
          color: meta.color, average: meta.average, family: meta.family, light: meta.light,
        };
      }).sort((a, b) => b.width * b.height - a.width * a.height);
      const { files: _, ...rest } = m;
      return { ...rest, variants };
    }),
  };
  await writeFile(path.join(staging, 'manifest.json'), JSON.stringify(manifest));
  await renderPages({ root, out: staging, manifest });

  await rm(out, { recursive: true, force: true });
  await rename(staging, out);
  log(`${manifest.motifs.length} Motive, ${files.length} Dateien, ${packOut.length} Packs → ${path.relative(root, out) || out} (${((Date.now() - started) / 1000).toFixed(1)} s)`);
  return manifest;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  build({ packZips: !process.argv.includes('--no-pack-zip') }).catch(error => { console.error(error.message || error); process.exit(1); });
}
