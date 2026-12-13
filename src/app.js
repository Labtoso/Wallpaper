import { resolveSettings, categoryTree, subtree, motifInCategory } from './shared.js';
import { palette, paletteCss } from './palette.js';
import { ASPECTS, FORMATS, targetSize, bestVariant, layout, outputFormat, isPassthrough, render, save, saveUrl, zip, originalPackZip } from './export.js';

const $ = (sel, root = document) => root.querySelector(sel);
const h = (tag, attrs = {}, ...children) => {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (v == null || v === false) continue;
    if (k === 'class') el.className = v;
    else if (k === 'style') Object.assign(el.style, v);
    else if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else if (k.startsWith('--')) el.style.setProperty(k, v);
    else el.setAttribute(k, v === true ? '' : v);
  }
  el.append(...children.flat(Infinity).filter(c => c != null && c !== false));
  return el;
};

const FAMILIES = {
  rot: { label: 'Rot', c: '#c8392b' },
  orange: { label: 'Orange', c: '#dc7a2a' },
  gelb: { label: 'Gelb', c: '#d9b52e' },
  gruen: { label: 'Grün', c: '#4f8a3c' },
  tuerkis: { label: 'Türkis', c: '#2a9a92' },
  blau: { label: 'Blau', c: '#2f62b8' },
  violett: { label: 'Violett', c: '#6d4bb3' },
  pink: { label: 'Pink', c: '#c84f8f' },
  neutral: { label: 'Neutral', c: '#8a877f' },
};

const reduced = matchMedia('(prefers-reduced-motion: reduce)');
const { gsap, SplitText, Draggable, InertiaPlugin, ScrollTrigger } = window;
gsap.registerPlugin(SplitText, Draggable, InertiaPlugin, ScrollTrigger);
gsap.defaults({ ease: 'expo.out', duration: 0.8 });
const syncMotion = () => gsap.globalTimeline.timeScale(reduced.matches ? 30 : 1);
syncMotion();
reduced.addEventListener('change', syncMotion);
// background of each look, from the chosen colour theme (set in applySettings)
let THEME_BG = (p => ({ dark: p.dark.bg, light: p.light.bg }))(palette({}));
const themeBg = () => THEME_BG[document.documentElement.dataset.theme] || THEME_BG.dark;
const transparent = hex => hex + '00';
const norm = s => String(s).toLowerCase().replace(/ä/g, 'ae').replace(/ö/g, 'oe').replace(/ü/g, 'ue').replace(/ß/g, 'ss').normalize('NFKD').replace(/[̀-ͯ]/g, '');
const bytes = n => n >= 1e9 ? (n / 1e9).toFixed(2) + ' GB' : n >= 1e6 ? (n / 1e6).toFixed(1) + ' MB' : Math.max(1, Math.round(n / 1e3)) + ' KB';
const dims = (w, h) => `${w}×${h}`;
const landscape = v => v.width >= v.height;
function ratio(w, h) {
  const g = (a, b) => b ? g(b, a % b) : a;
  const d = g(w, h);
  if (w / d <= 32 && h / d <= 32) return `${w / d}:${h / d}`;
  const known = [[16, 9], [16, 10], [21, 9], [32, 9], [4, 3], [3, 2], [9, 16], [9, 19.5], [9, 20], [9, 21], [3, 4], [2, 3], [1, 1]];
  const hit = known.find(([a, b]) => Math.abs(w / h - a / b) < 0.012);
  return hit ? `${hit[0]}:${hit[1]}` : `${(w / h).toFixed(2)}:1`;
}
function hue(hex) {
  const [r, g, b] = [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16) / 255);
  const max = Math.max(r, g, b), min = Math.min(r, g, b), d = max - min;
  if (!d || d / (max || 1) < 0.18) return 400 + (1 - max) * 100; // greys at the end, light to dark
  let x = max === r ? ((g - b) / d) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
  return (x * 60 + 360) % 360;
}

// ---------------------------------------------------------------- state
const state = { pack: '', cat: '', q: '', format: 'all', color: 'all', sort: 'pack' };
let data = { packs: [], motifs: [], categories: [], settings: resolveSettings({}) };
let scope = [];          // motifs that belong to the current page
let route = { type: 'home' };
let S = data.settings;   // resolved settings
const PREVIEW = new URLSearchParams(location.search).has('vorschau');
let list = [];
const els = new Map();

function readUrl() {
  const p = new URLSearchParams(location.search);
  state.pack = p.get('pack') || '';
  state.cat = p.get('kategorie') || '';
  state.q = p.get('q') || '';
  state.format = ['desktop', 'mobile'].includes(p.get('format')) ? p.get('format') : 'all';
  state.color = FAMILIES[p.get('farbe')] ? p.get('farbe') : 'all';
  state.sort = ['pack', 'name', 'res', 'color', 'new'].includes(p.get('sort')) ? p.get('sort') : S.gallery.sort;
}
function writeUrl() {
  const p = new URLSearchParams();
  if (state.cat && route.type === 'home') p.set('kategorie', state.cat);
  if (state.q) p.set('q', state.q);
  if (state.format !== 'all') p.set('format', state.format);
  if (state.color !== 'all') p.set('farbe', state.color);
  if (state.sort !== S.gallery.sort) p.set('sort', state.sort);
  if (PREVIEW) p.set('vorschau', '');
  const qs = p.toString();
  history.replaceState(history.state, '', (qs ? '?' + qs : location.pathname) + location.hash);
}

// ---------------------------------------------------------------- data
async function load() {
  // query string: GitHub Pages' CDN caches files for 10 minutes, a fresh URL skips that after a publish
  const res = await fetch(`manifest.json?t=${Date.now()}`, { cache: 'no-store' });
  if (!res.ok) throw new Error('manifest.json fehlt');
  const raw = await res.json();
  let preview = null;
  if (PREVIEW) { try { preview = JSON.parse(localStorage.getItem('wp-preview') || 'null'); } catch { /* ignore */ } }
  raw.settings = resolveSettings(preview?.settings ?? raw.settings ?? {});
  raw.categories ||= [];
  if (preview?.packs) for (const p of raw.packs) Object.assign(p, preview.packs[p.slug] || {});
  const packBySlug = new Map(raw.packs.map(p => [p.slug, p]));
  raw.motifs.forEach((m, i) => {
    m.no = i + 1;
    m.packInfo = packBySlug.get(m.pack);
    m.category = m.packInfo?.category || '';
    m.primary = m.variants[0];
    m.wide = m.variants.find(landscape) || null;
    m.tall = m.variants.find(v => !landscape(v)) || null;
    m.family = m.primary.family;
    m.searchText = norm([
      m.title, m.packInfo?.name, m.author, ...(m.tags || []), m.slug,
      ...new Set(m.variants.map(v => FAMILIES[v.family]?.label)),
      ...m.variants.map(v => `${dims(v.width, v.height)} ${v.width}x${v.height} ${v.format} ${v.name}`),
      m.wide ? 'desktop quer' : '', m.tall ? 'handy mobil hoch phone' : '',
      Math.max(...m.variants.map(v => v.width)) >= 3800 ? '4k uhd' : '',
    ].join(' '));
  });
  const newDays = raw.settings.badges.newDays;
  raw.packs.forEach(p => {
    const own = raw.motifs.filter(m => m.pack === p.slug);
    const c = own.find(m => m.slug === p.cover) || own.find(m => m.wide) || own[0];
    p.coverMotif = c;
    p.cover = c ? (c.wide || c.primary) : null;
    p.thumbs = [c, ...own.filter(m => m !== c)].filter(Boolean).slice(0, 6).map(m => (m.wide || m.primary));
    p.credits ||= [];
    p.listed = !p.hidden;
    p.isNew = Boolean(newDays && p.added && (Date.now() - Date.parse(p.added)) / 864e5 <= newDays);
    p.addedTime = Date.parse(p.added) || 0;
  });
  raw.motifs.forEach(m => { if (m.packInfo?.credits?.length) m.searchText += ' ' + norm(m.packInfo.credits.map(c => c.name).join(' ')); });
  data = raw;
  S = raw.settings;
  data.tree = categoryTree(raw.categories.map(c => ({ ...c })));
}

function filtered() {
  const tabScope = route.type === 'home' ? motifsOfTab(state.cat) : scope;
  const tokens = norm(state.q).split(/\s+/).filter(Boolean);
  let out = tabScope.filter(m =>
    (!state.pack || m.pack === state.pack) &&
    (state.format === 'all' || (state.format === 'desktop' ? m.wide : m.tall)) &&
    (state.color === 'all' || (state.format === 'all' ? m.variants.some(v => v.family === state.color) : shown(m).family === state.color)) &&
    tokens.every(t => m.searchText.includes(t)));
  const by = {
    name: (a, b) => a.title.localeCompare(b.title, 'de', { numeric: true }),
    res: (a, b) => b.primary.width * b.primary.height - a.primary.width * a.primary.height,
    color: (a, b) => hue(shown(a).color) - hue(shown(b).color),
    new: (a, b) => (b.packInfo?.addedTime || 0) - (a.packInfo?.addedTime || 0) || a.no - b.no,
  }[state.sort];
  if (by) out = [...out].sort(by);
  // Landscape pictures always come first and portrait ones are gathered at the end,
  // in every view and for every sort (the sort order is kept within each group).
  return [...out.filter(m => landscape(shown(m))), ...out.filter(m => !landscape(shown(m)))];
}
const shown = m => (state.format === 'mobile' ? m.tall : state.format === 'desktop' ? m.wide : null) || m.primary;

