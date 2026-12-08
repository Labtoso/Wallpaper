import { intro } from './intro.js';
import { ASPECTS, FORMATS, targetSize, bestVariant, layout, outputFormat, isPassthrough, render, save, saveUrl, zip } from './export.js';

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
  el.append(...children.flat().filter(c => c != null && c !== false));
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
const canTransition = () => 'startViewTransition' in document && !reduced.matches;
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
const state = { pack: '', q: '', format: 'all', color: 'all', sort: 'pack' };
let data = { packs: [], motifs: [] };
let list = [];
const els = new Map();

function readUrl() {
  const p = new URLSearchParams(location.search);
  state.pack = p.get('pack') || '';
  state.q = p.get('q') || '';
  state.format = ['desktop', 'mobile'].includes(p.get('format')) ? p.get('format') : 'all';
  state.color = FAMILIES[p.get('farbe')] ? p.get('farbe') : 'all';
  state.sort = ['name', 'res', 'color'].includes(p.get('sort')) ? p.get('sort') : 'pack';
}
function writeUrl() {
  const p = new URLSearchParams();
  if (state.pack) p.set('pack', state.pack);
  if (state.q) p.set('q', state.q);
  if (state.format !== 'all') p.set('format', state.format);
  if (state.color !== 'all') p.set('farbe', state.color);
  if (state.sort !== 'pack') p.set('sort', state.sort);
  const qs = p.toString();
  history.replaceState(history.state, '', (qs ? '?' + qs : location.pathname) + location.hash);
}

// ---------------------------------------------------------------- data
async function load() {
  const res = await fetch('manifest.json', { cache: 'no-cache' });
  if (!res.ok) throw new Error('manifest.json fehlt');
  const raw = await res.json();
  const packBySlug = new Map(raw.packs.map(p => [p.slug, p]));
  raw.motifs.forEach((m, i) => {
    m.no = i + 1;
    m.packInfo = packBySlug.get(m.pack);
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
  raw.packs.forEach(p => {
    p.cover = raw.motifs.find(m => m.pack === p.slug && m.wide)?.wide || raw.motifs.find(m => m.pack === p.slug)?.primary;
  });
  data = raw;
}

function filtered() {
  const tokens = norm(state.q).split(/\s+/).filter(Boolean);
  let out = data.motifs.filter(m =>
    (!state.pack || m.pack === state.pack) &&
    (state.format === 'all' || (state.format === 'desktop' ? m.wide : m.tall)) &&
    (state.color === 'all' || m.variants.some(v => v.family === state.color)) &&
    tokens.every(t => m.searchText.includes(t)));
  const by = {
    name: (a, b) => a.title.localeCompare(b.title, 'de', { numeric: true }),
    res: (a, b) => b.primary.width * b.primary.height - a.primary.width * a.primary.height,
    color: (a, b) => hue(shown(a).color) - hue(shown(b).color),
  }[state.sort];
  if (by) out = [...out].sort(by);
  return out;
}
const shown = m => (state.format === 'mobile' ? m.tall : state.format === 'desktop' ? m.wide : null) || m.primary;

// ---------------------------------------------------------------- pack tabs (home)
let deckApi = null;
function renderTabs() {
  const tabs = $('#tabs');
  const squiggle = $('#squiggle');
  const rows = [{ slug: '', name: 'Alle', count: data.motifs.length }, ...data.packs];
  tabs.replaceChildren(squiggle, ...rows.map(p => h('button', {
    type: 'button', class: 'tab', 'data-pack': p.slug, 'aria-pressed': String(state.pack === p.slug),
    onclick: () => setPack(p.slug),
  }, p.name, h('sup', {}, String(p.count)))));
  requestAnimationFrame(() => moveSquiggle(false));
}

function moveSquiggle(draw = true) {
  const active = $(`#tabs .tab[aria-pressed="true"]`);
  const sq = $('#squiggle');
  if (!active) return;
  const name = active.firstChild;
  const range = document.createRange();
  range.selectNodeContents(name);
  const w = range.getBoundingClientRect().width || active.offsetWidth;
  sq.style.width = `${w}px`;
  sq.setAttribute('viewBox', `0 0 ${Math.max(10, w)} 12`);
  const waves = Math.max(2, Math.round(w / 38));
  let d = 'M2 7';
  for (let k = 0; k < waves; k++) {
    const x0 = 2 + (k * (w - 4)) / waves, x1 = 2 + ((k + 1) * (w - 4)) / waves, xm = (x0 + x1) / 2;
    d += ` Q ${xm - (x1 - x0) / 4} ${k % 2 ? 11 : 2}, ${xm} 7 T ${x1} 7`;
  }
  sq.querySelector('path').setAttribute('d', d);
  sq.style.transform = `translateX(${active.offsetLeft}px)`;
  if (draw && !reduced.matches) { sq.classList.remove('draw'); void sq.getBoundingClientRect(); sq.classList.add('draw'); }
  active.scrollIntoView({ block: 'nearest', inline: 'nearest', behavior: reduced.matches ? 'auto' : 'smooth' });
}
addEventListener('resize', () => moveSquiggle(false));

function setPack(slug) {
  if (state.pack === slug) return;
  state.pack = slug;
  document.querySelectorAll('#tabs .tab').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.pack === slug)));
  moveSquiggle();
  deckApi?.show(slug ? data.motifs.filter(m => m.pack === slug) : data.motifs);
  update();
}

