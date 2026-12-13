import { THEMES, DEFAULT_THEME, DEFAULT_CUSTOM } from './palette.js';

// Shared by the site, the admin panel and the build (Node): settings schema,
// defaults, categories, file naming and change summaries. No DOM, no Node APIs.

export const REPO = { owner: 'labtoso', name: 'wallpaper', branch: 'main' };
export const ADMIN = { login: 'Labtoso', id: 235880825 };
export const CONTENT_FILE = 'content/site.json';
export const COMMITTER = { name: 'github-actions[bot]', email: '41898282+github-actions[bot]@users.noreply.github.com' };

// ---------------------------------------------------------------- names
const VARIANT_TAIL = /[\s._-]+(\d{3,5}\s?x\s?\d{3,5}|\d{1,2}x\d{1,2}|[248]k|uhd|qhd|wqhd|fhd|hd|full|mobile|desktop|phone|handy|tablet|portrait|landscape|hoch|quer|vertical|horizontal)$/i;
const NOISE = new Set(['wallpaper', 'wallpapers', 'wp', 'bg', 'background', 'img', 'image', 'bild']);
export const IMAGE = /\.(jpe?g|png|webp|avif|gif|tiff?)$/i;

const stem = file => String(file).split('/').pop().replace(/\.[^.]+$/, '');

export function baseName(file) {
  let name = stem(file);
  for (let guard = 0; guard < 6 && VARIANT_TAIL.test(name); guard++) name = name.replace(VARIANT_TAIL, '');
  return name || stem(file);
}

export function slugify(value) {
  return String(value)
    .toLowerCase()
    .replace(/ä/g, 'ae').replace(/ö/g, 'oe').replace(/ü/g, 'ue').replace(/ß/g, 'ss')
    .normalize('NFKD').replace(/[̀-ͯ]/g, '')
    .replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '') || 'x';
}

export function humanTitle(base, packName = '') {
  const packWords = new Set(packName.toLowerCase().split(/[^a-z0-9äöüß]+/i).filter(Boolean));
  const words = base.split(/[\s._-]+/).filter(Boolean);
  const kept = words.filter(w => !NOISE.has(w.toLowerCase()) && !packWords.has(w.toLowerCase()));
  const result = (kept.length ? kept : words)
    .map(w => (/^\d+$/.test(w) || /[A-Z].*[A-Z]/.test(w)) ? w : w[0].toUpperCase() + w.slice(1))
    .join(' ');
  return result || base;
}