// ---------------------------------------------------------------- category tabs (home)
// The bar above the gallery offers the top folders only ("Alle", then each
// root category). Packs are reached through their folder. Listed packs that sit
// in no folder are gathered under "Normal".
const LOOSE = 'normal';
const rootOf = catId => catById(catId)?.trail?.[0]?.id || '';
const motifsOfTab = tab => {
  if (!tab) return scope;
  if (tab === LOOSE) return scope.filter(m => !rootOf(m.category));
  const ids = new Set(subtree(data.tree, tab));
  return scope.filter(m => motifInCategory(m, ids, data.tree));
};
function tabRows() {
  const rows = data.tree.roots.map(c => ({ id: c.id, name: c.name, count: motifsOfTab(c.id).length }));
  const loose = motifsOfTab(LOOSE).length;
  if (loose) rows.unshift({ id: LOOSE, name: 'Normal', count: loose });
  return [{ id: '', name: 'Alle', count: scope.length }, ...rows.filter(r => r.count)];
}

let deckApi = null;
function renderTabs() {
  const tabs = $('#tabs');
  const squiggle = $('#squiggle');
  tabs.replaceChildren(squiggle, ...tabRows().map(c => h('button', {
    type: 'button', class: 'tab', 'data-cat': c.id, 'aria-pressed': String(state.cat === c.id),
    onclick: () => setCat(c.id),
  }, h('span', { class: 'tab-n' }, c.name), h('sup', {}, String(c.count)))));
  document.fonts.ready.then(() => {
    moveSquiggle(false);
    if (reduced.matches) return;
    const split = SplitText.create('#tabs .tab-n', { type: 'chars', mask: 'chars' });
    document.querySelectorAll('#tabs .tab').forEach(tab => {
      const chars = split.chars.filter(c => tab.contains(c));
      tab.addEventListener('pointerenter', () => gsap.fromTo(chars, { y: 0 }, {
        keyframes: { y: [0, -9, 0], ease: 'sine.inOut' }, duration: 0.55, stagger: 0.03, overwrite: 'auto',
      }));
    });
    gsap.timeline({ delay: 0.25 })
      .from(split.chars, { yPercent: 115, rotation: 12, duration: 0.9, stagger: 0.018 })
      .from('#tabs sup, .hero-side', { autoAlpha: 0, y: 8, duration: 0.6, stagger: 0.05 }, '-=0.5')
      .fromTo('#squiggle path', { strokeDashoffset: 100 }, { strokeDashoffset: 0, duration: 0.9, ease: 'power2.out' }, '-=0.6');
  });
}

function moveSquiggle(draw = true) {
  const active = $(`#tabs .tab[aria-pressed="true"]`);
  const sq = $('#squiggle');
  if (!active) return;
  const name = active.querySelector('.tab-n') || active.firstChild;
  const range = document.createRange();
  range.selectNodeContents(name);
  const w = range.getBoundingClientRect().width || active.offsetWidth;
  const x = active.offsetLeft;
  sq.setAttribute('viewBox', `0 0 ${Math.max(10, w)} 12`);
  const waves = Math.max(2, Math.round(w / 38));
  let d = 'M2 7';
  for (let k = 0; k < waves; k++) {
    const x0 = 2 + (k * (w - 4)) / waves, x1 = 2 + ((k + 1) * (w - 4)) / waves, xm = (x0 + x1) / 2;
    d += ` Q ${xm - (x1 - x0) / 4} ${k % 2 ? 11 : 2}, ${xm} 7 T ${x1} 7`;
  }
  sq.querySelector('path').setAttribute('d', d);
  if (draw && !reduced.matches) {
    const line = sq.querySelector('path');
    gsap.killTweensOf([sq, line]);
    const speed = S.intro.switchSpeed;
    gsap.timeline().timeScale(speed)
      .to(sq, { x, width: w, duration: 0.44, ease: 'power3.inOut' }, 0)
      .fromTo(line, { strokeDashoffset: 100 }, { strokeDashoffset: 0, duration: 0.46, ease: 'power2.out' }, 0.10);
  } else {
    gsap.killTweensOf(sq);
    gsap.set(sq, { x, width: w });
  }
  // Only scroll the tab row sideways. scrollIntoView() would also scroll the page
  // (on phones on every resize from the address bar) and, inside the admin
  // preview iframe, the admin page itself down to the preview.
  const row = $('#tabs');
  const left = x < row.scrollLeft ? x : x + active.offsetWidth > row.scrollLeft + row.clientWidth ? x + active.offsetWidth - row.clientWidth : row.scrollLeft;
  if (left !== row.scrollLeft) row.scrollTo({ left, behavior: draw && !reduced.matches ? 'smooth' : 'auto' });
}
addEventListener('resize', () => moveSquiggle(false));

function setCat(id) {
  if (state.cat === id) return;
  state.cat = id;
  document.querySelectorAll('#tabs .tab').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.cat === id)));
  moveSquiggle();
  deckApi?.show(motifsOfTab(id));
  update({ browse: true });
}

// ---------------------------------------------------------------- controls
function renderControls() {
  const fams = Object.keys(FAMILIES).filter(f => scope.some(m => m.variants.some(v => v.family === f)));
  $('#f-color').replaceChildren(
    h('button', { type: 'button', class: 'swatch swatch-all', 'data-v': 'all', 'aria-label': 'Alle Farben', title: 'Alle Farben' }),
    ...fams.map(f => h('button', { type: 'button', class: 'swatch', 'data-v': f, '--c': FAMILIES[f].c, title: FAMILIES[f].label, 'aria-label': FAMILIES[f].label })));
  for (const [id, key] of [['#f-format', 'format'], ['#f-color', 'color'], ['#f-sort', 'sort']]) {
    $(id).addEventListener('click', e => {
      const b = e.target.closest('button[data-v]');
      if (!b) return;
      const value = b.dataset.v === state[key] && key === 'color' ? 'all' : b.dataset.v;
      if (value === state[key]) return;
      state[key] = value;
      update();
      if (key === 'color' && colorsOpen) setTimeout(() => toggleColors(false), 220);
    });
  }
  $('#color-toggle').addEventListener('click', () => toggleColors(!colorsOpen));
  $('#hero-zip').addEventListener('click', () => { const c = catById(state.cat); if (c) location.href = catUrl(c) + (PREVIEW ? '?vorschau' : ''); });
  $('#f-sort-m').addEventListener('change', e => { state.sort = e.target.value; update(); });
  const q = $('#q');
  q.value = state.q;
  let t;
  q.addEventListener('input', () => { clearTimeout(t); t = setTimeout(() => { state.q = q.value.trim(); update(); }, 120); });
  q.addEventListener('keydown', e => { if (e.key === 'Escape') { q.value = ''; state.q = ''; update(); q.blur(); } });
  $('#reset').addEventListener('click', () => {
    const hadCat = state.cat && route.type === 'home';
    Object.assign(state, { q: '', format: 'all', color: 'all', sort: S.gallery.sort });
    q.value = '';
    if (hadCat) setCat(''); else update();
  });
  $('#pack-zip').addEventListener('click', () => openPackDialog(data.packs.find(p => p.slug === state.pack)));
}

// The colour dots open as a small popover under one round button.
let colorsOpen = false;
function toggleColors(open) {
  if (open === colorsOpen) return;
  colorsOpen = open;
  const sw = $('#f-color');
  const btn = $('#color-toggle');
  btn.setAttribute('aria-expanded', String(open));
  $('#controls').classList.toggle('colors-open', open);
  gsap.killTweensOf([sw, ...sw.children]);
  if (open) {
    const box = $('#controls .controls-inner');
    const pad = parseFloat(getComputedStyle(box).paddingLeft) || 0;
    const center = btn.offsetLeft + btn.offsetWidth / 2;
    const left = Math.max(pad, Math.min(center - sw.offsetWidth / 2, box.clientWidth - pad - sw.offsetWidth));
    sw.style.left = `${Math.round(left)}px`;
    gsap.fromTo(sw, { autoAlpha: 0, y: -6 }, { autoAlpha: 1, y: 0, duration: 0.35, ease: 'expo.out' });
    gsap.fromTo(sw.children, { autoAlpha: 0, scale: 0.6 }, { autoAlpha: 1, scale: 1, duration: 0.4, ease: 'expo.out', stagger: 0.02 });
  } else {
    gsap.to(sw, { autoAlpha: 0, y: -4, duration: 0.18, ease: 'power2.in', onComplete: () => gsap.set(sw, { clearProps: 'opacity,visibility,transform' }) });
  }
}
document.addEventListener('pointerdown', e => {
  if (colorsOpen && !e.target.closest('#f-color, #color-toggle')) toggleColors(false);
});
document.addEventListener('keydown', e => {
  if (colorsOpen && e.key === 'Escape') { toggleColors(false); $('#color-toggle').focus(); }
});