// ---------------------------------------------------------------- controls
function renderControls() {
  const fams = Object.keys(FAMILIES).filter(f => data.motifs.some(m => m.variants.some(v => v.family === f)));
  $('#f-color').replaceChildren(
    h('button', { type: 'button', class: 'swatch swatch-all', 'data-v': 'all', 'aria-label': 'Alle Farben' }, 'Alle'),
    ...fams.map(f => h('button', { type: 'button', class: 'swatch', 'data-v': f, '--c': FAMILIES[f].c, title: FAMILIES[f].label, 'aria-label': FAMILIES[f].label })));
  for (const [id, key] of [['#f-format', 'format'], ['#f-color', 'color'], ['#f-sort', 'sort']]) {
    $(id).addEventListener('click', e => {
      const b = e.target.closest('button[data-v]');
      if (!b) return;
      state[key] = b.dataset.v === state[key] && key === 'color' ? 'all' : b.dataset.v;
      update();
    });
  }
  const q = $('#q');
  q.value = state.q;
  let t;
  q.addEventListener('input', () => { clearTimeout(t); t = setTimeout(() => { state.q = q.value.trim(); update(); }, 120); });
  q.addEventListener('keydown', e => { if (e.key === 'Escape') { q.value = ''; state.q = ''; update(); q.blur(); } });
  $('#reset').addEventListener('click', () => {
    Object.assign(state, { pack: '', q: '', format: 'all', color: 'all', sort: 'pack' });
    q.value = ''; if (state.pack) setPack(''); else update();
  });
  $('#pack-zip').addEventListener('click', () => openPackDialog(data.packs.find(p => p.slug === state.pack)));
}

function syncControls() {
  for (const [id, key] of [['#f-format', 'format'], ['#f-color', 'color'], ['#f-sort', 'sort']]) {
    $(id).querySelectorAll('button').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.v === state[key])));
  }
  const pack = data.packs.find(p => p.slug === state.pack);
  const zipBtn = $('#pack-zip');
  zipBtn.hidden = !pack;
  if (pack) zipBtn.textContent = `Pack laden · ${bytes(pack.zipBytes)}`;
  $('#count').innerHTML = list.length === data.motifs.length ? `${list.length} Motive` : `${list.length} <b>von ${data.motifs.length}</b>`;
}

// ---------------------------------------------------------------- contact sheet
const io = new IntersectionObserver(entries => {
  let k = 0;
  for (const e of entries) {
    if (!e.isIntersecting) continue;
    e.target.style.setProperty('--d', String(Math.min(k++, 10) * 55));
    e.target.classList.add('in');
    io.unobserve(e.target);
  }
}, { rootMargin: '0px 0px -6% 0px' });