// Folder and file names that are safe on Windows, Git and in URLs.
export function safeName(value) {
  return String(value).replace(/[<>:"/\\|?*\u0000-\u001f]/g, '').replace(/\s+/g, ' ').replace(/^[.\s]+|[.\s]+$/g, '').slice(0, 80);
}

// Naming schemes for uploads. Tokens: {pack} {nr} {name} {titel} {datum} {kategorie}
export const NAME_SCHEMES = [
  ['{name}', 'Originalname behalten'],
  ['{pack}-{nr}', 'Pack + Nummer'],
  ['{kategorie}-{pack}-{nr}', 'Kategorie + Pack + Nummer'],
  ['{ki}-{nr}', 'KI-Beschreibung + Nummer'],
  ['{titel}', 'Aus dem Titel'],
  ['{datum}-{nr}', 'Datum + Nummer'],
];
export function applyScheme(scheme, { pack = '', nr = 1, name = '', title = '', ai = '', date = '', category = '', digits = 2 }) {
  const map = {
    pack: slugify(pack), nr: String(nr).padStart(digits, '0'), name: safeName(name).replace(/\s+/g, '-'),
    titel: slugify(title || ai || name), ki: slugify(ai || name), datum: date, kategorie: slugify(category || 'ohne'),
  };
  const out = String(scheme || '{name}').replace(/\{(\w+)\}/g, (_, k) => map[k] ?? '');
  return safeName(out).replace(/\s+/g, '-') || map.nr;
}
export function applyTitle(scheme, ctx) {
  if (!scheme) return '';
  return String(scheme).replace(/\{(\w+)\}/g, (_, k) => ({
    pack: ctx.pack, nr: String(ctx.nr), name: humanTitle(ctx.name || '', ctx.pack), ki: ctx.ai || humanTitle(ctx.name || '', ctx.pack), kategorie: ctx.category || '',
  })[k] ?? '').trim();
}

// ---------------------------------------------------------------- settings
// Every entry becomes a field in the admin panel. `key` is a dotted path.
export const SCHEMA = [
  { group: 'Startseite', icon: '◐', items: [
    { key: 'intro.style', type: 'choice', label: 'Startanimation', default: 'wall', options: [
      ['wall', 'Raster-Wand', 'Spalten rücken im Takt weiter, Pack-Wechsel als Klapp-Welle'],
      ['ring', '3D-Karussell', 'Bilder drehen sich im Ring, werfen und aufklappen'],
      ['collage', 'Collage', 'Stapel wird zur schwebenden Collage ausgeteilt'],
      ['panorama', 'Panorama', 'Die Bilder gleiten in einer breiten Welle von links ins Bild'],
      ['filmreveal', 'Filmstaffel', 'Bilder entfalten sich aus der Mitte und federn weich ein'],
      ['marquee', 'Laufband', 'Bildreihen laufen endlos gegeneinander'],
      ['stage', 'Bühne', 'Ein Motiv groß mit Kamerafahrt, sanfte Überblendung'],
      ['flip', 'Kachel-Flip', 'Mosaik, dessen Kacheln nacheinander umklappen'],
      ['depth', 'Tiefenflug', 'Bilder schweben aus der Tiefe auf dich zu'],
      ['none', 'Ohne', 'Direkt zu Ordnern und Bildern'],
    ] },
    { key: 'intro.speed', type: 'range', label: 'Tempo der Startanimation', hint: 'Unter 1× läuft das Intro langsamer. Die Format-Filter bleiben direkt bedienbar.', default: 1, min: 0.5, max: 2, step: 0.1, unit: '×' },
    { key: 'intro.switchSpeed', type: 'range', label: 'Tempo beim Kategorienwechsel', hint: 'Regelt den Wechsel oben, etwa von Minecraft zu SVG Scenes.', default: 0.6, min: 0.4, max: 1.6, step: 0.1, unit: '×' },
    { key: 'intro.height', type: 'choice', label: 'Höhe des Startbereichs', default: 'full', options: [['full', 'Ganzer Bildschirm'], ['tall', 'Hoch (75 %)'], ['compact', 'Kompakt (55 %)']] },
    { key: 'home.tagline', type: 'text', label: 'Untertitel neben dem Logo', default: 'Wallpaper', max: 40 },
    { key: 'home.featured', type: 'pack', label: 'Hervorgehobenes Pack', default: '', hint: 'Erscheint als großes Banner über den Ordnern.' },
    { key: 'home.showFolders', type: 'toggle', label: 'Ordner auf der Startseite zeigen', default: true },
  ] },
  { group: 'Design', icon: '◆', items: [
    { key: 'design.palette', type: 'palette', label: 'Farben', default: DEFAULT_THEME, options: [...THEMES.map(t => [t[0], t[1], t[2]]), ['custom', 'Eigene Farbe', 'Aus einer Farbe deiner Wahl']] },
    { key: 'design.custom', type: 'color', label: 'Eigene Farbe', default: DEFAULT_CUSTOM, inline: true },
    { key: 'design.theme', type: 'choice', label: 'Standard-Darstellung', default: 'system', options: [['system', 'Wie System'], ['dark', 'Dunkel'], ['light', 'Hell']] },
    { key: 'design.themeToggle', type: 'toggle', label: 'Hell/Dunkel-Schalter zeigen', default: true },
    { key: 'design.font', type: 'choice', label: 'Schrift', default: 'hand', options: [['hand', 'Handschrift'], ['mono', 'Schreibmaschine'], ['system', 'Schlicht']] },
    { key: 'design.radius', type: 'choice', label: 'Ecken', default: 'soft', options: [['sharp', 'Eckig'], ['soft', 'Leicht rund'], ['round', 'Rund']] },
    { key: 'design.grain', type: 'toggle', label: 'Filmkorn über der Seite', default: false },
  ] },
  { group: 'Galerie', icon: '▦', items: [
    { key: 'gallery.motion', type: 'toggle', label: 'Animierte Galerie-Übergänge', default: true },
    { key: 'gallery.transition', type: 'choice', label: 'Stil der Galerie-Übergänge', default: 'wave', options: [
      ['classic', 'Klassisch', 'Die bisherigen gleitenden Kartenbewegungen'],
      ['wave', 'Welle', 'Karten gleiten gestaffelt ein, von links nach rechts'],
      ['cinema', 'Kino', 'Gestaffelter Tiefeneffekt mit sanfter Entfaltung'],
    ] },
    { key: 'gallery.layout', type: 'choice', label: 'Bilder anzeigen als', default: 'sheet', options: [
      ['sheet', 'Kontaktbogen', 'Echte Seitenverhältnisse in Reihen'],
      ['grid', 'Raster', 'Gleich große Kacheln'],
      ['masonry', 'Mauerwerk', 'Spalten mit voller Bildhöhe'],
      ['film', 'Filmstreifen', 'Große Bilder untereinander'],
    ] },
    { key: 'gallery.size', type: 'choice', label: 'Bildgröße', default: 'm', options: [['s', 'Klein'], ['m', 'Mittel'], ['l', 'Groß']] },
    { key: 'gallery.captions', type: 'choice', label: 'Bildtitel', default: 'always', options: [['always', 'Immer'], ['hover', 'Beim Darüberfahren'], ['never', 'Nie']] },
    { key: 'gallery.hover', type: 'choice', label: 'Effekt beim Darüberfahren', default: 'loupe', options: [['loupe', 'Lupe'], ['lift', 'Anheben'], ['none', 'Keiner']] },
    { key: 'gallery.sort', type: 'choice', label: 'Standard-Sortierung', default: 'pack', options: [['pack', 'Pack'], ['name', 'A–Z'], ['res', 'Pixel'], ['color', 'Farbe'], ['new', 'Neueste']] },
    { key: 'gallery.filters', type: 'toggle', label: 'Filterleiste zeigen', default: true },
  ] },
  { group: 'Ordner', icon: '▣', items: [
    { key: 'folders.style', type: 'choice', label: 'Ordner anzeigen als', default: 'stack', options: [
      ['stack', 'Bilderstapel', 'Drei Cover gefächert wie ein Stapel Fotos'],
      ['folder', 'Mappe', 'Ordner-Mappe mit Reiter und Vorschau'],
      ['tiles', 'Kacheln', 'Großes Cover mit Titel darüber'],
      ['list', 'Liste', 'Kompakte Zeilen mit Mini-Vorschau'],
    ] },
    { key: 'folders.counts', type: 'toggle', label: 'Anzahl Motive zeigen', default: true },
    { key: 'folders.packsOnHome', type: 'toggle', label: 'Packs ohne Ordner auf der Startseite', default: true },
  ] },
  { group: 'Pack-Seite', icon: '▤', items: [
    { key: 'packPage.header', type: 'choice', label: 'Kopfbereich', default: 'banner', options: [
      ['banner', 'Banner', 'Cover groß über die volle Breite'],
      ['split', 'Geteilt', 'Text links, Cover rechts'],
      ['mosaic', 'Mosaik', 'Mehrere Motive als Collage'],
      ['minimal', 'Minimal', 'Nur Titel und Angaben'],
    ] },
    { key: 'packPage.credits', type: 'toggle', label: 'Credits zeigen', default: true },
    { key: 'packPage.related', type: 'toggle', label: 'Weitere Packs darunter zeigen', default: true },
  ] },
  { group: 'Downloads', icon: '↓', items: [
    { key: 'downloads.zip', type: 'toggle', label: 'Ganze Packs als ZIP', default: true },
    { key: 'downloads.crop', type: 'toggle', label: 'Zuschneiden und Formate wählen', default: true },
  ] },
  { group: 'Hinweis & Badges', icon: '✦', items: [
    { key: 'banner.enabled', type: 'toggle', label: 'Hinweisleiste oben', default: false },
    { key: 'banner.text', type: 'text', label: 'Text der Hinweisleiste', default: '', max: 140 },
    { key: 'banner.link', type: 'url', label: 'Link der Hinweisleiste', default: '' },
    { key: 'badges.newDays', type: 'number', label: '„Neu“-Badge für Packs (Tage)', default: 14, min: 0, max: 365, hint: '0 schaltet das Badge aus.' },
  ] },
  { group: 'Suchmaschinen', icon: '⌕', items: [
    { key: 'seo.title', type: 'text', label: 'Seitentitel', default: 'Wallpaper · Labtoso', max: 70 },
    { key: 'seo.description', type: 'textarea', label: 'Beschreibung', default: 'Wallpaper für Desktop und Handy. In Originalauflösung oder passend zugeschnitten herunterladen.', max: 300 },
  ] },
];

const settingOptions = key => SCHEMA.flatMap(group => group.items).find(setting => setting.key === key).options;

export const PACK_FIELDS = {
  layout: [['', 'Wie Galerie-Einstellung'], ...settingOptions('gallery.layout').map(([v, l]) => [v, l])],
  header: [['', 'Wie Pack-Seite-Einstellung'], ...settingOptions('packPage.header').map(([v, l]) => [v, l])],
  captions: [['', 'Wie Galerie-Einstellung'], ['always', 'Immer'], ['hover', 'Beim Darüberfahren'], ['never', 'Nie']],
  roles: ['Künstler', 'Fotograf', 'Quelle', 'Idee', 'Bearbeitung', 'KI-Modell', 'Dank an'],
  licenses: ['', 'Eigene Werke', 'CC0', 'CC BY 4.0', 'CC BY-SA 4.0', 'CC BY-NC 4.0', 'Unsplash-Lizenz', 'Pexels-Lizenz', 'Fan-Art', 'Nur privat'],
};

export const getPath = (obj, key) => key.split('.').reduce((o, k) => (o == null ? undefined : o[k]), obj);
export function setPath(obj, key, value) {
  const parts = key.split('.');
  let o = obj;
  for (const k of parts.slice(0, -1)) o = (o[k] = o[k] && typeof o[k] === 'object' ? o[k] : {});
  o[parts.at(-1)] = value;
  return obj;
}

const FIELDS = SCHEMA.flatMap(g => g.items);
export const field = key => FIELDS.find(f => f.key === key);

// Returns a full, validated settings object; unknown keys are dropped.
export function resolveSettings(raw = {}) {
  const out = {};
  for (const f of FIELDS) setPath(out, f.key, clean(f, getPath(raw, f.key)));
  return out;
}
function clean(f, v) {
  if (v === undefined || v === null) return f.default;
  switch (f.type) {
    case 'choice': case 'palette': return f.options.some(o => o[0] === v) ? v : f.default;
    case 'toggle': return Boolean(v);
    case 'range': case 'number': {
      const n = Number(v);
      return Number.isFinite(n) ? Math.min(f.max, Math.max(f.min, n)) : f.default;
    }
    case 'color': return /^#[0-9a-f]{6}$/i.test(v) ? v.toLowerCase() : f.default;
    case 'url': return /^(https?:\/\/|\/)[^\s"<>]*$/i.test(v) ? v : '';
    default: return String(v).slice(0, f.max || 200);
  }
}

// ---------------------------------------------------------------- content
export function emptyContent() { return { version: 1, settings: {}, categories: [], packs: {} }; }

export function normalizeContent(raw) {
  const c = { ...emptyContent(), ...(raw || {}) };
  c.categories = Array.isArray(c.categories) ? c.categories.filter(x => x && x.id && x.name) : [];
  c.packs = c.packs && typeof c.packs === 'object' ? c.packs : {};
  c.settings = c.settings && typeof c.settings === 'object' ? c.settings : {};
  return c;
}

// Categories are a flat list with parent ids. Path = slugs from the root down.
export function categoryTree(categories) {
  const byId = new Map(categories.map(c => [c.id, { ...c, children: [] }]));
  const roots = [];
  const order = (a, b) => (a.order ?? 0) - (b.order ?? 0) || a.name.localeCompare(b.name, 'de');
  for (const c of byId.values()) {
    const parent = c.parent && c.parent !== c.id ? byId.get(c.parent) : null;
    (parent ? parent.children : roots).push(c);
  }
  const walk = (list, trail) => {
    list.sort(order);
    for (const c of list) {
      if (trail.some(t => t.id === c.id)) continue; // cycle guard
      c.trail = [...trail, { id: c.id, name: c.name, slug: c.slug || slugify(c.name) }];
      c.path = c.trail.map(t => t.slug).join('/');
      walk(c.children, c.trail);
    }
  };
  walk(roots, []);
  return { roots, byId };
}

// All category ids below (and including) one category.
export function subtree(tree, id) {
  const out = [];
  const go = c => { out.push(c.id); c.children.forEach(go); };
  const start = tree.byId.get(id);
  if (start) go(start);
  return out;
}

// A mixed pack keeps its original files; category views only show relevant motifs.
export function motifInCategory(motif, ids, tree) {
  const cat = tree.byId.get(motif.category);
  if (!cat || !ids.has(cat.id)) return false;
  return !cat.trail?.some(c => c.id === 'svg-scenes') ||
    ![motif.title, motif.alt, ...(motif.tags || [])].some(v => /\bminecraft\b/i.test(v || ''));
}

export function newId(name, taken) {
  const base = slugify(name).slice(0, 24);
  let id = base;
  for (let i = 2; taken.has(id); i++) id = `${base}-${i}`;
  return id;
}

// ---------------------------------------------------------------- commit messages
// Turns a list of changes into a short German commit message.
// change: { type, pack, count, category, keys, name, from, to }
export function summarize(changes) {
  if (!changes.length) return 'Inhalte aktualisiert';
  const parts = changes.map(c => {
    const n = c.count === 1 ? '1 Bild' : `${c.count} Bilder`;
    const where = c.category ? ` in ${c.category}` : '';
    switch (c.type) {
      case 'pack-add': return `Pack „${c.pack}“ mit ${n}${where} hinzugefügt`;
      case 'images-add': return `${n} zu „${c.pack}“ hinzugefügt`;
      case 'images-remove': return `${n} aus „${c.pack}“ entfernt`;
      case 'pack-remove': return `Pack „${c.pack}“ gelöscht`;
      case 'pack-hide': return `Pack „${c.pack}“ ausgeblendet`;
      case 'pack-show': return `Pack „${c.pack}“ wieder eingeblendet`;
      case 'images-hide': return `${n} in „${c.pack}“ ausgeblendet`;
      case 'images-show': return `${n} in „${c.pack}“ wieder eingeblendet`;
      case 'pack-rename': return `Pack „${c.from}“ in „${c.to}“ umbenannt`;
      case 'pack-edit': return `Pack „${c.pack}“ bearbeitet${c.keys?.length ? ` (${c.keys.join(', ')})` : ''}`;
      case 'category-add': return `Ordner „${c.name}“ angelegt`;
      case 'category-edit': return `Ordner „${c.name}“ geändert`;
      case 'category-remove': return `Ordner „${c.name}“ entfernt`;
      case 'settings': return `Einstellungen geändert: ${c.keys.join(', ')}`;
      default: return c.text || 'Inhalt geändert';
    }
  });
  const head = parts[0].length <= 72 && parts.length === 1 ? parts[0]
    : parts.length === 1 ? parts[0].slice(0, 69) + '…'
    : `${parts[0].replace(/\s*\(.*\)$/, '')} und ${parts.length - 1} weitere Änderung${parts.length > 2 ? 'en' : ''}`;
  return parts.length > 1 || head !== parts[0] ? `${head}\n\n${parts.map(p => `- ${p}`).join('\n')}` : head;
}

// Numbers duplicate titles with the number in front: an existing "Cherry Grove"
// becomes "01 Cherry Grove", the new one "02 Cherry Grove", later ones 03 …
// existing: titles already in the pack; incoming: titles of new images ('' = none).
// Returns the final incoming titles and renames as [index in existing, new title].
export function numberDuplicates(existing, incoming) {
  const esc = s => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const titles = [...incoming];
  const renames = [];
  const bases = [...new Set(incoming.filter(Boolean).map(t => t.toLowerCase()))];
  for (const key of bases) {
    const numbered = new RegExp(`^(\\d+) ${esc(key)}$`, 'i');
    const plain = existing.map((t, i) => [t, i]).filter(([t]) => String(t || '').toLowerCase() === key).map(([, i]) => i);
    const nums = existing.map(t => numbered.exec(String(t || ''))?.[1]).filter(Boolean).map(Number);
    const mine = titles.map((t, i) => [t, i]).filter(([t]) => t && t.toLowerCase() === key).map(([, i]) => i);
    if (plain.length + nums.length + mine.length < 2) continue;
    let n = Math.max(0, ...nums);
    const label = i => titles[i] || existing[i];
    for (const i of plain) renames.push([i, `${String(++n).padStart(2, '0')} ${existing[i]}`]);
    for (const i of mine) titles[i] = `${String(++n).padStart(2, '0')} ${label(i)}`;
  }
  return { titles, renames };
}