function syncControls() {
  const dot = $('#color-toggle .ct-dot');
  dot.style.background = state.color === 'all' ? '' : FAMILIES[state.color]?.c || '';
  $('#color-toggle').classList.toggle('on', state.color !== 'all');
  $('#color-toggle .ct-label').textContent = state.color === 'all' ? 'Alle' : FAMILIES[state.color]?.label || '';
  for (const [id, key] of [['#f-format', 'format'], ['#f-color', 'color'], ['#f-sort', 'sort']]) {
    $(id).querySelectorAll('button').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.v === state[key])));
  }
  $('#f-sort-m').value = state.sort;
  const pack = data.packs.find(p => p.slug === state.pack);
  const zipBtn = $('#pack-zip');
  zipBtn.hidden = !pack || !S.downloads.zip || route.type === 'pack'; // the pack page has its own big button
  if (pack) zipBtn.textContent = `Pack laden · ${bytes(pack.zipBytes)}`;
  // On the home page the hero button leads into the chosen folder, where its packs are.
  const heroZip = $('#hero-zip');
  const cat = route.type === 'home' ? catById(state.cat) : null;
  heroZip.hidden = !cat;
  if (cat) heroZip.textContent = `Packs in ${cat.name} →`;
  const countEl = $('#count');
  const total = scope.length;
  const label = list.length === total ? `${list.length} Motive` : `${list.length} von ${total}`;
  if (countEl.textContent !== label) countEl.textContent = label;
}

// ---------------------------------------------------------------- contact sheet
// Only animate newly visible frames. Display and keyboard access do not
// depend on an observer firing or the image decoding.
let batch = [], batchQueued = false;
const io = new IntersectionObserver(entries => {
  for (const e of entries) if (e.isIntersecting) { batch.push(e.target); io.unobserve(e.target); }
  if (batch.length && !batchQueued) { batchQueued = true; requestAnimationFrame(flushBatch); }
}, { rootMargin: '0px 0px -6% 0px' });
function flushBatch() {
  batchQueued = false;
  const items = batch.filter(el => el.isConnected && !el._shown); batch = [];
  if (!items.length) return;
  items.forEach(el => { el._shown = true; });
  if (S.gallery.motion && !reduced.matches) gsap.fromTo(items, { opacity: 0.3, y: 14 },
    { opacity: 1, y: 0, duration: 0.36, stagger: { amount: 0.12 }, overwrite: 'auto', clearProps: 'opacity,transform' });
}
function frameFor(m) {
  let el = els.get(m.slug);
  if (!el) {
    const img = h('img', { alt: m.alt, loading: 'lazy', decoding: 'async', draggable: 'false' });
    el = h('a', { class: 'frame', href: `${location.pathname}#${m.slug}`, 'data-slug': m.slug },
      h('div', { class: 'frame-img' }, img),
      h('div', { class: 'cap' },
        h('span', { class: 'cap-t' }, m.title),
        h('span', { class: 'cap-r' })),
      h('div', { class: 'marks', 'aria-hidden': 'true' }, h('i'), h('i'), h('i'), h('i')));
    el.addEventListener('click', e => {
      if (e.metaKey || e.ctrlKey || e.shiftKey || e.button) return;
      e.preventDefault();
      openViewer(m.slug, el);
    });
    // the print slides under the cursor like a loupe over a contact sheet
    const ix = gsap.quickTo(img, 'xPercent', { duration: 0.9, ease: 'power3' });
    const iy = gsap.quickTo(img, 'yPercent', { duration: 0.9, ease: 'power3' });
    el.addEventListener('pointerenter', e => { if (!reduced.matches && e.pointerType === 'mouse' && S.gallery.hover === 'loupe') gsap.to(img, { scale: 1.12, duration: 1, overwrite: 'auto' }); });
    el.addEventListener('pointermove', e => {
      if (reduced.matches || e.pointerType !== 'mouse' || S.gallery.hover !== 'loupe') return;
      const r = el.getBoundingClientRect();
      ix(((e.clientX - r.left) / r.width - 0.5) * -8);
      iy(((e.clientY - r.top) / r.height - 0.5) * -8);
    });
    el.addEventListener('pointerleave', e => { if (!reduced.matches && e.pointerType === 'mouse' && S.gallery.hover === 'loupe') { gsap.to(img, { scale: 1, duration: 0.35, overwrite: 'auto' }); ix(0); iy(0); } });
    els.set(m.slug, el);
    io.observe(el);
  }
  const v = shown(m);
  el.style.setProperty('--ar', (v.width / v.height).toFixed(4));
  el.classList.toggle('tall', v.width < v.height);
  el.style.setProperty('--c', v.average);
  const img = el.querySelector('img');
  if (img.getAttribute('src') !== v.thumb) setThumbnail(img, v.thumb, img.hasAttribute('src'));
  el.href = location.pathname + location.search + '#' + m.slug;
  el.querySelector('.cap-r').textContent = dims(v.width, v.height);
  return el;
}

// Do not stretch the previous variant into a new aspect ratio while its
// replacement loads. The tile background reserves the final geometry.
function setThumbnail(img, src, switching) {
  img.onload = img.onerror = null;
  if (switching) img.dataset.variantPending = '';
  img.onload = () => {
    if (img.getAttribute('src') !== src || img.currentSrc !== img.src || !img.naturalWidth) return;
    delete img.dataset.variantPending;
  };
  img.onerror = () => { if (!img.naturalWidth) img.dataset.variantPending = ''; };
  img.src = src;
  if (img.complete && img.naturalWidth && (!switching || img.currentSrc === img.src)) delete img.dataset.variantPending;
}

function renderSheet() {
  const sheet = $('#sheet');
  const nodes = list.map(frameFor);
  // Portrait pictures start on a fresh row, so none of them shares a row with a landscape one.
  const cut = list.findIndex(m => !landscape(shown(m)));
  if (cut > 0) nodes.splice(cut, 0, h('i', { class: 'sheet-fill', 'aria-hidden': 'true' }), h('i', { class: 'sheet-break', 'aria-hidden': 'true' }));
  const current = [...sheet.children];
  const same = current.length === nodes.length && nodes.every((el, i) => el === current[i] || (el.tagName === 'I' && current[i].className === el.className));
  if (!same) sheet.replaceChildren(...nodes);
  $('#empty').hidden = list.length > 0;
}

let renderedFormat, galleryMotion;
function update({ animate = true, browse = false } = {}) {
  const formatChange = renderedFormat !== undefined && renderedFormat !== state.format;
  renderedFormat = state.format;
  const next = filtered();
  const changed = formatChange || browse || list.length !== next.length || list.some((m, i) => m !== next[i]);
  writeUrl();
  const sheet = $('#sheet');
  if (animate && !changed) { syncControls(); return; }

  // Capture an interrupted filter tween at its current visual positions.
  const previous = animate && S.gallery.motion && !reduced.matches ? galleryPositions(sheet, next, !browse) : null;
  galleryMotion?.progress(1);
  galleryMotion = null;
  list = next;
  if (browse) renderHomeBrowse();
  renderSheet(); syncControls();
  if (animate) animateGalleryChange(sheet, previous, browse);
  ScrollTrigger.refresh();
}
function galleryPositions(sheet, next, includeLeaving) {
  const kept = new Set(next.map(m => m.slug));
  const top = $('#controls').getBoundingClientRect().bottom;
  return new Map([...sheet.querySelectorAll('.frame')].flatMap(el => {
    const rect = el.getBoundingClientRect();
    if (rect.bottom <= top || rect.top >= innerHeight || !rect.width) return [];
    return [[el.dataset.slug, { rect, ghost: includeLeaving && !kept.has(el.dataset.slug) ? el.cloneNode(true) : null }]];
  }));
}
const GALLERY_MOTION = {
  classic: { x: 0, y: 22, scale: 1, duration: 0.44, move: 0.53, ease: 'power3.out', step: 0.025, spread: 0.15 },
  wave: { x: -18, y: 24, scale: 0.995, duration: 0.52, move: 0.60, ease: 'power3.out', step: 0.035, spread: 0.22 },
  cinema: { x: 10, y: 34, scale: 0.94, duration: 0.59, move: 0.62, ease: 'power2.out', step: 0.045, spread: 0.26 },
};
function animateGalleryChange(sheet, previous, category) {
  const toolbar = $('#controls').getBoundingClientRect();
  const results = list.length ? sheet : $('#empty');
  const bounds = results.getBoundingClientRect();
  // Only recover the scroll position if the entire shorter list is already
  // above the sticky toolbar. The animation never scrolls the first row away.
  let recovered = false;
  if (bounds.bottom <= toolbar.bottom && bounds.top < toolbar.top) {
    window.scrollTo({ top: Math.max(0, scrollY + bounds.top - toolbar.bottom), behavior: 'instant' });
    recovered = true;
  }
  if (!previous) return;

  // Animate only transforms/opacity: all real cards keep their final grid
  // sizes and stay in flow. Disappearing cards use disposable inert copies.
  let leaving;
  const profile = GALLERY_MOTION[S.gallery.transition] || GALLERY_MOTION.classic;
  const tl = galleryMotion = gsap.timeline({ onComplete: () => leaving?.remove() }).timeScale(category ? S.intro.switchSpeed : 1);
  if (!recovered) {
    for (const { rect, ghost } of previous.values()) {
      if (!ghost) continue;
      if (!leaving) {
        leaving = h('div', { class: 'gallery-leaving', 'aria-hidden': 'true', inert: true, '--top': `${Math.max(0, toolbar.bottom)}px` });
        document.body.append(leaving);
      }
      const img = ghost.querySelector('img');
      img.loading = 'eager';
      Object.assign(ghost.style, { position: 'absolute', maxWidth: 'none', margin: 0,
        left: `${rect.left}px`, top: `${rect.top}px`, width: `${rect.width}px`, height: `${rect.height}px`,
        opacity: '1', transform: 'none' });
      leaving.append(ghost);
      tl.to(ghost, { opacity: 0, y: -14, scale: 0.975, duration: 0.25, ease: 'power2.in' }, 0);
    }
  }

  const items = list.length ? [...sheet.querySelectorAll('.frame')].filter(isInView) : [results].filter(isInView);
  let index = 0;
  for (const el of items) {
    el._shown = true;
    io.unobserve(el);
    const from = !recovered && previous.get(el.dataset.slug)?.rect;
    const rect = el.getBoundingClientRect();
    const x = from ? from.left - rect.left : 0;
    const y = from ? from.top - rect.top : profile.y;
    const nearby = Boolean(from) && Math.abs(x) < innerWidth * 0.55 && Math.abs(y) < innerHeight * 0.6;
    tl.fromTo(el, { x: nearby ? x : profile.x, y: nearby ? y : profile.y, scale: nearby ? 1 : profile.scale, opacity: nearby ? 1 : 0.15 }, {
      x: 0, y: 0, scale: 1, opacity: 1, duration: nearby ? profile.move : profile.duration, ease: profile.ease,
      overwrite: true, clearProps: 'opacity,transform',
    }, nearby ? 0 : 0.07 + Math.min(index++ * profile.step, profile.spread));
  }
}

