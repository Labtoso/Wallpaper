// Scans assets/ and turns folders and files into packs and motifs.
// A motif groups the variants of one picture (e.g. 3840x2160 + 1140x2560).
import { readdir, readFile, stat } from 'node:fs/promises';
import path from 'node:path';

import { IMAGE, baseName, slugify, humanTitle } from '../src/shared.js';
export { IMAGE, baseName, slugify, humanTitle };
export const ROOT_PACK = 'Sammlung';

const collator = new Intl.Collator('de', { numeric: true, sensitivity: 'base' });
export const compare = (a, b) => collator.compare(a, b);

async function readJson(file) {
  try { return JSON.parse(await readFile(file, 'utf8')); }
  catch (error) {
    if (error.code === 'ENOENT') return null;
    throw new Error(`Ungültige JSON-Datei: ${file}: ${error.message}`);
  }
}

// Returns [{ pack, rel, abs, bytes }] for every image below assets/.
async function walk(assetsDir) {
  const files = [];
  const sources = new Map();
  async function visit(dir, rel) {
    let entries;
    try { entries = await readdir(dir, { withFileTypes: true }); }
    catch (error) { if (error.code === 'ENOENT') return; throw error; }
    entries.sort((a, b) => compare(a.name, b.name));
    for (const entry of entries) {
      if (entry.name.startsWith('.') || entry.isSymbolicLink()) continue;
      const abs = path.join(dir, entry.name);
      const r = rel ? `${rel}/${entry.name}` : entry.name;
      if (entry.isDirectory()) await visit(abs, r);
      else if (entry.isFile() && entry.name === 'sources.json') sources.set(rel, await readJson(abs) || {});
      else if (entry.isFile() && IMAGE.test(entry.name)) {
        const { size } = await stat(abs);
        files.push({ rel: r, abs, bytes: size, pack: r.includes('/') ? r.split('/')[0] : '' });
      }
    }
  }
  await visit(assetsDir, '');
  return { files, sources };
}

// Looks up optional metadata from sources.json in the file's folder or its pack.
function metaFor(file, sources) {
  const dir = path.posix.dirname(file.rel) === '.' ? '' : path.posix.dirname(file.rel);
  const own = sources.get(dir)?.[path.posix.basename(file.rel)];
  const fromPack = file.pack && dir !== file.pack ? sources.get(file.pack)?.[file.rel.slice(file.pack.length + 1)] : null;
  return { ...(fromPack || {}), ...(own || {}) };
}

export async function scan(assetsDir) {
  const { files, sources } = await walk(assetsDir);
  const paths = new Set(files.map(f => f.rel));
  // "name-thumb.jpg" next to "name-full.jpg" is only an old preview, never a motif.
  const originals = files.filter(f => !(/-thumb(?=\.[^.]+$)/i.test(f.rel) && paths.has(f.rel.replace(/-thumb(?=\.[^.]+$)/i, '-full'))));

  const groups = new Map();
  for (const file of originals) {
    const dir = path.posix.dirname(file.rel);
    const meta = metaFor(file, sources);
    const key = `${dir}/${meta.group || baseName(file.rel).toLowerCase()}`;
    if (!groups.has(key)) groups.set(key, { key, pack: file.pack, base: meta.group || baseName(file.rel), files: [], meta: {} });
    const group = groups.get(key);
    group.files.push(file);
    Object.assign(group.meta, meta);
  }

  const packNames = [...new Set(originals.map(f => f.pack))].sort((a, b) => (a === '') - (b === '') || compare(a, b));
  const packs = packNames.map(name => ({ id: name, name: name || ROOT_PACK }));
  const usedPackSlugs = new Set();
  for (const pack of packs) pack.slug = unique(slugify(pack.name), usedPackSlugs);

  const usedSlugs = new Set();
  const motifs = [...groups.values()]
    .sort((a, b) => packNames.indexOf(a.pack) - packNames.indexOf(b.pack) || compare(a.key, b.key))
    .map(group => {
      const pack = packs.find(p => p.id === group.pack);
      const title = group.meta.title || humanTitle(group.base, pack.name);
      return {
        slug: unique(`${pack.slug}-${slugify(title)}`, usedSlugs),
        pack: pack.slug,
        title,
        alt: group.meta.alt || title,
        author: group.meta.author || '',
        url: group.meta.url || '',
        license: group.meta.license || '',
        licenseUrl: group.meta.licenseUrl || '',
        tags: Array.isArray(group.meta.tags) ? group.meta.tags.map(String) : [],
        files: group.files,
      };
    });
  return { packs, motifs };
}

function unique(slug, used) {
  let candidate = slug;
  for (let i = 2; used.has(candidate); i++) candidate = `${slug}-${i}`;
  used.add(candidate);
  return candidate;
}