function frameFor(m) {
  let el = els.get(m.slug);
  if (!el) {
    const img = h('img', { alt: m.alt, loading: 'lazy', decoding: 'async', draggable: 'false' });
    img.addEventListener('load', () => img.classList.add('ok'));
    img.addEventListener('error', () => img.classList.add('ok'));
    el = h('a', { class: 'frame', href: `#${m.slug}`, 'data-slug': m.slug },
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
    els.set(m.slug, el);
    io.observe(el);
  }
  const v = shown(m);
  el.style.setProperty('--ar', (v.width / v.height).toFixed(4));
  el.style.setProperty('--c', v.average);
  const img = el.querySelector('img');
  if (img.getAttribute('src') !== v.thumb) { img.classList.remove('ok'); img.src = v.thumb; }
  el.querySelector('.cap-r').textContent = dims(v.width, v.height);
  return el;
}

function renderSheet() {
  const sheet = $('#sheet');
  const nodes = list.map(frameFor);
  sheet.replaceChildren(...nodes);
  $('#empty').hidden = list.length > 0;
}

function update({ animate = true } = {}) {
  list = filtered();
  writeUrl();
  const apply = () => { renderSheet(); syncControls(); };
  if (animate && canTransition() && list.length <= 120 && document.visibilityState === 'visible') {
    const visible = [...$('#sheet').children].filter(el => el.classList.contains('in'));
    const names = new Set([...visible, ...list.map(m => els.get(m.slug)).filter(el => el?.classList.contains('in'))]);
    names.forEach(el => { el.style.viewTransitionName = `f-${el.dataset.slug}`; });
    const t = document.startViewTransition(apply);
    t.finished.finally(() => names.forEach(el => { el.style.viewTransitionName = ''; }));
  } else apply();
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

    const pickAspect = id => {
      opts.size = id; opts.focus = { x: 0.5, y: 0.5 }; opts.zoom = 1;
      const tt = targetSize(opts);
      onChange(motif && tt ? { variant: bestVariant(motif.variants, tt) } : {});
    };
    parts.push(h('div', { class: 'opt' }, h('span', { class: 'label' }, 'Format'),
      h('div', { class: 'opt-seg' }, ASPECTS.map(a => h('button', {
        type: 'button', 'aria-pressed': String(opts.size === a.id), onclick: () => pickAspect(a.id),
      }, a.label)))));

    const aspect = ASPECTS.find(a => a.id === opts.size);
    parts.push(h('div', { class: 'opt' }, h('span', { class: 'label' }, 'Auflösung'),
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
      h('span', {}, v ? 'Herunterladen' : 'Pack laden'), h('small', {}, info), h('span', { class: 'bar-fill' }));
    const hint = h('p', { class: 'hint' },
      v && t && opts.mode === 'fill' ? 'Ausschnitt im Bild ziehen oder antippen, mit Regler, Mausrad oder zwei Fingern vergrößern.' :
      v && t && opts.mode === 'fit' ? 'Ränder werden in der Bildfarbe gefüllt.' :
      !v && !passthrough ? 'Wird im Browser erzeugt, je Motiv die passende Datei.' : '');
    parts.push(go, hint);

    if (onPack && motif) {
      const p = motif.packInfo;
      parts.push(h('div', { class: 'sub' },
        h('span', { class: 'label' }, `Pack · ${p.name}`),
        h('button', { type: 'button', class: 'link-btn', style: { alignSelf: 'flex-start' }, onclick: () => onPack(p) },
          `${p.count} Motive · Optionen`)));
    }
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
  const progress = p => button.style.setProperty('--p', Math.max(0, Math.min(1, p)).toFixed(3));
  try { await job(progress, text => { hint.textContent = text; }); }
  catch (error) { hint.textContent = error.message || 'Download fehlgeschlagen.'; hint.classList.add('err'); }
  finally { button.classList.remove('busy'); button.disabled = false; button.style.removeProperty('--p'); }
}

// ---------------------------------------------------------------- viewer
const viewer = $('#viewer');
const vImg = $('#v-img');
const view = { motif: null, variant: null, from: null, pushed: false, panel: null };

function viewList() { return list.length && list.some(m => m.slug === view.motif?.slug) ? list : data.motifs; }

function openViewer(slug, fromEl, { push = true } = {}) {
  const m = data.motifs.find(x => x.slug === slug);
  if (!m) return;
  const show = () => {
    showMotif(m, shown(m));
    if (!viewer.open) viewer.showModal();
    document.documentElement.style.overflow = 'hidden';
  };
  if (push) { history.pushState({ viewer: true }, '', location.pathname + location.search + '#' + slug); view.pushed = true; }
  const thumb = fromEl?.querySelector('img');
  if (thumb && canTransition() && !viewer.open) {
    vImg.src = thumb.currentSrc || thumb.src;
    thumb.style.viewTransitionName = 'hero';
    const t = document.startViewTransition(() => {
      thumb.style.viewTransitionName = '';
      vImg.style.viewTransitionName = 'hero';
      show();
    });
    t.finished.finally(() => { vImg.style.viewTransitionName = ''; });
  } else show();
}

function showMotif(m, variant, dir = 0) {
  const same = view.motif === m;
  view.motif = m;
  view.variant = variant || bestVariant(m.variants, targetSize(opts));
  if (!same) { opts.focus = { x: 0.5, y: 0.5 }; opts.zoom = 1; }
  const v = view.variant;
  const all = viewList();
  const i = all.indexOf(m);
  $('#v-index').textContent = `${i + 1} von ${all.length}`;
  $('#v-title').textContent = m.title;
  const packBtn = $('#v-pack');
  packBtn.textContent = m.packInfo.name;
  packBtn.onclick = () => { closeViewer(); setPack(m.pack); $('#controls').scrollIntoView({ behavior: reduced.matches ? 'auto' : 'smooth' }); };
  $('#v-specs').replaceChildren(...[
    ['Auflösung', `${dims(v.width, v.height)} px`],
    ['Seiten', ratio(v.width, v.height)],
    ['Datei', `${v.format.toUpperCase()} · ${bytes(v.bytes)}`],
    ['Farbe', [h('span', { class: 'chip', '--c': v.color }), v.color.toUpperCase()]],
    m.author ? ['Urheber', m.url ? h('a', { href: m.url, target: '_blank', rel: 'noopener' }, m.author) : m.author] : null,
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
  // warm up neighbours
  for (const k of [1, -1]) { const n = all[(i + k + all.length) % all.length]; if (n) new Image().src = shown(n).preview; }
}

let imgToken = 0;
function setImage(v, dir) {
  const token = ++imgToken;
  $('#crop').hidden = true;
  const swap = () => {
    if (token !== imgToken) return;
    vImg.classList.remove('out-l', 'out-r');
    vImg.alt = view.motif.alt;
    const low = new Image(); low.src = v.thumb;
    const full = new Image(); full.src = v.preview;
    const showLow = () => { if (token === imgToken && !full.complete) { vImg.src = v.thumb; vImg.classList.add('loading'); } };
    low.decode().then(showLow, () => {});
    full.decode().then(() => {
      if (token !== imgToken) return;
      vImg.src = v.preview; vImg.classList.remove('loading');
      requestAnimationFrame(placeCrop);
    }, () => { vImg.classList.remove('loading'); });
  };
  if (dir && !reduced.matches) {
    vImg.classList.add(dir > 0 ? 'out-l' : 'out-r');
    setTimeout(swap, 180);
  } else swap();
}

function step(dir) {
  const all = viewList();
  if (all.length < 2) return;
  const i = all.indexOf(view.motif);
  const next = all[(i + dir + all.length) % all.length];
  history.replaceState(history.state, '', location.pathname + location.search + '#' + next.slug);
  showMotif(next, null, dir);
}

function closeViewer({ fromHistory = false } = {}) {
  if (!viewer.open) return;
  const pushed = view.pushed;
  view.pushed = false;
  const target = els.get(view.motif?.slug)?.querySelector('.frame-img img');
  const done = () => { viewer.close(); document.documentElement.style.overflow = ''; };
  if (target && canTransition() && target.getBoundingClientRect().bottom > 0 && target.getBoundingClientRect().top < innerHeight) {
    vImg.style.viewTransitionName = 'hero';
    const t = document.startViewTransition(() => { vImg.style.viewTransitionName = ''; target.style.viewTransitionName = 'hero'; done(); });
    t.finished.finally(() => { target.style.viewTransitionName = ''; });
  } else done();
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
  const slug = decodeURIComponent(location.hash.slice(1));
  if (!slug && viewer.open) closeViewer({ fromHistory: true });
  else if (slug && data.motifs.some(m => m.slug === slug)) {
    if (viewer.open) showMotif(data.motifs.find(m => m.slug === slug));
    else openViewer(slug, els.get(slug), { push: false });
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
  if (!viewer.open || !v || !t || opts.mode === 'fit' || !vImg.naturalWidth) { crop.hidden = true; $('#stage').classList.remove('cropping'); return; }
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
    Object.assign(box.style, { left: `${src.x * k}px`, top: `${src.y * k}px`, width: `${src.w * k}px`, height: `${src.h * k}px` });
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
      if (isPassthrough(opts)) {
        saveUrl(pack.zip, `${pack.slug}.zip`);
        say('Download startet …'); progress(1);
        return;
      }
      const t = targetSize(opts);
      const motifs = data.motifs.filter(m => m.pack === pack.slug);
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
    meta.content = dark ? '#0f0f0d' : '#f1eee7';
  };
  sync();
  btn.addEventListener('click', () => {
    const next = document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark';
    const apply = () => { document.documentElement.dataset.theme = next; sync(); };
    try { localStorage.setItem('theme', next); } catch { /* private mode */ }
    if (canTransition()) {
      document.documentElement.classList.add('theme-switching');
      document.startViewTransition(apply).finished.finally(() => document.documentElement.classList.remove('theme-switching'));
    } else apply();
  });
})();

// ---------------------------------------------------------------- boot
$('#year').textContent = new Date().getFullYear();
readUrl();
try {
  await load();
} catch (error) {
  $('#sheet').replaceChildren(h('p', { class: 'empty-big' }, 'Katalog nicht geladen'));
  throw error;
}
renderTabs();
renderControls();
update({ animate: false });
const totalFiles = data.motifs.reduce((n, m) => n + m.variants.length, 0);
$('#stats').textContent = `${data.packs.length} Packs · ${data.motifs.length} Motive · ${totalFiles} Dateien`;
deckApi = intro({
  hero: $('#hero'), deck: $('#deck'), counter: $('#hero-count'), shuffleButton: $('#shuffle'),
  motifs: state.pack ? data.motifs.filter(m => m.pack === state.pack) : data.motifs,
  reduced, onOpen: (slug, el) => openViewer(slug, el),
});
const initial = decodeURIComponent(location.hash.slice(1));
if (initial && data.motifs.some(m => m.slug === initial)) openViewer(initial, null, { push: false });