function isInView(el) {
  const r = el.getBoundingClientRect();
  return r.bottom > 0 && r.top < innerHeight;
}

// ---------------------------------------------------------------- download options (shared)
const opts = { size: 'original', res: 1, format: 'keep', mode: 'fill', zoom: 1, focus: { x: 0.5, y: 0.5 } };

function optionsPanel({ motif, variant, pack, onChange, onGo, onPack }) {
  const root = h('div', { class: 'opts' });
  const target = () => targetSize(opts);
  const draw = () => {
    const t = target();
    const v = variant?.();
    const out = v ? (t ? { w: t.w, h: t.h } : { w: v.width, h: v.height }) : t;
    const fmt = v ? outputFormat(v, opts.format) : FORMATS.find(f => f.id === opts.format);
    const parts = [];

    if (motif && motif.variants.length > 1) {
      parts.push(h('div', { class: 'opt' }, h('span', { class: 'label' }, 'Datei'),
        h('div', { class: 'opt-seg' }, motif.variants.map(x => h('button', {
          type: 'button', 'aria-pressed': String(x === v),
          onclick: () => { onChange({ variant: x }); },
        }, dims(x.width, x.height), h('small', {}, landscape(x) ? 'quer' : 'hoch'))))));
    }

    const crop = S.downloads.crop;
    if (!crop) { opts.size = 'original'; }
    const pickAspect = id => {
      opts.size = id; opts.focus = { x: 0.5, y: 0.5 }; opts.zoom = 1;
      // keep the file the person is looking at: a phone crop can be cut from the wide picture
      onChange({});
    };
    if (crop) parts.push(h('div', { class: 'opt' }, h('span', { class: 'label' }, 'Format'),
      h('div', { class: 'opt-seg' }, ASPECTS.map(a => h('button', {
        type: 'button', 'aria-pressed': String(opts.size === a.id), onclick: () => pickAspect(a.id),
      }, a.label)))));

    const aspect = ASPECTS.find(a => a.id === opts.size);
    if (crop) parts.push(h('div', { class: 'opt' }, h('span', { class: 'label' }, 'Auflösung'),
      aspect.res
        ? h('div', { class: 'sizes' }, aspect.res.map((r, i) => h('button', {
          type: 'button', 'aria-pressed': String((opts.res ?? 1) === i),
          onclick: () => { opts.res = i; onChange({}); },
        }, h('span', {}, r.label), h('span', {}, dims(r.w, r.h)))))
        : h('div', { class: 'sizes' }, h('button', { type: 'button', 'aria-pressed': 'true' },
          h('span', {}, 'Wie die Datei'), h('span', {}, v ? dims(v.width, v.height) : 'je Bild')))));

    if (t) {
      parts.push(h('div', { class: 'opt' }, h('span', { class: 'label' }, 'Anpassen'),
        h('div', { class: 'opt-seg' },
          [['fill', 'Füllen'], ['fit', 'Einpassen']].map(([id, label]) => h('button', {
            type: 'button', 'aria-pressed': String(opts.mode === id), onclick: () => { opts.mode = id; onChange({}); },
          }, label)))));
      if (motif && opts.mode === 'fill') {
        const out = h('output', {}, `${opts.zoom.toFixed(1)}×`);
        const range = h('input', {
          type: 'range', min: '1', max: '6', step: '0.01', value: String(opts.zoom), 'aria-label': 'Ausschnitt vergrößern',
          oninput: e => { opts.zoom = Number(e.target.value); out.textContent = `${opts.zoom.toFixed(1)}×`; clampFocus(); placeCrop(); },
        });
        parts.push(h('div', { class: 'opt' }, h('span', { class: 'label' }, 'Ausschnitt'), h('div', { class: 'zoom' }, range, out)));
      }
    }

    parts.push(h('div', { class: 'opt' }, h('span', { class: 'label' }, 'Dateityp'),
      h('div', { class: 'opt-seg' }, FORMATS.map(f => h('button', {
        type: 'button', 'aria-pressed': String(opts.format === f.id), onclick: () => { opts.format = f.id; onChange({}); },
      }, f.id === 'keep' && v ? `Original · ${v.format.toUpperCase()}` : f.label)))));

    const passthrough = isPassthrough(opts);
    const info = v
      ? [out ? dims(out.w, out.h) : '', fmt.label, passthrough ? bytes(v.bytes) : ''].filter(Boolean).join(' · ')
      : passthrough ? `ZIP · ${bytes(pack.zipBytes)}` : [out ? dims(out.w, out.h) : 'Originalgröße', fmt.label, 'ZIP'].join(' · ');
    const go = h('button', { type: 'button', class: 'go', onclick: () => onGo(go, hint) },
      h('span', {}, v ? 'Herunterladen' : 'Pack laden'), h('small', {}, info.split(' · ').map(x => x.replace(/ /g, '\u00a0')).join(' · ')), h('span', { class: 'bar-fill' }));
    const hint = h('p', { class: 'hint' },
      v && t && opts.mode === 'fill' ? 'Ausschnitt im Bild ziehen oder antippen, mit Regler, Mausrad oder zwei Fingern vergrößern.' :
      v && t && opts.mode === 'fit' ? 'Ränder werden in der Bildfarbe gefüllt.' :
      !v && !passthrough ? 'Wird im Browser erzeugt, je Motiv die passende Datei.' : '');
    parts.push(go, hint);

    if (onPack && motif && S.downloads.zip) {
      const p = motif.packInfo;
      parts.push(h('div', { class: 'sub' },
        h('span', { class: 'label' }, `Pack · ${p.name}`),
        h('button', { type: 'button', class: 'link-btn', style: { alignSelf: 'flex-start' }, onclick: () => onPack(p) },
          `${p.count} Motive · Optionen`)));
    }
    root._folderObserver?.disconnect();
  root.replaceChildren(...parts);
  };
  draw();
  root.redraw = draw;
  return root;
}

async function runBusy(button, hint, job) {
  if (button.classList.contains('busy')) return;
  button.classList.add('busy'); button.disabled = true;
  hint.classList.remove('err');
  const fill = button.querySelector('.bar-fill');
  gsap.set(fill, { scaleX: 0 });
  const progress = p => gsap.to(fill, { scaleX: Math.max(0, Math.min(1, p)), duration: 0.3, ease: 'power2.out', overwrite: true });
  try { await job(progress, text => { hint.textContent = text; }); }
  catch (error) { hint.textContent = error.message || 'Download fehlgeschlagen.'; hint.classList.add('err'); }
  finally {
    button.classList.remove('busy'); button.disabled = false;
    gsap.fromTo(button, { scale: 0.97 }, { scale: 1, duration: 0.6, ease: 'expo.out' });
  }
}

// ---------------------------------------------------------------- viewer
const viewer = $('#viewer');
const vImg = $('#v-img');
const view = { motif: null, variant: null, pushed: false, closing: false, panel: null, focus: null };
let viewerMotion;
const hashSlug = () => { try { return decodeURIComponent(location.hash.slice(1)); } catch { return ''; } };

function viewList() {
  if (list.includes(view.motif)) return list;
  return route.type === 'home' ? motifsOfTab(state.cat) : scope;
}

function openViewer(slug, fromEl, { push = true } = {}) {
  if (view.closing) return;
  const available = route.type === 'home' ? motifsOfTab(state.cat) : scope;
  const m = available.find(x => x.slug === slug);
  if (!m) return;
  const show = () => {
    showMotif(m, shown(m));
    if (!viewer.open) viewer.showModal();
    document.documentElement.style.overflow = 'hidden';
  };
  if (push) history.pushState({ viewer: true }, '', location.pathname + location.search + '#' + slug);
  view.pushed = Boolean(history.state?.viewer);
  const thumb = fromEl?.querySelector('img');
  const wasOpen = viewer.open;
  if (!wasOpen) view.focus = fromEl || document.activeElement;
  if (thumb && !wasOpen) vImg.src = thumb.currentSrc || thumb.src;
  show();
  if (!wasOpen && S.gallery.motion && !reduced.matches) animateIn(thumb);
}

// Where the picture will sit inside the stage (object-fit: contain).
function stageRect(v) {
  const r = $('#frame-wrap').getBoundingClientRect();
  const ar = v.width / v.height;
  const w = Math.min(r.width, r.height * ar), hgt = w / ar;
  return { left: r.left + (r.width - w) / 2, top: r.top + (r.height - hgt) / 2, width: w, height: hgt };
}
function flipVars(from, to) {
  return {
    x: from.left + from.width / 2 - (to.left + to.width / 2),
    y: from.top + from.height / 2 - (to.top + to.height / 2),
    scaleX: from.width / to.width, scaleY: from.height / to.height,
  };
}

function animateIn(thumb) {
  const to = stageRect(view.variant);
  const from = thumb?.getBoundingClientRect();
  viewerMotion?.kill();
  const tl = viewerMotion = gsap.timeline();
  tl.fromTo(viewer, { backgroundColor: transparent(themeBg()) }, { backgroundColor: themeBg(), duration: 0.55, ease: 'power2.out', clearProps: 'backgroundColor' }, 0);
  if (from?.width && to.width && to.height) tl.from(vImg, { ...flipVars(from, to), duration: 0.42, ease: 'power3.out', clearProps: 'transform' }, 0);
  else tl.from(vImg, { autoAlpha: 0, scale: 0.92, duration: 0.35, clearProps: 'transform' }, 0);
  tl.from('#panel', { xPercent: 8, autoAlpha: 0, duration: 0.35 }, 0.08);
  tl.from(['#prev', '#next'], { autoAlpha: 0, x: i => (i ? 10 : -10), duration: 0.28 }, 0.08);
}

function showMotif(m, variant, dir = 0) {
  const same = view.motif === m;
  const title = $('#v-title');
  gsap.killTweensOf([...(title._split?.chars || []), '#v-index', '#v-pack', ...$('#v-specs').children, ...($('#v-options .opts')?.children || [])]);
  view.motif = m;
  view.variant = variant || (same ? view.variant : shown(m));
  if (!same) { opts.focus = { x: 0.5, y: 0.5 }; opts.zoom = 1; }
  const v = view.variant;
  const all = viewList();
  const i = all.indexOf(m);
  $('#v-index').textContent = `${i + 1} von ${all.length}`;
  title._split?.revert();
  title._split = null;
  title.textContent = m.title;
  const packBtn = $('#v-pack');
  packBtn.textContent = m.packInfo.name;
  packBtn.onclick = () => { location.href = packUrl(m.pack); };
  $('#v-specs').replaceChildren(...[
    ['Auflösung', `${dims(v.width, v.height)} px`],
    ['Seiten', ratio(v.width, v.height)],
    ['Datei', `${v.format.toUpperCase()} · ${bytes(v.bytes)}`],
    ['Farbe', [h('span', { class: 'chip', '--c': v.color }), v.color.toUpperCase()]],
    m.author ? ['Urheber', m.url ? h('a', { href: m.url, target: '_blank', rel: 'noopener' }, m.author) : m.author] : null,
    !m.author && m.packInfo.credits.length ? ['Credits', m.packInfo.credits.map((c, i) => [i ? ', ' : '', c.url ? h('a', { href: c.url, target: '_blank', rel: 'noopener' }, c.name) : c.name])] : null,
    !m.license && m.packInfo.license ? ['Lizenz', m.packInfo.licenseUrl ? h('a', { href: m.packInfo.licenseUrl, target: '_blank', rel: 'noopener' }, m.packInfo.license) : m.packInfo.license] : null,
    m.license ? ['Lizenz', m.licenseUrl ? h('a', { href: m.licenseUrl, target: '_blank', rel: 'noopener' }, m.license) : m.license] : null,
  ].filter(Boolean).flatMap(([k, val]) => [h('dt', {}, k), h('dd', {}, val)]));

  view.panel = optionsPanel({
    motif: m,
    variant: () => view.variant,
    onChange: ({ variant: nv }) => {
      if (nv && nv !== view.variant) { showMotif(m, nv); return; }
      view.panel.redraw(); placeCrop();
    },
    onGo: (btn, hint) => download(btn, hint),
    onPack: p => openPackDialog(p),
  });
  $('#v-options').replaceChildren(view.panel);
  setImage(v, dir);
  $('#prev').hidden = $('#next').hidden = all.length < 2;
  if (!same && S.gallery.motion && !reduced.matches) {
    title._split = SplitText.create(title, { type: 'words,chars', mask: 'words' });
    gsap.from(title._split.chars, { yPercent: 110, rotation: 10, duration: 0.30, stagger: { amount: 0.13 } });
    gsap.from(['#v-index', '#v-pack', ...$('#v-specs').children, ...$('#v-options .opts').children], {
      opacity: 0, y: 6, duration: 0.25, stagger: { amount: 0.10 }, clearProps: 'opacity,transform', ease: 'power3.out',
    });
  }
  // warm up neighbours
  for (const k of [1, -1]) { const n = all[(i + k + all.length) % all.length]; if (n) new Image().src = shown(n).preview; }
}

let imgToken = 0;
function setImage(v, dir) {
  const token = ++imgToken;
  $('#crop').hidden = true; $('#crop-box')._hidden = true;
  if (dir) {
    viewerMotion?.progress(1);
    gsap.killTweensOf(vImg);
    gsap.set(vImg, { clearProps: 'opacity,visibility,transform,filter' });
  }
  const paint = src => {
    if (token !== imgToken || view.closing) return;
    vImg.alt = view.motif.alt;
    vImg.src = src;
    requestAnimationFrame(placeCrop);
  };
  if (!dir || !vImg.getAttribute('src')) paint(v.thumb);
  const full = new Image();
  full.src = v.preview;
  full.decode().then(() => {
    if (token !== imgToken || view.closing) return;
    paint(v.preview);
    if (dir && S.gallery.motion && !reduced.matches) gsap.fromTo(vImg, { x: dir * 16, opacity: 0.45 },
      { x: 0, opacity: 1, duration: 0.27, ease: 'power2.out', clearProps: 'opacity,transform', overwrite: true });
  }, () => paint(v.thumb));
}

function step(dir) {
  if (!viewer.open || view.closing) return;
  const all = viewList();
  if (all.length < 2) return;
  const i = all.indexOf(view.motif);
  const next = all[(i + dir + all.length) % all.length];
  history.replaceState(history.state, '', location.pathname + location.search + '#' + next.slug);
  showMotif(next, null, dir);
}

function closeViewer({ fromHistory = false } = {}) {
  if (!viewer.open || view.closing) return;
  view.closing = true;
  ++imgToken;
  viewerMotion?.progress(1);
  gsap.killTweensOf(vImg);
  gsap.set(vImg, { clearProps: 'opacity,visibility,transform,filter' });
  const pushed = view.pushed;
  view.pushed = false;
  const target = els.get(view.motif?.slug)?.querySelector('.frame-img img');
  const done = () => {
    viewer.close();
    document.documentElement.style.overflow = '';
    gsap.set([vImg, '#panel', '#prev', '#next', viewer], { clearProps: 'all' });
    view.closing = false;
    view.focus?.focus({ preventScroll: true });
  };
  const tr = target?.getBoundingClientRect();
  const visibleTarget = tr && tr.width && tr.bottom > 0 && tr.top < innerHeight;
  $('#crop').hidden = true; $('#crop-box')._hidden = true;
  if (reduced.matches || !S.gallery.motion) done();
  else {
    const tl = gsap.timeline({ onComplete: done });
    tl.to('#panel', { xPercent: 8, autoAlpha: 0, duration: 0.22, ease: 'power2.in' }, 0);
    tl.to(['#prev', '#next'], { autoAlpha: 0, duration: 0.18 }, 0);
    const rect = vImg.getBoundingClientRect();
    if (visibleTarget && rect.width && rect.height) tl.to(vImg, { ...flipVars(tr, rect), duration: 0.30, ease: 'power2.inOut' }, 0);
    else tl.to(vImg, { autoAlpha: 0, scale: 0.96, duration: 0.24, ease: 'power2.in' }, 0);
    tl.to(viewer, { backgroundColor: transparent(themeBg()), duration: 0.26, ease: 'power2.in' }, 0);
  }
  if (!fromHistory) {
    if (pushed) history.back();
    else history.replaceState(history.state, '', location.pathname + location.search);
  }
}

viewer.addEventListener('cancel', e => { e.preventDefault(); closeViewer(); });
$('#close').addEventListener('click', () => closeViewer());
$('#prev').addEventListener('click', () => step(-1));
$('#next').addEventListener('click', () => step(1));
addEventListener('popstate', () => {
  const slug = hashSlug();
  if (!slug && viewer.open) closeViewer({ fromHistory: true });
  else if (slug && data.motifs.some(m => m.slug === slug)) {
    openViewer(slug, els.get(slug), { push: false });
  }
});

document.addEventListener('keydown', e => {
  if (e.target.matches('input, textarea') || e.metaKey || e.ctrlKey || e.altKey) return;
  if (viewer.open) {
    if (e.key === 'ArrowRight') step(1);
    else if (e.key === 'ArrowLeft') step(-1);
    else if (e.key === 'd' || e.key === 'D') { const b = $('#v-options .go'); if (b) b.click(); }
    return;
  }
  if (e.key === '/' && !$('#pack-dialog').open) { e.preventDefault(); $('#q').focus(); }
});

// swipe on touch: left/right to browse, down to close (not while cropping)
(() => {
  let sx = 0, sy = 0, id = null;
  const stage = $('#stage');
  stage.addEventListener('pointerdown', e => { if (e.pointerType !== 'mouse' && !cropActive()) { sx = e.clientX; sy = e.clientY; id = e.pointerId; } });
  stage.addEventListener('pointercancel', e => { if (e.pointerId === id) id = null; });
  stage.addEventListener('pointerup', e => {
    if (e.pointerId !== id) return;
    id = null;
    const dx = e.clientX - sx, dy = e.clientY - sy;
    if (Math.abs(dx) > 50 && Math.abs(dx) > Math.abs(dy) * 1.5) step(dx < 0 ? 1 : -1);
    else if (dy > 90 && dy > Math.abs(dx) * 1.5) closeViewer();
  });
})();

// crop overlay ---------------------------------------------------------
function placeCrop() {
  const crop = $('#crop');
  const v = view.variant;
  const t = targetSize(opts);
  if (!viewer.open || !v || !t || opts.mode === 'fit' || !vImg.naturalWidth) { crop.hidden = true; $('#crop-box')._hidden = true; $('#stage').classList.remove('cropping'); return; }
  const wrap = $('#frame-wrap').getBoundingClientRect();
  const r = vImg.getBoundingClientRect();
  const k = r.width / v.width;
  const { src, dst } = layout(v.width, v.height, t.w, t.h, opts.mode, opts.focus, opts.zoom);
  const box = $('#crop-box');
  $('#stage').classList.toggle('cropping', !!cropActive());
  crop.hidden = false;
  crop.classList.toggle('fit', opts.mode === 'fit');
  Object.assign(crop.style, { left: `${r.left - wrap.left}px`, top: `${r.top - wrap.top}px`, width: `${r.width}px`, height: `${r.height}px` });
  if (opts.mode === 'fit') {
    const s = r.width / dst.w; // displayed px per output px
    Object.assign(box.style, { left: `${-dst.x * s}px`, top: `${-dst.y * s}px`, width: `${t.w * s}px`, height: `${t.h * s}px` });
  } else {
    const to = { left: src.x * k, top: src.y * k, width: src.w * k, height: src.h * k };
    const wasHidden = box._hidden !== false;
    box._hidden = false;
    if ($('#stage').classList.contains('drag')) gsap.set(box, to);
    else if (wasHidden) gsap.fromTo(box, { ...to, autoAlpha: 0, scale: 1.08 }, { autoAlpha: 1, scale: 1, duration: 0.6 });
    else gsap.to(box, { ...to, duration: 0.6, overwrite: 'auto' });
  }
  $('#crop-label').textContent = opts.zoom > 1.01 ? `${dims(t.w, t.h)} · ${opts.zoom.toFixed(1)}×` : dims(t.w, t.h);
}
addEventListener('resize', () => requestAnimationFrame(placeCrop));

function cropActive() {
  return viewer.open && view.variant && targetSize(opts) && opts.mode === 'fill';
}

// Keeps the crop inside the picture for the current zoom.
function clampFocus() {
  const v = view.variant, t = targetSize(opts);
  if (!v || !t) return;
  const { src } = layout(v.width, v.height, t.w, t.h, 'fill', { x: 0.5, y: 0.5 }, opts.zoom);
  const hx = src.w / v.width / 2, hy = src.h / v.height / 2;
  opts.focus = {
    x: Math.min(1 - hx, Math.max(hx, opts.focus.x)),
    y: Math.min(1 - hy, Math.max(hy, opts.focus.y)),
  };
}

function setZoom(z) {
  opts.zoom = Math.min(6, Math.max(1, z));
  clampFocus(); placeCrop();
  const range = $('#v-options .zoom input');
  if (range) { range.value = String(opts.zoom); range.nextElementSibling.textContent = `${opts.zoom.toFixed(1)}×`; }
}

// Drag anywhere on the stage to move the crop, tap to jump, pinch or wheel to zoom.
(() => {
  const stage = $('#stage');
  const pointers = new Map();
  let start = null, pinch = null;
  stage.addEventListener('pointerdown', e => {
    if (!cropActive() || e.target.closest('.nav')) return;
    e.preventDefault();
    stage.setPointerCapture(e.pointerId);
    pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    stage.classList.add('drag');
    if (pointers.size === 1) start = { x: e.clientX, y: e.clientY, focus: { ...opts.focus }, moved: false };
    if (pointers.size === 2) {
      const [a, b] = [...pointers.values()];
      pinch = { d: Math.hypot(a.x - b.x, a.y - b.y), zoom: opts.zoom };
      start = null;
    }
  });
  stage.addEventListener('pointermove', e => {
    if (!pointers.has(e.pointerId)) return;
    pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (pinch && pointers.size >= 2) {
      const [a, b] = [...pointers.values()];
      setZoom(pinch.zoom * Math.hypot(a.x - b.x, a.y - b.y) / Math.max(1, pinch.d));
      return;
    }
    if (!start) return;
    const r = vImg.getBoundingClientRect();
    const dx = e.clientX - start.x, dy = e.clientY - start.y;
    if (Math.abs(dx) + Math.abs(dy) > 4) start.moved = true;
    opts.focus = { x: start.focus.x + dx / r.width, y: start.focus.y + dy / r.height };
    clampFocus(); placeCrop();
  });
  const end = e => {
    if (!pointers.has(e.pointerId)) return;
    pointers.delete(e.pointerId);
    if (start && !start.moved && e.type === 'pointerup') {
      const r = vImg.getBoundingClientRect();
      opts.focus = { x: (e.clientX - r.left) / r.width, y: (e.clientY - r.top) / r.height };
      clampFocus(); placeCrop();
    }
    if (pointers.size < 2) pinch = null;
    if (!pointers.size) { start = null; stage.classList.remove('drag'); }
  };
  stage.addEventListener('pointerup', end);
  stage.addEventListener('pointercancel', end);
  stage.addEventListener('wheel', e => {
    if (!cropActive()) return;
    e.preventDefault();
    setZoom(opts.zoom * Math.exp(-e.deltaY * 0.0015));
  }, { passive: false });
})();

async function download(btn, hint) {
  const m = view.motif, v = view.variant;
  await runBusy(btn, hint, async (progress, say) => {
    if (isPassthrough(opts)) {
      say('Download startet …');
      saveUrl(v.src, `${m.slug}-${v.width}x${v.height}.${v.name.split('.').pop().toLowerCase()}`);
      progress(1);
      return;
    }
    say('Wird erzeugt …');
    const out = await render(v, { ...opts, background: v.color }, m.slug, progress);
    save(out.blob, out.name);
    say(`${out.name} · ${bytes(out.blob.size)}`);
  });
}

// ---------------------------------------------------------------- pack dialog
function openPackDialog(pack) {
  if (!pack) return;
  const dlg = $('#pack-dialog');
  $('#pd-title').textContent = pack.name;
  const panel = optionsPanel({
    pack,
    onChange: () => panel.redraw(),
    onGo: (btn, hint) => runBusy(btn, hint, async (progress, say) => {
      const motifs = data.motifs.filter(m => m.pack === pack.slug);
      if (isPassthrough(opts)) {
        if (pack.zip) {
          saveUrl(pack.zip, `${pack.slug}.zip`);
          say('Download startet …'); progress(1);
        } else {
          const files = motifs.flatMap(m => m.variants);
          const blob = await originalPackZip(files, (p, done) => {
            progress(p);
            if (done < files.length) say(`Originale geladen · ${done} von ${files.length}`);
          });
          save(blob, `${pack.slug}.zip`);
          say(`Fertig · ${files.length} Bilder · ${bytes(blob.size)}`);
        }
        return;
      }
      const t = targetSize(opts);
      const jobs = motifs.flatMap(m => t ? [[m, bestVariant(m.variants, t)]] : m.variants.map(v => [m, v]));
      const entries = [];
      const used = new Set();
      for (const [i, [m, v]] of jobs.entries()) {
        say(`${i + 1} von ${jobs.length} · ${m.title}`);
        const out = await render(v, { ...opts, zoom: 1, focus: { x: 0.5, y: 0.5 }, background: v.color }, m.slug, p => progress((i + p) / jobs.length));
        let name = out.name;
        for (let n = 2; used.has(name); n++) name = out.name.replace(/(\.\w+)$/, `-${n}$1`);
        used.add(name);
        entries.push({ name, bytes: new Uint8Array(await out.blob.arrayBuffer()) });
      }
      const label = t ? dims(t.w, t.h).replace('×', 'x') : 'original';
      const blob = zip(entries);
      save(blob, `${pack.slug}-${label}.zip`);
      say(`Fertig · ${entries.length} Bilder · ${bytes(blob.size)}`);
    }),
  });
  $('#pd-options').replaceChildren(panel);
  if (viewer.open) viewer.append(dlg); else document.body.append(dlg);
  dlg.showModal();
  if (S.gallery.motion && !reduced.matches) gsap.timeline()
    .fromTo(dlg, { autoAlpha: 0, y: 40, scale: 0.96 }, { autoAlpha: 1, y: 0, scale: 1, duration: 0.7 })
    .from(['#pd-title', ...$('#pd-options .opts').children], { autoAlpha: 0, y: 14, stagger: 0.03, duration: 0.5 }, 0.1);
  dlg.addEventListener('close', () => { if (view.panel) view.panel.redraw(); placeCrop(); }, { once: true });
}

// ---------------------------------------------------------------- theme
(() => {
  const btn = $('#theme');
  const label = $('.theme-label', btn);
  const meta = document.querySelector('meta[name="theme-color"]');
  const sync = () => {
    const dark = document.documentElement.dataset.theme === 'dark';
    label.textContent = dark ? 'Hell' : 'Dunkel';
    btn.setAttribute('aria-pressed', String(!dark));
    btn.title = dark ? 'Helle Darstellung' : 'Dunkle Darstellung';
    meta.content = themeBg();
  };
  sync();
  btn.addEventListener('click', () => {
    const next = document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark';
    const apply = () => { document.documentElement.dataset.theme = next; sync(); };
    try { localStorage.setItem('theme', next); } catch { /* private mode */ }
    if (reduced.matches) { apply(); return; }
    const curtain = h('div', { class: 'curtain', style: { background: THEME_BG[next] } });
    document.body.append(curtain);
    gsap.timeline({ onComplete: () => curtain.remove() })
      .fromTo(curtain, { scaleY: 0, transformOrigin: '50% 0%' }, { scaleY: 1, duration: 0.5, ease: 'power4.in' })
      .add(apply)
      .to(curtain, { scaleY: 0, transformOrigin: '50% 100%', duration: 0.6, ease: 'power4.out' })
      .from('.bar > *', { y: -10, autoAlpha: 0, duration: 0.5, stagger: 0.05 }, '-=0.35');
  });
})();

// ---------------------------------------------------------------- settings
function applySettings(st) {
  const root = document.documentElement.dataset;
  Object.assign(root, {
    font: st.design.font, radius: st.design.radius, intro: st.intro.style, height: st.intro.height,
    hover: st.gallery.hover, size: st.gallery.size, galleryMotion: String(st.gallery.motion), galleryTransition: st.gallery.transition, filters: String(st.gallery.filters),
  });
  if (st.design.grain) root.grain = ''; else delete root.grain;
  const pal = palette(st.design);
  THEME_BG = { dark: pal.dark.bg, light: pal.light.bg };
  let style = document.getElementById('palette');
  if (!style) document.head.append(style = h('style', { id: 'palette' }));
  style.textContent = paletteCss(st.design);
  document.querySelector('meta[name="theme-color"]').content = themeBg();
  document.documentElement.style.removeProperty('--accent-custom');
  if (PREVIEW) {
    let saved = null;
    try { saved = localStorage.getItem('theme'); } catch { /* private */ }
    if (!saved && st.design.theme !== 'system') document.documentElement.dataset.theme = st.design.theme;
  }
  $('.mark-b').textContent = st.home.tagline;
  $('#theme').hidden = !st.design.themeToggle;
  const note = $('#notice');
  note.hidden = !(st.banner.enabled && st.banner.text);
  if (!note.hidden) {
    note.replaceChildren(st.banner.link
      ? h('a', { href: st.banner.link }, st.banner.text, h('span', { 'aria-hidden': 'true' }, ' →'))
      : h('span', {}, st.banner.text));
  }
  if (PREVIEW) document.addEventListener('click', e => { const a = e.target.closest('a[href]'); if (a && a.origin === location.origin && !a.search.includes('vorschau')) { e.preventDefault(); location.href = a.pathname + '?vorschau' + a.hash; } }, true);
}

// ---------------------------------------------------------------- routes
const packUrl = slug => `/pack/${encodeURIComponent(slug)}/`;
const catUrl = c => `/kategorie/${c.path.split('/').map(encodeURIComponent).join('/')}/`;

function parseRoute() {
  const parts = location.pathname.split('/').filter(Boolean).map(x => { try { return decodeURIComponent(x); } catch { return x; } });
  if (parts[0] === 'pack' && parts[1]) return { type: 'pack', slug: parts[1] };
  if (parts[0] === 'kategorie' && parts[1]) return { type: 'cat', path: parts.slice(1).join('/') };
  if (parts.length && parts[0] !== 'index.html') return { type: 'missing' };
  return { type: 'home' };
}

const packsIn = catId => data.packs.filter(p => p.listed && p.category === catId);
const catById = id => data.tree.byId.get(id);
function categoryPacks(packs, motifs) {
  const byPack = new Map();
  for (const m of motifs) {
    if (!byPack.has(m.pack)) byPack.set(m.pack, []);
    byPack.get(m.pack).push(m);
  }
  return packs.flatMap(p => {
    const own = byPack.get(p.slug);
    if (!own?.length) return [];
    const cover = own.includes(p.coverMotif) ? p.coverMotif : own.find(m => m.wide) || own[0];
    return [{ ...p, count: own.length, cover: cover.wide || cover.primary,
      thumbs: [cover, ...own.filter(m => m !== cover)].slice(0, 6).map(m => m.wide || m.primary) }];
  });
}

function renderHomeBrowse() {
  const motifs = motifsOfTab(state.cat);
  const available = new Set(motifs.map(m => m.pack));
  const listed = data.packs.filter(p => p.listed && available.has(p.slug));
  const totalFiles = motifs.reduce((n, m) => n + m.variants.length, 0);
  $('#stats').innerHTML = `<span class="st-x">${listed.length} Packs · </span>${motifs.length} Motive<span class="st-x"> · ${totalFiles} Dateien</span>`;
  if (!S.home.showFolders) return;
  const featured = listed.find(p => p.slug === S.home.featured);
  if (!state.cat) {
    renderFolders($('#browse'), data.tree.roots, S.folders.packsOnHome ? packsIn('') : [], featured);
    return;
  }
  const cat = catById(state.cat);
  const cards = categoryPacks(packsIn(cat?.id || ''), motifs).filter(p => p.slug !== featured?.slug);
  renderFolders($('#browse'), cat?.children || [], cards, categoryPacks(featured ? [featured] : [], motifs)[0]);
}

function setupRoute() {
  const hero = $('#hero');
  if (route.type === 'pack') {
    const pack = data.packs.find(p => p.slug === route.slug);
    if (!pack) return notFound('Pack nicht gefunden');
    hero.hidden = true;
    state.pack = pack.slug;
    scope = data.motifs.filter(m => m.pack === pack.slug);
    $('#sheet').dataset.layout = pack.layout || S.gallery.layout;
    $('#sheet').dataset.captions = pack.captions || S.gallery.captions;
    if (pack.accent) document.documentElement.style.setProperty('--accent-custom', pack.accent);
    document.title = `${pack.name} · ${S.seo.title}`;
    renderPackHead(pack);
    if (S.packPage.related) renderRelated(pack);
    return true;
  }
  if (route.type === 'cat') {
    const cat = [...data.tree.byId.values()].find(c => c.path === route.path);
    if (!cat) return notFound('Ordner nicht gefunden');
    hero.hidden = true;
    const ids = new Set(subtree(data.tree, cat.id));
    scope = data.motifs.filter(m => m.packInfo?.listed && motifInCategory(m, ids, data.tree));
    $('#sheet').dataset.layout = S.gallery.layout;
    $('#sheet').dataset.captions = S.gallery.captions;
    if (cat.accent) document.documentElement.style.setProperty('--accent-custom', cat.accent);
    document.title = `${cat.name} · ${S.seo.title}`;
    renderCatHead(cat);
    renderFolders($('#browse'), cat.children, categoryPacks(packsIn(cat.id), scope), null);
    return true;
  }
  if (route.type === 'missing') return notFound('Seite nicht gefunden');
  scope = data.motifs.filter(m => m.packInfo?.listed);
  // Old links with ?pack= open the folder that pack belongs to.
  const oldPack = data.packs.find(p => p.slug === state.pack && p.listed);
  if (oldPack && !state.cat) state.cat = rootOf(oldPack.category) || LOOSE;
  state.pack = '';
  if (!tabRows().some(r => r.id === state.cat)) state.cat = '';
  $('#sheet').dataset.layout = S.gallery.layout;
  $('#sheet').dataset.captions = S.gallery.captions;
  if (S.intro.style === 'none') hero.hidden = true;
  renderHomeBrowse();
  return true;
}

function notFound(text) {
  $('#hero').hidden = true;
  $('#controls').hidden = true;
  $('#page-head').replaceChildren(h('div', { class: 'ph-min' },
    h('p', { class: 'crumbs' }, h('a', { href: '/' }, 'Start')),
    h('h1', { class: 'ph-title' }, text),
    h('a', { class: 'link-btn', href: '/' }, 'Zur Startseite')));
  return false;
}

function crumbs(trail, extra) {
  const items = [h('a', { href: '/' }, 'Start')];
  for (const t of trail) {
    const c = catById(t.id);
    items.push(h('span', { class: 'sep', 'aria-hidden': 'true' }, '/'), c ? h('a', { href: catUrl(c) }, t.name) : h('span', {}, t.name));
  }
  if (extra) items.push(h('span', { class: 'sep', 'aria-hidden': 'true' }, '/'), h('span', { 'aria-current': 'page' }, extra));
  return h('nav', { class: 'crumbs', 'aria-label': 'Pfad' }, items);
}

function creditList(pack) {
  if (!S.packPage.credits) return null;
  const rows = pack.credits.map(c => h('li', {},
    c.role ? h('span', { class: 'cr-role' }, c.role) : null,
    c.url ? h('a', { href: c.url, target: '_blank', rel: 'noopener' }, c.name) : h('span', {}, c.name),
    c.note ? h('small', {}, c.note) : null));
  if (pack.source) rows.push(h('li', {}, h('span', { class: 'cr-role' }, 'Quelle'), /^https?:/.test(pack.source) ? h('a', { href: pack.source, target: '_blank', rel: 'noopener' }, pack.source.replace(/^https?:\/\/(www\.)?/, '').replace(/\/$/, '')) : h('span', {}, pack.source)));
  if (pack.license) rows.push(h('li', {}, h('span', { class: 'cr-role' }, 'Lizenz'), pack.licenseUrl ? h('a', { href: pack.licenseUrl, target: '_blank', rel: 'noopener' }, pack.license) : h('span', {}, pack.license)));
  return rows.length ? h('ul', { class: 'credits' }, rows) : null;
}

function renderPackHead(pack) {
  const style = pack.header || S.packPage.header;
  const cat = catById(pack.category);
  const size = pack.zipBytes ? ` · ${bytes(pack.zipBytes)}` : '';
  const zipBtn = S.downloads.zip ? h('button', { type: 'button', class: 'go go-inline', onclick: () => openPackDialog(pack) }, h('span', {}, 'Pack laden'), h('small', {}, `${pack.files} Dateien${size}`), h('span', { class: 'bar-fill' })) : null;
  const meta = h('p', { class: 'ph-meta num' }, `${pack.count} ${pack.count === 1 ? 'Motiv' : 'Motive'}`, pack.added ? ` · ${new Date(pack.added).toLocaleDateString('de-DE', { month: 'long', year: 'numeric' })}` : '');
  const text = h('div', { class: 'ph-text' },
    crumbs(cat ? cat.trail : [], pack.name),
    h('h1', { class: 'ph-title' }, pack.name, pack.isNew ? h('span', { class: 'badge' }, 'Neu') : null),
    meta,
    pack.description ? h('p', { class: 'ph-desc' }, pack.description) : null,
    creditList(pack),
    zipBtn);
  const cover = pack.cover;
  let visual = null;
  if (style === 'banner' && cover) visual = h('div', { class: 'ph-banner', '--c': cover.average }, h('img', { src: cover.preview, alt: '' }));
  if (style === 'split' && cover) visual = h('div', { class: 'ph-split', '--c': cover.average }, h('img', { src: cover.preview, alt: '' }));
  if (style === 'mosaic') visual = h('div', { class: 'ph-mosaic' }, pack.thumbs.slice(0, 5).map(v => h('span', { '--c': v.average }, h('img', { src: v.thumb, alt: '' }))));
  const head = h('header', { class: `ph ph-is-${style}` }, visual, text);
  $('#page-head').replaceChildren(head);
  if (!reduced.matches) {
    gsap.from(head.querySelectorAll('.ph-text > *'), { autoAlpha: 0, y: 24, stagger: 0.06, duration: 0.9, delay: 0.1 });
    if (visual) gsap.from(visual.querySelectorAll('img'), { scale: 1.15, autoAlpha: 0, duration: 1.6, stagger: 0.08, ease: 'expo.out' });
  }
}

function renderCatHead(cat) {
  const head = h('header', { class: 'ph ph-is-minimal ph-cat' }, h('div', { class: 'ph-text' },
    crumbs(cat.trail.slice(0, -1), cat.name),
    h('h1', { class: 'ph-title' }, cat.name),
    h('p', { class: 'ph-meta num' }, `${data.categories.find(x => x.id === cat.id)?.packs ?? 0} Packs · ${scope.length} Motive`),
    cat.description ? h('p', { class: 'ph-desc' }, cat.description) : null));
  $('#page-head').replaceChildren(head);
  if (!reduced.matches) gsap.from(head.querySelectorAll('.ph-text > *'), { autoAlpha: 0, y: 24, stagger: 0.06, duration: 0.9 });
}

// One card per folder or pack, in the style chosen in the admin panel.
function folderCard({ href, title, sub, thumbs, badge, kind, accent }) {
  const style = S.folders.style;
  const pics = thumbs.filter(Boolean).slice(0, style === 'stack' ? 3 : style === 'folder' ? 3 : 1);
  const art = h('span', { class: 'fc-art' }, pics.length
    ? pics.map((v, i) => h('span', { class: `fc-pic fc-pic-${i}`, '--c': v.average }, h('img', { src: v.thumb, alt: '', loading: 'lazy', decoding: 'sync' })))
    : h('span', { class: 'fc-pic fc-empty' }));
  return h('a', { class: `fc fc-${kind}`, href, '--fc-accent': accent || null },
    style === 'folder' ? h('span', { class: 'fc-tab', 'aria-hidden': 'true' }) : null,
    art,
    h('span', { class: 'fc-text' },
      h('span', { class: 'fc-title' }, title, badge ? h('span', { class: 'badge' }, badge) : null),
      S.folders.counts && sub ? h('span', { class: 'fc-sub num' }, sub) : null));
}

function renderFolders(root, cats, packs, featured) {
  const cards = [
    ...cats.map(c => {
      const full = data.categories.find(x => x.id === c.id) || {};
      const thumbs = (full.covers || []).map(slug => data.motifs.find(m => m.slug === slug)).filter(Boolean).map(m => m.wide || m.primary);
      if (!full.count && !c.children.length) return null;
      return folderCard({ href: catUrl(c), title: c.name, sub: `${full.packs || 0} Packs · ${full.count || 0} Motive`, thumbs, kind: 'cat', accent: c.accent });
    }),
    ...packs.map(p => folderCard({ href: packUrl(p.slug), title: p.name, sub: `${p.count} Motive`, thumbs: p.thumbs, badge: p.isNew ? 'Neu' : '', kind: 'pack', accent: p.accent })),
  ].filter(Boolean);
  const parts = [];
  if (featured) {
    parts.push(h('a', { class: 'feature', href: packUrl(featured.slug), '--c': featured.cover?.average },
      featured.cover ? h('img', { src: featured.cover.preview, alt: '', loading: 'lazy' }) : null,
      h('span', { class: 'feature-text' },
        h('span', { class: 'feature-kicker' }, 'Empfohlen'),
        h('span', { class: 'feature-title' }, featured.name),
        h('span', { class: 'feature-sub num' }, `${featured.count} Motive${featured.credits[0] ? ' · von ' + featured.credits[0].name : ''}`))));
  }
  if (cards.length) parts.push(h('div', { class: `folders fs-${S.folders.style}` }, cards));
  root._folderObserver?.disconnect();
  root.replaceChildren(...parts);
  root.hidden = !parts.length;
  if (!reduced.matches && S.gallery.motion && parts.length) {
    const observer = new IntersectionObserver(entries => {
      for (const entry of entries) if (entry.isIntersecting) {
        observer.unobserve(entry.target);
        gsap.from(entry.target, { opacity: 0.45, y: 10, duration: 0.30, clearProps: 'opacity,transform' });
      }
    });
    root._folderObserver = observer;
    root.querySelectorAll('.fc, .feature').forEach(el => observer.observe(el));
  }
}

function renderRelated(pack) {
  const pick = data.packs.filter(p => p.listed && p !== pack && p.category === pack.category).slice(0, 6);
  if (!pick.length) return;
  const box = $('#related');
  box.hidden = false;
  const inner = h('div', {});
  box.replaceChildren(h('h2', { class: 'rel-title' }, 'Weitere Packs'), inner);
  renderFolders(inner, [], pick, null);
}

// ---------------------------------------------------------------- boot
$('#year').textContent = new Date().getFullYear();
try {
  await load();
} catch (error) {
  $('#sheet').replaceChildren(h('p', { class: 'empty-big' }, 'Katalog nicht geladen'));
  throw error;
}
applySettings(S);
route = parseRoute();
readUrl();
const ok = setupRoute();
if (ok) {
  if (route.type === 'home') renderTabs();
  renderControls();
  update({ animate: false });
  if (!reduced.matches && route.type === 'home') {
    gsap.to('.hero-bar', {
      yPercent: -40, autoAlpha: 0, ease: 'none',
      scrollTrigger: { trigger: '#hero', start: '35% top', end: 'bottom top', scrub: 0.6 },
    });
  }

  if (route.type === 'home' && S.intro.style !== 'none') startIntro();
  const initial = hashSlug();
  if (initial && data.motifs.some(m => m.slug === initial)) openViewer(initial, null, { push: false });
}

async function startIntro() {
  let mod;
  const style = S.intro.style;
  const engine = ['panorama', 'filmreveal'].includes(style) ? 'collage' : style;
  try { mod = await import(`./intro-${engine}.js`); }
  catch (error) { $('#hero').hidden = true; throw error; }
  try { deckApi = mod.intro({
    hero: $('#hero'), deck: $('#deck'), counter: $('#hero-count'), shuffleButton: $('#shuffle'),
    motifs: motifsOfTab(state.cat),
    reduced, onOpen: (slug, el) => openViewer(slug, el), speed: S.intro.speed, switchSpeed: S.intro.switchSpeed, style,
  }); } catch (error) { $('#hero').hidden = true; throw error; }  // never leave an empty hero
}
