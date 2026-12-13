// Admin panel at /admin. Not linked anywhere, noindex, and useless without a
// GitHub token of the admin account: every write goes through the GitHub API
// with that token, GitHub itself enforces the permissions.
import {
  REPO, ADMIN, CONTENT_FILE, IMAGE, SCHEMA, PACK_FIELDS, NAME_SCHEMES,
  baseName, slugify, humanTitle, safeName, applyScheme, applyTitle, numberDuplicates, getPath, setPath, resolveSettings,
  normalizeContent, categoryTree, newId, summarize,
} from '../shared.js';
import { GitHub, GitHubError, retryableUpload, vault, TOKEN_URL, fileBase64 } from './github.js';
import { THEMES, palette } from '../palette.js';

if (window.top !== window.self) { document.documentElement.textContent = ''; throw new Error('Eingebettet nicht erlaubt'); }

// ---------------------------------------------------------------- helpers
const $ = (sel, root = document) => root.querySelector(sel);
function h(tag, attrs = {}, ...children) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v == null || v === false) continue;
    if (k === 'class') el.className = v;
    else if (k === 'style') Object.assign(el.style, v);
    else if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else if (k.startsWith('--')) el.style.setProperty(k, v);
    else if (k === 'value' || k === 'checked' || k === 'selected') el[k] = v;
    else el.setAttribute(k, v === true ? '' : v);
  }
  el.append(...children.flat(Infinity).filter(c => c != null && c !== false));
  return el;
}
const bytes = n => n >= 1e9 ? (n / 1e9).toFixed(2) + ' GB' : n >= 1e6 ? (n / 1e6).toFixed(1) + ' MB' : Math.max(1, Math.round(n / 1e3)) + ' KB';
const today = () => new Date().toISOString().slice(0, 10);
const clone = o => JSON.parse(JSON.stringify(o));
const ROOT_PACK = 'Sammlung';
const packLabel = folder => folder || ROOT_PACK;
const MB = 1024 * 1024;
const LIMIT = 100 * MB;      // GitHub rejects files above 100 MB
const SITE = location.origin;

document.documentElement.dataset.theme = (() => { try { return localStorage.getItem('theme') || 'dark'; } catch { return 'dark'; } })();
const app = $('#app');

// ---------------------------------------------------------------- state
let gh = null;
let me = null;
let base = null;      // { head, tree, content }
let draft = null;     // content being edited
let vfs = null;       // Map path → { sha?, size, file?, url?, text? }  files under assets/
let texts = null;     // Map path → string (sources.json edits)
let log = null;       // { list: [], settings: Set, packs: Map }
let manifest = null;
let thumbs = new Map(); // 'assets/…' → { thumb, title, slug }
let view = 'home';
let packFocus = null;
let upload = null;
let previewTimer = null;

function freshLog() { return { list: [], settings: new Set(), packs: new Map(), cats: new Set() }; }
const note = change => { log.list.push(change); renderBar(); };
const notePack = (folder, key) => {
  if (!log.packs.has(folder)) log.packs.set(folder, new Set());
  log.packs.get(folder).add(key);
  renderBar();
};
function changes() {
  const out = [...log.list];
  for (const [folder, keys] of log.packs) if (!out.some(c => c.type === 'pack-add' && c.folder === folder)) out.push({ type: 'pack-edit', pack: packLabel(folder), keys: [...keys] });
  for (const name of log.cats) out.push({ type: 'category-edit', name });
  if (log.settings.size) out.push({ type: 'settings', keys: [...log.settings] });
  return out;
}
const dirty = () => changes().length > 0;

// ---------------------------------------------------------------- login
async function boot() {
  const token = vault.session() || (vault.has() ? await vault.open() : null);
  if (token) {
    app.replaceChildren(h('div', { class: 'login' }, h('p', { class: 'muted' }, 'Prüfe Zugang bei GitHub …')));
    try { await signIn(token, {}); return; }
    catch (e) {
      vault.clear();
      return loginView(e instanceof GitHubError && e.status === 401 ? 'Der gemerkte Token ist abgelaufen oder wurde widerrufen. Bitte einen neuen einfügen.' : e.message);
    }
  }
  loginView();
}

function loginView(error = '') {
  const tokenIn = h('input', { type: 'password', class: 'in', placeholder: 'github_pat_…', autocomplete: 'off', spellcheck: 'false' });
  const remember = h('input', { type: 'checkbox', checked: true });
  const msg = h('p', { class: 'login-msg' + (error ? ' err' : '') }, error);
  const busy = async (btn, job) => {
    btn.disabled = true; msg.className = 'login-msg'; msg.textContent = 'Prüfe Zugang bei GitHub …';
    try { await job(); } catch (e) { msg.className = 'login-msg err'; msg.textContent = e.message; btn.disabled = false; }
  };
  const go = h('button', { class: 'btn btn-main', type: 'button', onclick: () => busy(go, async () => {
    const token = tokenIn.value.trim();
    if (!/^(github_pat_|ghp_|gho_)[A-Za-z0-9_]{20,}$/.test(token)) throw new Error('Das sieht nicht wie ein GitHub-Token aus.');
    await signIn(token, { remember: remember.checked });
  }) }, 'Anmelden');
  tokenIn.addEventListener('keydown', e => { if (e.key === 'Enter') go.click(); });

  app.replaceChildren(h('div', { class: 'login' },
    h('div', { class: 'login-card' },
      h('p', { class: 'login-kicker' }, 'Labtoso Wallpaper'),
      h('h1', {}, 'Verwaltung'),
      h('div', { class: 'login-step' },
        h('p', { class: 'step-n' }, '1'),
        h('div', {},
          h('p', {}, 'Mit deinem GitHub-Konto einen Zugangsschlüssel erzeugen. Name, Ablauf und Rechte sind schon ausgefüllt.'),
          h('p', { class: 'hint' }, 'Bei „Repository access“ „Only select repositories“ und ', h('b', {}, `${REPO.owner}/${REPO.name}`), ' wählen, dann „Generate token“.'),
          h('a', { class: 'btn btn-gh', href: TOKEN_URL, target: '_blank', rel: 'noopener noreferrer' }, ghIcon(), 'Bei GitHub erzeugen'))),
      h('div', { class: 'login-step' },
        h('p', { class: 'step-n' }, '2'),
        h('div', { class: 'grow' },
          h('label', { class: 'f' }, h('span', { class: 'f-l' }, 'Token einfügen'), tokenIn),
          h('label', { class: 'chk' }, remember, h('span', {}, 'Auf diesem Gerät merken (verschlüsselt)')),
          go)),
      msg,
      h('p', { class: 'login-foot' }, `Nur das GitHub-Konto ${ADMIN.login} kommt hinein. Der Token bleibt in diesem Browser und geht nur an api.github.com.`))));
  tokenIn.focus();
}

function ghIcon() {
  const s = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  s.setAttribute('viewBox', '0 0 16 16'); s.setAttribute('aria-hidden', 'true'); s.classList.add('gh-i');
  s.innerHTML = '<path fill="currentColor" d="M8 0C3.58 0 0 3.58 0 8c0 3.54 2.29 6.53 5.47 7.59.4.07.55-.17.55-.38 0-.19-.01-.82-.01-1.49-2.01.37-2.53-.49-2.69-.94-.09-.23-.48-.94-.82-1.13-.28-.15-.68-.52-.01-.53.63-.01 1.08.58 1.23.82.72 1.21 1.87.87 2.33.66.07-.52.28-.87.51-1.07-1.78-.2-3.64-.89-3.64-3.95 0-.87.31-1.59.82-2.15-.08-.2-.36-1.02.08-2.12 0 0 .67-.21 2.2.82.64-.18 1.32-.27 2-.27.68 0 1.36.09 2 .27 1.53-1.04 2.2-.82 2.2-.82.44 1.1.16 1.92.08 2.12.51.56.82 1.27.82 2.15 0 3.07-1.87 3.75-3.65 3.95.29.25.54.73.54 1.48 0 1.07-.01 1.93-.01 2.2 0 .21.15.46.55.38A8.013 8.013 0 0016 8c0-4.42-3.58-8-8-8z"/>';
  return s;
}

async function signIn(token, { remember = false }) {
  const client = new GitHub(token);
  const { user } = await client.verify();
  gh = client; me = user;
  if (remember) await vault.save(token);
  vault.setSession(token);
  await loadAll();
  startIdle();
  render();
}

function signOut(reason = '', forget = true) {
  if (forget) vault.clear(); else sessionStorage.removeItem('wp-admin-token');
  gh = null; me = null; base = null;
  loginView(reason);
}

// Lock after 30 minutes without input.
let idleTimer = null;
function startIdle() {
  const reset = () => { clearTimeout(idleTimer); idleTimer = setTimeout(() => { if (vault.has()) return; if (!dirty()) signOut('Nach 30 Minuten ohne Eingabe abgemeldet.', false); else reset(); }, 30 * 60 * 1000); };
  for (const ev of ['pointerdown', 'keydown']) addEventListener(ev, reset, { passive: true });
  reset();
}

addEventListener('beforeunload', e => { if (base && dirty()) { e.preventDefault(); e.returnValue = ''; } });

// ---------------------------------------------------------------- data
async function loadAll() {
  const head = await gh.head();
  const tree = await gh.tree(head.sha);
  const text = await gh.readText(CONTENT_FILE);
  let content;
  try { content = normalizeContent(text ? JSON.parse(text) : null); }
  catch { throw new Error(`${CONTENT_FILE} ist kein gültiges JSON.`); }
  base = { head, tree, content };
  draft = clone(content);
  vfs = new Map(tree.filter(e => e.path.startsWith('assets/')).map(e => [e.path, { sha: e.sha, size: e.size }]));
  texts = new Map();
  log = freshLog();
  upload = null;
  try {
    manifest = await fetch(`/manifest.json?t=${Date.now()}`, { cache: 'no-store' }).then(r => (r.ok ? r.json() : null));
  } catch { manifest = null; }
  thumbs = new Map();
  for (const m of manifest?.motifs || []) for (const v of m.variants) thumbs.set(decodeURIComponent(v.src), { thumb: '/' + v.thumb, title: m.title, slug: m.slug, w: v.width, h: v.height });
}

// Packs as they will be after publishing.
function packs() {
  const map = new Map();
  for (const [path, f] of vfs) {
    const rel = path.slice('assets/'.length);
    const parts = rel.split('/');
    if (parts.some(p => p.startsWith('.'))) continue;
    const folder = parts.length > 1 ? parts[0] : '';
    if (!map.has(folder)) map.set(folder, { folder, files: [] });
    if (IMAGE.test(rel)) map.get(folder).files.push({ path, rel, name: parts.at(-1), ...f });
  }
  for (const folder of Object.keys(draft.packs)) if (!map.has(folder) && folder) map.set(folder, { folder, files: [] });
  const list = [...map.values()].filter(p => p.files.length || draft.packs[p.folder]);
  for (const p of list) {
    p.meta = draft.packs[p.folder] || {};
    p.name = p.meta.title || packLabel(p.folder);
    p.slug = slugify(p.name);
    const paths = new Set(p.files.map(f => f.path));
    p.files = p.files.filter(f => !(/-thumb(?=\.[^.]+$)/i.test(f.path) && paths.has(f.path.replace(/-thumb(?=\.[^.]+$)/i, '-full'))));
    const groups = new Map();
    for (const f of p.files) {
      const dir = f.path.slice(0, f.path.lastIndexOf('/'));
      const key = `${dir}/${baseName(f.name).toLowerCase()}`;
      if (!groups.has(key)) groups.set(key, { key, files: [] });
      groups.get(key).files.push(f);
    }
    let pending = {};
    const srcPath = p.folder ? `assets/${p.folder}/sources.json` : 'assets/sources.json';
    if (texts?.has(srcPath)) { try { pending = JSON.parse(texts.get(srcPath)); } catch { pending = {}; } }
    p.motifs = [...groups.values()].map(g => {
      const known = g.files.map(f => thumbs.get(f.path)).find(Boolean);
      const fresh = g.files.find(f => f.url);
      const inPack = g.files.map(f => (p.folder ? f.rel.slice(p.folder.length + 1) : f.rel));
      const hidden = Boolean(p.meta.hiddenFiles?.length) && inPack.every(k => p.meta.hiddenFiles.includes(k));
      const own = pending[inPack[0]]?.title;
      return { ...g, hidden, own: Boolean(own), title: own || g.title || known?.title || humanTitle(baseName(g.files[0].name), p.name), thumb: fresh?.url || known?.thumb || '', staged: Boolean(fresh) };
    });
    p.bytes = p.files.reduce((n, f) => n + (f.size || 0), 0);
  }
  return list.sort((a, b) => (a.meta.order ?? 0) - (b.meta.order ?? 0) || a.name.localeCompare(b.name, 'de'));
}

function tree() { return categoryTree(draft.categories); }
function catOptions(withNone = true) {
  const out = withNone ? [['', 'Ohne Ordner (Startseite)']] : [];
  const walk = (list, depth) => list.forEach(c => { out.push([c.id, `${'— '.repeat(depth)}${c.name}`]); walk(c.children, depth + 1); });
  walk(tree().roots, 0);
  return out;
}
const catName = id => { const c = tree().byId.get(id); return c ? c.trail.map(t => t.name).join(' › ') : ''; };

// ---------------------------------------------------------------- form bits
const field = (label, control, hint) => h('label', { class: 'f' }, h('span', { class: 'f-l' }, label), control, hint ? h('span', { class: 'f-h' }, hint) : null);
const input = (value, onInput, attrs = {}) => h('input', { class: 'in', value: value ?? '', oninput: e => onInput(e.target.value), ...attrs });
const area = (value, onInput, attrs = {}) => h('textarea', { class: 'in', rows: 3, oninput: e => onInput(e.target.value), ...attrs }, value ?? '');
function select(options, value, onChange, attrs = {}) {
  return h('select', { class: 'in', onchange: e => onChange(e.target.value), ...attrs },
    options.map(([v, l]) => h('option', { value: v, selected: v === value }, l)));
}
function toggle(value, onChange, label) {
  return h('label', { class: 'tg' }, h('input', { type: 'checkbox', checked: Boolean(value), onchange: e => onChange(e.target.checked) }), h('span', { class: 'tg-ui', 'aria-hidden': 'true' }), h('span', {}, label));
}
function choiceCards(options, value, onChange) {
  const wrap = h('div', { class: 'choices', role: 'radiogroup' });
  const draw = v => wrap.replaceChildren(...options.map(([val, label, desc]) => h('button', {
    type: 'button', class: 'choice', role: 'radio', 'aria-checked': String(val === v),
    onclick: () => { onChange(val); draw(val); },
  }, h('span', { class: `choice-ill ill-${val || 'auto'}`, 'aria-hidden': 'true' }, h('i'), h('i'), h('i'), h('i')), h('b', {}, label), desc ? h('small', {}, desc) : null)));
  draw(value);
  return wrap;
}
// ---------------------------------------------------------------- colour picker
// Own picker instead of <input type=color>: that one looks and works differently
// on every phone. Saturation/brightness field plus hue bar, driven by pointer
// events (finger, pen, mouse) and arrow keys.
const hsvToHex = (hh, ss, vv) => {
  const f = n => { const k = (n + hh / 60) % 6; return vv - vv * ss * Math.max(0, Math.min(k, 4 - k, 1)); };
  return '#' + [f(5), f(3), f(1)].map(x => Math.round(x * 255).toString(16).padStart(2, '0')).join('');
};
function hexToHsv(hex) {
  const n = parseInt(hex.slice(1), 16);
  const [r, g, b] = [(n >> 16) & 255, (n >> 8) & 255, n & 255].map(x => x / 255);
  const max = Math.max(r, g, b), d = max - Math.min(r, g, b);
  let hh = 0;
  if (d) hh = max === r ? ((g - b) / d) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
  return [(hh * 60 + 360) % 360, max ? d / max : 0, max];
}
const HEX = /^#?[0-9a-f]{6}$/i;

function colorPicker(value, onChange) {
  let [hu, sa, va] = hexToHsv(HEX.test(value || '') ? value : '#4f8a8b');
  let frame = 0;
  const svThumb = h('span', { class: 'cp-thumb', role: 'slider', tabindex: 0, 'aria-label': 'Sättigung und Helligkeit' });
  const sv = h('div', { class: 'cp-sv' }, svThumb);
  const hueThumb = h('span', { class: 'cp-thumb', role: 'slider', tabindex: 0, 'aria-label': 'Farbton', 'aria-valuemin': 0, 'aria-valuemax': 360 });
  const hue = h('div', { class: 'cp-hue' }, hueThumb);
  const chip = h('span', { class: 'cp-chip', 'aria-hidden': 'true' });
  const hex = h('input', { class: 'in in-hex', maxlength: 7, spellcheck: 'false', autocomplete: 'off', 'aria-label': 'Hex-Code' });
  const current = () => hsvToHex(hu, sa, va);
  const draw = (typing = false) => {
    const c = current();
    sv.style.setProperty('--h', hu);
    svThumb.style.left = `${sa * 100}%`; svThumb.style.top = `${(1 - va) * 100}%`;
    svThumb.style.background = c;
    hueThumb.style.left = `${(hu / 360) * 100}%`;
    hueThumb.style.background = hsvToHex(hu, 1, 1);
    hueThumb.setAttribute('aria-valuenow', Math.round(hu));
    svThumb.setAttribute('aria-valuetext', c);
    chip.style.background = c;
    if (!typing) hex.value = c;
  };
  const emit = () => { cancelAnimationFrame(frame); frame = requestAnimationFrame(() => onChange(current())); };
  const drag = (el, move) => {
    el.addEventListener('pointerdown', e => {
      if (e.button > 0) return;
      e.preventDefault();
      el.setPointerCapture(e.pointerId);
      const at = ev => { const r = el.getBoundingClientRect(); move(Math.min(1, Math.max(0, (ev.clientX - r.left) / r.width)), Math.min(1, Math.max(0, (ev.clientY - r.top) / r.height))); draw(); emit(); };
      at(e);
      const up = () => { el.removeEventListener('pointermove', at); el.removeEventListener('pointerup', up); el.removeEventListener('pointercancel', up); };
      el.addEventListener('pointermove', at);
      el.addEventListener('pointerup', up);
      el.addEventListener('pointercancel', up);
      el.querySelector('.cp-thumb').focus({ preventScroll: true });
    });
  };
  drag(sv, (x, y) => { sa = x; va = 1 - y; });
  drag(hue, x => { hu = Math.min(359.9, x * 360); });
  const keys = (el, fn) => el.addEventListener('keydown', e => {
    const step = e.shiftKey ? 10 : 1;
    const d = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, step], ArrowDown: [0, -step] }[e.key];
    if (!d) return;
    e.preventDefault(); fn(...d); draw(); emit();
  });
  keys(svThumb, (dx, dy) => { sa = Math.min(1, Math.max(0, sa + dx / 100)); va = Math.min(1, Math.max(0, va + dy / 100)); });
  keys(hueThumb, (dx, dy) => { hu = (hu + dx + dy + 360) % 360; });
  hex.addEventListener('input', () => {
    const v = hex.value.trim();
    if (!HEX.test(v)) return;
    [hu, sa, va] = hexToHsv(v.startsWith('#') ? v : '#' + v);
    draw(true); emit();
  });
  hex.addEventListener('blur', () => draw());
  draw();
  const el = h('div', { class: 'cp' }, sv, hue, h('div', { class: 'cp-row' }, chip, hex));
  el.set = v => { if (HEX.test(v || '')) { [hu, sa, va] = hexToHsv(v); draw(); } };
  return el;
}

// Accent for a pack or folder: empty = colour of the theme.
function colorField(value, onChange, allowEmpty = false) {
  let cur = value || '';
  const swatch = h('button', { type: 'button', class: 'cf-swatch', 'aria-expanded': 'false', title: 'Farbe wählen' });
  const label = h('span', { class: 'mono' });
  const picker = colorPicker(cur, v => set(v, false));
  const pop = h('div', { class: 'cf-pop', hidden: true }, picker);
  const set = (v, sync = true) => {
    cur = v;
    swatch.style.background = v || '';
    swatch.classList.toggle('cf-empty', !v);
    label.textContent = v ? v.toUpperCase() : 'Farbe vom Farbthema';
    if (sync && v) picker.set(v);
    onChange(v);
  };
  swatch.addEventListener('click', () => { pop.hidden = !pop.hidden; swatch.setAttribute('aria-expanded', String(!pop.hidden)); if (!pop.hidden && !cur) set(picker.querySelector('.in-hex').value); });
  swatch.style.background = cur;
  swatch.classList.toggle('cf-empty', !cur);
  label.textContent = cur ? cur.toUpperCase() : 'Farbe vom Farbthema';
  // the field sits inside a <label>: a click on the picker must not "press" the swatch
  return h('span', { class: 'color-f', onclick: e => { if (!e.target.closest('button, input')) e.preventDefault(); } },
    h('span', { class: 'row' }, swatch, label,
      h('span', { class: 'presets' }, THEMES.map(t => {
        const c = palette({ palette: t[0] }).dark.accent;
        return h('button', { type: 'button', class: 'preset', '--c': c, title: t[1], 'aria-label': t[1], onclick: () => set(c) });
      })),
      allowEmpty ? h('button', { type: 'button', class: 'lnk', onclick: () => { set(''); pop.hidden = true; swatch.setAttribute('aria-expanded', 'false'); } }, 'Zurücksetzen') : null),
    pop);
}

// Theme cards: each shows the page in its dark and light look.
function paletteField(f, value, custom, onPalette, onCustom) {
  let cur = value;
  let own = custom;
  const mock = design => {
    const p = palette(design);
    return h('span', { class: 'pal-mock', 'aria-hidden': 'true' }, ['dark', 'light'].map(m => h('span', {
      class: 'pal-half', '--bg': p[m].bg, '--bg2': p[m]['bg-2'], '--ink': p[m].ink, '--mute': p[m].mute, '--acc': p[m].accent,
    }, h('i', { class: 'pm-t' }), h('i', { class: 'pm-l' }), h('i', { class: 'pm-c' }), h('i', { class: 'pm-b' }))));
  };
  const grid = h('div', { class: 'pals', role: 'radiogroup', 'aria-label': f.label });
  const sw = h('div', { class: 'pal-own' });
  const draw = () => {
    grid.replaceChildren(...f.options.map(([id, name, desc]) => h('button', {
      type: 'button', class: 'choice pal', role: 'radio', 'aria-checked': String(id === cur), 'data-id': id,
      onclick: () => { cur = id; onPalette(id); draw(); },
    }, mock({ palette: id, custom: own }), h('b', {}, name), h('small', {}, desc))));
    sw.hidden = cur !== 'custom';
  };
  const picker = colorPicker(own, v => {
    own = v;
    onCustom(v);
    const card = grid.querySelector('[data-id="custom"]');
    card?.querySelector('.pal-mock').replaceWith(mock({ palette: 'custom', custom: v }));
  });
  sw.append(h('p', { class: 'f-h' }, 'Im Feld ziehen oder Hex-Code eintippen. Hintergrund und Schrift bekommen einen Hauch dieser Farbe, für Hell und Dunkel wird sie automatisch lesbar angepasst.'), picker);
  draw();
  return h('div', { class: 'f' }, h('span', { class: 'f-l' }, f.label), grid, sw);
}

function toast(text, kind = '') {
  const t = h('div', { class: `toast ${kind}` }, text);
  document.body.append(t);
  requestAnimationFrame(() => t.classList.add('in'));
  setTimeout(() => { t.classList.remove('in'); setTimeout(() => t.remove(), 400); }, 3600);
}

// ---------------------------------------------------------------- shell
// Phone only: the sections are grouped into four big tabs; a group with
// several sections shows large sub-tabs above the content.
const GROUPS = [
  ['start', 'Start', '◎', ['home', 'history']],
  ['content', 'Inhalte', '▤', ['upload', 'packs', 'folders']],
  ['site', 'Seite', '◆', ['design', 'live']],
  ['account', 'Konto', '⚿', ['security']],
];
const phoneMQ = matchMedia('(max-width: 960px)');
phoneMQ.addEventListener('change', () => render());
const lastInGroup = {};
const groupOf = id => GROUPS.find(g => g[3].includes(id));
const NAV = [
  ['home', 'Übersicht', '◎'],
  ['upload', 'Hochladen', '↑'],
  ['packs', 'Packs', '▤'],
  ['folders', 'Ordner', '▣'],
  ['design', 'Design & Seite', '◆'],
  ['live', 'Live-Seite', '◉'],
  ['history', 'Verlauf', '↺'],
  ['security', 'Sicherheit', '⚿'],
];

function render() {
  if (!base) return;
  const main = h('main', { class: 'adm-main', id: 'main' });
  app.replaceChildren(h('div', { class: 'adm-shell' },
    h('aside', { class: 'adm-nav' },
      h('a', { class: 'adm-logo', href: '/', target: '_blank', rel: 'noopener' }, h('b', {}, 'Labtoso'), h('span', {}, 'Verwaltung')),
      phoneMQ.matches
        ? h('nav', { class: 'nav-groups' }, GROUPS.map(([gid, label, icon, ids]) => h('button', {
          type: 'button', class: 'nav-b', 'aria-current': String(ids.includes(view)), onclick: () => go(ids.includes(lastInGroup[gid]) ? lastInGroup[gid] : ids[0]),
        }, h('span', { class: 'nav-i', 'aria-hidden': 'true' }, icon), h('span', { class: 'nav-l' }, label))))
        : h('nav', {}, NAV.map(([id, label, icon]) => h('button', {
          type: 'button', class: 'nav-b', 'aria-current': String(view === id), onclick: () => go(id),
        }, h('span', { class: 'nav-i', 'aria-hidden': 'true' }, icon), h('span', { class: 'nav-l' }, label)))),
      h('div', { class: 'me' },
        h('img', { src: me.avatar_url + '&s=64', alt: '', width: 28, height: 28 }),
        h('span', {}, me.login),
        h('button', { type: 'button', class: 'lnk', onclick: async () => { if (!dirty() || await confirmDiscard()) signOut(); } }, 'Abmelden'))),
    main,
    h('div', { class: 'adm-bar', id: 'bar' })));
  const grp = groupOf(view);
  if (phoneMQ.matches && grp && grp[3].length > 1) {
    main.append(h('div', { class: 'subtabs', role: 'tablist' }, grp[3].map(id => {
      const [, full, icon] = NAV.find(n => n[0] === id);
      const label = { design: 'Design', live: 'Live' }[id] || full;
      return h('button', { type: 'button', role: 'tab', class: 'subtab', 'aria-selected': String(view === id), onclick: () => go(id) },
        h('span', { 'aria-hidden': 'true' }, icon), label);
    })));
  }
  ({ home: viewHome, upload: viewUpload, packs: viewPacks, folders: viewFolders, design: viewDesign, live: viewLive, history: viewHistory, security: viewSecurity })[view](main);
  renderBar();
}
function go(id) { view = id; const g = groupOf(id); if (g) lastInGroup[g[0]] = id; render(); scrollTo(0, 0); }
// Own confirm dialog: phone browsers (iOS) silently answer window.confirm with
// "no" after a few dialogs, which made "Verwerfen" do nothing.
function ask(text, ok = 'OK', danger = false) {
  return new Promise(resolve => {
    const done = v => { ov.remove(); removeEventListener('keydown', key); resolve(v); };
    const key = e => { if (e.key === 'Escape') done(false); };
    const ov = h('div', { class: 'overlay', role: 'dialog', 'aria-modal': 'true', onclick: e => { if (e.target === ov) done(false); } },
      h('div', { class: 'ov-card ask' }, h('p', {}, text),
        h('div', { class: 'actions' },
          h('button', { type: 'button', class: 'btn', onclick: () => done(false) }, 'Abbrechen'),
          h('button', { type: 'button', class: `btn ${danger ? 'btn-danger' : 'btn-main'}`, onclick: () => done(true) }, ok))));
    addEventListener('keydown', key);
    document.body.append(ov);
    ov.querySelector('.btn:last-child').focus();
  });
}
const confirmDiscard = () => ask('Nicht veröffentlichte Änderungen gehen verloren. Trotzdem fortfahren?', 'Verwerfen', true);
async function discardAll() {
  if (!(await confirmDiscard())) return;
  try { await loadAll(); } catch (e) { toast(`Verwerfen fehlgeschlagen: ${e.message}`, 'err'); return; }
  try { localStorage.removeItem('wp-preview'); } catch { /* ignore */ }
  render();
  toast('Änderungen verworfen.');
}

// The publish bar: pending changes, commit message, publish.
function renderBar() {
  const bar = $('#bar');
  if (!bar) return;
  const list = changes();
  bar.hidden = !list.length;
  if (!list.length) { bar.replaceChildren(); return; }
  const auto = summarize(list);
  const msg = h('input', { class: 'in', id: 'commit-msg', placeholder: `Automatisch: ${auto.split('\n')[0]}`, maxlength: 200, value: bar.querySelector('#commit-msg')?.value || '' });
  const uploads = [...vfs.values()].filter(f => f.file);
  const size = uploads.reduce((n, f) => n + f.size, 0);
  bar.replaceChildren(
    h('details', { class: 'bar-list' },
      h('summary', {}, h('b', {}, `${list.length} ${list.length === 1 ? 'Änderung' : 'Änderungen'}`), uploads.length ? ` · ${uploads.length} Dateien, ${bytes(size)}` : ''),
      h('ul', {}, auto.split('\n').filter(l => l.startsWith('- ') || !auto.includes('\n')).map(l => h('li', {}, l.replace(/^- /, ''))))),
    h('label', { class: 'bar-msg' }, h('span', { class: 'visually-hidden' }, 'Beschreibung der Änderung'), msg),
    h('button', { type: 'button', class: 'btn', onclick: discardAll }, 'Verwerfen'),
    h('button', { type: 'button', class: 'btn btn-main', onclick: () => publish(msg.value.trim() || auto) }, 'Veröffentlichen'));
}

// ---------------------------------------------------------------- publish
async function publish(message) {
  const overlay = h('div', { class: 'overlay' });
  const status = h('p', { class: 'ov-status' }, 'Bereite vor …');
  const bar = h('div', { class: 'ov-bar' }, h('span'));
  overlay.append(h('div', { class: 'ov-card' }, h('h2', {}, 'Veröffentlichen'), status, bar));
  document.body.append(overlay);
  const progress = p => { bar.firstChild.style.transform = `scaleX(${Math.max(0, Math.min(1, p))})`; };
  try {
    const baseMap = new Map(base.tree.filter(e => e.path.startsWith('assets/')).map(e => [e.path, e]));
    const entries = [];
    const uploads = [...vfs].filter(([, f]) => f.file && !f.sha);
    let done = 0;
    const total = uploads.reduce((n, [, f]) => n + f.size, 0) || 1;
    let sent = 0;
    const queue = [...uploads];
    let uploadError;
    await Promise.all(Array.from({ length: Math.min(3, queue.length) }, async () => {
      while (!uploadError && queue.length) {
        const [, f] = queue.shift();
        status.textContent = `Lade Bilder hoch · ${done} von ${uploads.length}`;
        try {
          const blob = await gh.blob(await fileBase64(f.file), {
            onRetry: attempt => { status.textContent = `${f.file.name} · neuer Versuch (${attempt}/3) …`; },
          });
          f.sha = blob.sha;
          done++; sent += f.size; progress(sent / total * 0.9);
          status.textContent = `Lade Bilder hoch · ${done} von ${uploads.length}`;
        } catch (e) { uploadError ||= e; }
      }
    }));
    if (uploadError) throw uploadError;
    for (const [path, f] of vfs) {
      if (texts.has(path)) continue;
      const was = baseMap.get(path);
      if (!was || was.sha !== f.sha) entries.push({ path, sha: f.sha });
    }
    for (const path of baseMap.keys()) if (!vfs.has(path)) entries.push({ path, sha: null });
    for (const [path, text] of texts) if (vfs.has(path)) entries.push({ path, text });
    const contentText = JSON.stringify(draft, null, 2) + '\n';
    if (contentText !== JSON.stringify(base.content, null, 2) + '\n') entries.push({ path: CONTENT_FILE, text: contentText });
    if (!entries.length) throw new Error('Keine Änderungen zum Veröffentlichen.');
    status.textContent = 'Speichere in GitHub …';
    const commit = await gh.commit(message, entries, base.head.sha);
    progress(1);
    status.replaceChildren('Upload in GitHub gespeichert. Die Bilder sind online, sobald die Veröffentlichung in „Build verfolgen“ grün ist.');
    overlay.firstChild.append(h('div', { class: 'row' },
      h('a', { class: 'btn', href: commit.html_url, target: '_blank', rel: 'noopener' }, 'Auf GitHub ansehen'),
      h('button', { type: 'button', class: 'btn btn-main', onclick: () => { overlay.remove(); go('history'); } }, 'Build verfolgen')));
    try { localStorage.removeItem('wp-preview'); } catch { /* ignore */ }
    try {
      await loadAll();
      render();
    } catch { status.append(' Die Verwaltung konnte sich nicht neu laden. Der Upload ist trotzdem gespeichert.'); }
  } catch (e) {
    status.className = 'ov-status err';
    status.textContent = e instanceof GitHubError && e.status === 409 ? e.message : `Fehler: ${e.message}`;
    overlay.firstChild.append(h('div', { class: 'row' },
      h('button', { type: 'button', class: 'btn', onclick: () => overlay.remove() }, 'Schließen'),
      retryableUpload(e) ? h('button', { type: 'button', class: 'btn btn-main', onclick: () => { overlay.remove(); publish(message); } }, 'Erneut versuchen') : null));
  }
}

// ---------------------------------------------------------------- views: home
function viewHome(main) {
  const list = packs();
  const motifs = list.reduce((n, p) => n + p.motifs.length, 0);
  const stats = [
    ['Packs', list.length], ['Motive', motifs], ['Ordner', draft.categories.length],
    ['Speicher', bytes(list.reduce((n, p) => n + p.bytes, 0))],
  ];
  const runs = h('div', { class: 'box' }, h('h3', {}, 'Letzte Builds'), h('p', { class: 'muted' }, 'Lade …'));
  main.append(
    h('header', { class: 'v-head' }, h('h1', {}, `Hallo ${me.name?.split(' ')[0] || me.login}`), h('p', { class: 'muted' }, 'Was möchtest du heute machen?')),
    h('div', { class: 'stats' }, stats.map(([k, v]) => h('div', { class: 'stat' }, h('b', {}, String(v)), h('span', {}, k)))),
    h('div', { class: 'quick' },
      quickCard('Neues Pack', 'Mehrere Bilder als Pack mit Ordner, Credits und Look.', () => { upload = null; startUpload('new'); }),
      quickCard('Bilder ergänzen', 'Bilder zu einem vorhandenen Pack hinzufügen.', () => { upload = null; startUpload('add'); }),
      quickCard('Einzelbilder', 'Lose Bilder in die Sammlung legen.', () => { upload = null; startUpload('single'); }),
      quickCard('Startseite & Design', 'Animation, Farben, Galerie, Ordner-Look.', () => go('design'))),
    h('div', { class: 'cols' }, runs, recentCard()));
  loadRuns(runs);
}
const quickCard = (title, text, onclick) => h('button', { type: 'button', class: 'qc', onclick }, h('b', {}, title), h('span', {}, text), h('i', { 'aria-hidden': 'true' }, '→'));

function recentCard() {
  const card = h('div', { class: 'box' }, h('h3', {}, 'Letzte Änderungen'), h('p', { class: 'muted' }, 'Lade …'));
  gh.commits(6).then(list => card.replaceChildren(h('h3', {}, 'Letzte Änderungen'), h('ul', { class: 'log' }, list.map(c => h('li', {},
    h('a', { href: c.html_url, target: '_blank', rel: 'noopener' }, c.commit.message.split('\n')[0]),
    h('small', {}, new Date(c.commit.author.date).toLocaleString('de-DE', { dateStyle: 'medium', timeStyle: 'short' }))))))).catch(() => {});
  return card;
}

const RUN = { success: ['ok', 'Online'], failure: ['bad', 'Fehlgeschlagen'], cancelled: ['', 'Abgebrochen'], in_progress: ['run', 'Baut …'], queued: ['run', 'Wartet …'] };
async function loadRuns(card, poll = false) {
  const draw = list => {
    if (!card.isConnected) return false;
    if (!list) { card.replaceChildren(h('h3', {}, 'Letzte Builds'), h('p', { class: 'muted' }, 'Für die Build-Anzeige braucht der Token „Actions: Read“.')); return false; }
    card.replaceChildren(h('h3', {}, 'Letzte Builds'), h('ul', { class: 'log' }, list.map(r => {
      const [cls, label] = RUN[r.conclusion || r.status] || ['', r.conclusion || r.status];
      return h('li', {}, h('span', { class: `pill ${cls}` }, label),
        h('a', { href: r.html_url, target: '_blank', rel: 'noopener' }, r.display_title),
        h('small', {}, new Date(r.created_at).toLocaleString('de-DE', { dateStyle: 'short', timeStyle: 'short' })));
    })));
    return list.some(r => r.status !== 'completed');
  };
  const running = draw(await gh.runs(5).catch(() => null));
  if ((running || poll) && card.isConnected) setTimeout(() => loadRuns(card, false), 8000);
}

// ---------------------------------------------------------------- views: upload
function startUpload(mode, folder = null) {
  upload = {
    mode, folder: folder ?? (mode === 'single' ? '' : null), items: [], scheme: '{name}', titleScheme: '', titleMode: 'file', ai: new Map(), digits: 2,
    meta: { title: '', category: '', description: '', credits: [], source: '', license: '', licenseUrl: '', layout: '', header: '', captions: '', accent: '', unlisted: false, tags: [] },
    name: '', featured: false, cover: null,
  };
  go('upload');
}

function viewUpload(main) {
  if (!upload) startUpload('new');
  const u = upload;
  const list = packs();
  // Ensure "add" always has a real target (the select would otherwise show a pack that isn't chosen).
  if (u.mode === 'add' && !list.some(p => p.folder === u.folder)) u.folder = (list.find(p => p.folder) || list[0])?.folder ?? null;
  main.append(h('header', { class: 'v-head' }, h('h1', {}, 'Hochladen'),
    h('div', { class: 'seg' }, [['new', 'Neues Pack'], ['add', 'Zu Pack hinzufügen'], ['single', 'Einzelbilder']].map(([m, l]) =>
      h('button', { type: 'button', 'aria-pressed': String(u.mode === m), onclick: () => { u.mode = m; u.folder = m === 'single' ? '' : m === 'add' ? u.folder : null; render(); } }, l)))));

  // 1 · files
  const drop = h('label', { class: 'drop' },
    h('input', { type: 'file', multiple: true, accept: 'image/*,.tif,.tiff,.avif', onchange: e => addFiles(e.target.files) }),
    h('b', {}, 'Bilder hierher ziehen'), h('span', {}, 'oder klicken. JPG, PNG, WebP, AVIF, GIF, TIFF · bis 100 MB je Datei'));
  drop.addEventListener('dragover', e => { e.preventDefault(); drop.classList.add('over'); });
  drop.addEventListener('dragleave', () => drop.classList.remove('over'));
  drop.addEventListener('drop', e => { e.preventDefault(); drop.classList.remove('over'); addFiles(e.dataTransfer.files); });

  const target = u.mode === 'add'
    ? field('Ziel-Pack', select(list.map(p => [p.folder, `${p.folder ? p.name : ROOT_PACK} · ${p.motifs.length} Motive`]), u.folder, v => { u.folder = v; render(); }))
    : null;

  main.append(section('1', 'Bilder', target, drop, u.items.length ? previewGrid(u) : null));

  if (u.mode === 'new') {
    const nameIn = input(u.name, v => { u.name = v; updateNames(); }, { placeholder: 'z. B. Minecraft Collectibles', maxlength: 60, required: true });
    main.append(section('2', 'Pack', field('Name des Packs', nameIn, 'Wird auch der Ordnername im Repository.'), packFields(u.meta, () => {}, { isNew: true, u })));
  } else if (u.mode === 'single') {
    main.append(section('2', 'Ziel', h('p', { class: 'muted' }, `Die Bilder landen im Pack „${ROOT_PACK}“ (direkt in assets/).`)));
  }

  // naming
  const customScheme = !NAME_SCHEMES.some(([s]) => s === u.scheme);
  const titleIn = input(u.titleScheme, v => { u.titleScheme = v; updateNames(); runAi(); }, { placeholder: '{ki} #{nr}', hidden: u.titleMode !== 'custom' });
  const schemeIn = input(u.scheme, v => { u.scheme = v || '{name}'; updateNames(); runAi(); }, { placeholder: '{pack}-{nr}', hidden: !customScheme });
  main.append(section(u.mode === 'new' ? '3' : '2', 'Benennung',
    h('div', { class: 'grid2' },
      field('Dateinamen', h('div', {}, select([...NAME_SCHEMES, ['custom', 'Eigenes Schema …']], customScheme ? 'custom' : u.scheme, v => {
        if (v === 'custom') { schemeIn.hidden = false; schemeIn.focus(); return; }
        schemeIn.hidden = true; u.scheme = v; updateNames(); runAi();
      }), schemeIn), 'Platzhalter: {pack} {nr} {name} {ki} {titel} {datum} {kategorie}. Größenangaben wie _3840x2160 hängen automatisch an, damit Desktop- und Handy-Version zusammenbleiben.'),
      field('Bildtitel auf der Seite', h('div', {},
        select(TITLE_MODES, u.titleMode, v => { u.titleMode = v; titleIn.hidden = v !== 'custom'; if (v === 'custom') titleIn.focus(); updateNames(); runAi(); }),
        titleIn), 'Standardmäßig kommen die Titel aus den Dateinamen. KI-Titel kannst du hier einschalten; sie laufen direkt im Browser. Platzhalter: {ki} {pack} {nr} {name} {kategorie}. Titel lassen sich unten einzeln ändern.')),
    h('p', { class: 'muted ai-status', id: 'ai-status', role: 'status', hidden: true }),
    h('div', { class: 'names', id: 'names' })));
  updateNames();

  main.append(h('div', { class: 'actions', id: 'up-actions' },
    h('p', { class: 'muted why', id: 'up-why', role: 'status' }),
    h('button', { type: 'button', class: 'btn', onclick: () => stage(false) }, 'Vormerken'),
    h('button', { type: 'button', class: 'btn btn-main', onclick: () => stage(true) }, 'Jetzt veröffentlichen')));
  syncReady();
  aiStatus();
}

function syncReady() {
  const u = upload;
  const box = $('#up-actions');
  if (!u || !box) return;
  const why = uploadBlocker(u);
  box.querySelectorAll('button').forEach(b => { b.disabled = Boolean(why); });
  const note = $('#up-why');
  if (note) { note.textContent = why; note.hidden = !why; note.classList.toggle('err', /100 MB/.test(why)); }
}

// Returns why the upload can't be published yet, or '' when it can.
function uploadBlocker(u) {
  if (!u.items.length) return 'Erst Bilder auswählen.';
  if (u.mode === 'new' && !u.name.trim()) return 'Name des Packs fehlt (Abschnitt 2).';
  if (u.mode === 'add' && !packs().some(p => p.folder === u.folder)) return 'Bitte oben einen Ziel-Pack wählen.';
  if (u.items.some(i => i.file.size > LIMIT)) return 'Mindestens eine Datei ist über 100 MB. Entferne oder verkleinere sie, dann kannst du veröffentlichen.';
  if (aiNeeded(u) && !ai.failed && uploadGroups(u).some(g => !u.ai.has(g.key))) return 'Die KI beschreibt noch die Bilder …';
  return '';
}

// ---------------------------------------------------------------- free image description (KI)
const TITLE_MODES = [['ai', 'KI beschreibt das Bild (2–3 Wörter)'], ['original', 'Originalname behalten'], ['file', 'Aus dem Dateinamen (aufgeräumt)'], ['custom', 'Eigenes Schema …']];
const ai = { worker: null, busy: false, failed: '', progress: 0, waiting: new Map(), seq: 0 };
const aiNeeded = u => u.titleMode === 'ai' || /\{ki\}/.test(u.scheme) || (u.titleMode === 'custom' && /\{ki\}/.test(u.titleScheme));

function aiDescribe(file) {
  if (!ai.worker) {
    ai.worker = new Worker('/src/admin/ai-worker.js', { type: 'module' });
    ai.worker.onmessage = ({ data }) => {
      if (data.type === 'progress') { ai.progress = data.value; aiStatus(); return; }
      ai.waiting.get(data.id)?.(data); ai.waiting.delete(data.id);
    };
    ai.worker.onerror = e => { ai.failed = e.message || 'Worker-Fehler'; for (const done of ai.waiting.values()) done({ error: ai.failed }); ai.waiting.clear(); };
  }
  const id = ++ai.seq;
  return new Promise(resolve => {
    const timeout = setTimeout(() => {
      ai.waiting.delete(id);
      ai.worker?.terminate();
      ai.worker = null;
      resolve({ error: 'Zeitlimit für die Beschreibung erreicht' });
    }, 60_000);
    const finish = result => { clearTimeout(timeout); resolve(result); };
    ai.waiting.set(id, finish);
    try { ai.worker.postMessage({ id, file }); }
    catch (e) { ai.waiting.delete(id); finish({ error: e.message }); }
  });
}

// Describes every motif that has no description yet, one after another.
async function runAi() {
  const u = upload;
  if (!u || ai.busy || ai.failed || !aiNeeded(u)) { aiStatus(); return; }
  ai.busy = true;
  try {
    for (let g; u === upload && (g = uploadGroups(u).find(x => !u.ai.has(x.key)));) {
      aiStatus();
      const r = await aiDescribe(g.items[0].file);
      if (r.error) { ai.failed = r.error; break; }
      u.ai.set(g.key, r);
      updateNames();
    }
  } catch (e) { ai.failed = e.message || 'KI konnte nicht gestartet werden'; }
  finally { ai.busy = false; }
  aiStatus(); syncReady();
}

function aiStatus() {
  const el = $('#ai-status'); const u = upload;
  if (!el || !u) return;
  const groups = uploadGroups(u);
  const done = groups.filter(g => u.ai.has(g.key)).length;
  let text = '';
  if (!aiNeeded(u) || !groups.length) text = '';
  else if (ai.failed) text = `KI gerade nicht verfügbar (${ai.failed}). Titel kommen aus dem Dateinamen.`;
  else if (done < groups.length) text = ai.progress && ai.progress < 100 && !done ? `KI wird geladen … ${ai.progress} % (nur beim ersten Mal)` : `KI beschreibt die Bilder … ${done} von ${groups.length}`;
  else text = `✓ KI hat ${groups.length} ${groups.length === 1 ? 'Bild' : 'Bilder'} beschrieben. Titel unten jederzeit änderbar.`;
  el.textContent = text; el.hidden = !text;
  syncReady();
}

const section = (n, title, ...children) => h('section', { class: 'sec' }, h('h2', {}, h('span', { class: 'sec-n' }, n), title), children);

async function addFiles(fileList) {
  const u = upload;
  const files = [...fileList].filter(f => IMAGE.test(f.name));
  if (!files.length) { toast('Keine unterstützten Bilder. Wähle JPG, PNG, WebP, AVIF, GIF oder TIFF.', 'err'); return; }
  for (const file of files) {
    if (u.items.some(i => i.file.name === file.name && i.file.size === file.size)) continue;
    const item = { file, url: URL.createObjectURL(file), w: 0, h: 0, title: '' };
    try { const bmp = await createImageBitmap(file); item.w = bmp.width; item.h = bmp.height; bmp.close(); } catch { /* TIFF etc. */ }
    if (u !== upload) { URL.revokeObjectURL(item.url); return; }
    u.items.push(item);
  }
  if (u.mode === 'new' && !u.name && files[0]?.webkitRelativePath) u.name = files[0].webkitRelativePath.split('/')[0];
  render();
  runAi();
}

// Groups uploaded files into motifs (desktop + phone version = one motif).
function uploadGroups(u) {
  const groups = new Map();
  for (const it of u.items) {
    const key = baseName(it.file.name).toLowerCase();
    if (!groups.has(key)) groups.set(key, { key, base: baseName(it.file.name), items: [] });
    groups.get(key).items.push(it);
  }
  return [...groups.values()];
}

function plannedFiles(u) {
  const list = packs();
  const folder = u.mode === 'new' ? safeName(u.name) : u.folder || '';
  const packName = u.mode === 'new' ? (u.name.trim() || 'Pack') : packLabel(folder);
  const existing = list.find(p => p.folder === folder);
  const startNr = (existing?.motifs.length || 0) + 1;
  const dir = folder ? `assets/${folder}/` : 'assets/';
  const used = new Set([...vfs.keys()].filter(p => p.startsWith(dir)).map(p => p.slice(dir.length).toLowerCase()));
  const out = [];
  const groups = uploadGroups(u);
  const cat = catName(u.meta.category).split(' › ').pop() || '';
  const ctxs = groups.map((g, i) => {
    const ai = u.ai.get(g.key)?.title || '';
    return { pack: packName, nr: startNr + i, name: g.base, title: g.items[0].title, ai, date: today(), category: cat, digits: u.digits };
  });
  // automatic titles: duplicates (also against images already in the pack) get 01, 02 … in front
  const auto = groups.map((g, i) => (g.items[0].title ? '' : ({ ai: ctxs[i].ai, original: g.items[0].file.name.replace(/\.[^.]+$/, ''), custom: applyTitle(u.titleScheme, ctxs[i]) })[u.titleMode] || ''));
  const old = (existing?.motifs || []).filter(m => !m.staged);
  const { titles, renames } = numberDuplicates(old.map(m => m.title), auto);
  groups.forEach((g, i) => {
    const ctx = ctxs[i];
    const title = g.items[0].title || titles[i];
    if (!g.items[0].title) ctx.title = title;
    const stem = u.scheme === '{name}' ? null : applyScheme(u.scheme, ctx);
    g.items.forEach(it => {
      const ext = it.file.name.split('.').pop().toLowerCase().replace('jpeg', 'jpg');
      let name = stem ? `${stem}${it.w ? `_${it.w}x${it.h}` : ''}.${ext}` : safeName(it.file.name);
      let k = 2;
      const [s0, e0] = [name.replace(/\.[^.]+$/, ''), name.split('.').pop()];
      while (used.has(name.toLowerCase())) name = `${s0}-${k++}.${e0}`;
      used.add(name.toLowerCase());
      out.push({ it, path: dir + name, name, title, group: g, first: it === g.items[0] });
    });
  });
  const retitle = renames.map(([i, title]) => ({ name: old[i].files[0].name, from: old[i].title, title }));
  return { folder, packName, dir, out, retitle };
}

function updateNames() {
  const box = $('#names');
  if (!box || !upload) return;
  const { out, retitle } = plannedFiles(upload);
  syncReady();
  const renamed = retitle.length ? h('p', { class: 'muted' }, `Gleiche Titel werden nummeriert: ${retitle.map(r => `„${r.from}“ → „${r.title}“`).join(', ')}`) : null;
  box.replaceChildren(...(out.length ? [h('table', {}, h('thead', {}, h('tr', {}, h('th', {}, 'Original'), h('th', {}, 'Wird zu'), h('th', {}, 'Titel'))),
    h('tbody', {}, out.slice(0, 40).map(o => h('tr', {}, h('td', {}, o.it.file.name), h('td', { class: 'mono' }, o.path.replace(/^assets\//, '')), h('td', {}, o.first ? (o.title || h('span', { class: 'muted' }, 'automatisch')) : '↳ gleiche Motiv-Gruppe'))))),
  out.length > 40 ? h('p', { class: 'muted' }, `… und ${out.length - 40} weitere`) : null, renamed].filter(Boolean) : [h('p', { class: 'muted' }, 'Noch keine Bilder gewählt.')]));
}

function previewGrid(u) {
  const groups = uploadGroups(u);
  return h('div', { class: 'pv' }, groups.map(g => h('div', { class: 'pv-g' + (u.cover === g.key ? ' is-cover' : '') },
    h('div', { class: 'pv-imgs' }, g.items.map(it => h('figure', {},
      h('img', { src: it.url, alt: '' }),
      h('figcaption', { class: it.file.size > LIMIT ? 'err' : it.file.size > 50 * MB ? 'warn' : '' },
        it.w ? `${it.w}×${it.h}` : '?', ' · ', bytes(it.file.size), it.w ? (it.w >= it.h ? ' · Desktop' : ' · Handy') : ''),
      h('button', { type: 'button', class: 'x', title: 'Entfernen', onclick: () => { URL.revokeObjectURL(it.url); u.items.splice(u.items.indexOf(it), 1); render(); } }, '×')))),
    h('input', { class: 'in in-sm', placeholder: u.ai.get(g.key)?.title || 'Titel (optional)', value: g.items[0].title, oninput: e => { g.items[0].title = e.target.value; updateNames(); } }),
    u.mode === 'new' ? h('button', { type: 'button', class: 'lnk', onclick: () => { u.cover = g.key; render(); } }, u.cover === g.key ? '★ Cover' : '☆ Als Cover') : null)));
}

async function stage(now) {
  const u = upload;
  const { folder, packName, out, retitle } = plannedFiles(u);
  if (u.mode === 'new') {
    if (!folder) { toast('Bitte einen Namen für das Pack eingeben.', 'err'); return; }
    if (packs().some(p => p.folder.toLowerCase() === folder.toLowerCase())) { toast(`Ein Pack „${folder}“ gibt es schon. Wähle „Zu Pack hinzufügen“.`, 'err'); return; }
  }
  for (const o of out) vfs.set(o.path, { file: o.it.file, size: o.it.file.size, url: o.it.url, sha: null });
  const titled = out.filter(o => o.first && o.title);
  if (titled.length || retitle.length) await editSources(folder, s => {
    for (const r of retitle) s[r.name] = { ...(s[r.name] || {}), title: r.title };
    for (const o of titled) s[o.path.slice(o.path.lastIndexOf('/') + 1)] = { ...(s[o.name] || {}), title: o.title };
  });
  const motifCount = uploadGroups(u).length;
  if (u.mode === 'new') {
    const meta = { ...clone(u.meta), added: today() };
    if (u.cover) meta.cover = out.find(o => o.group.key === u.cover && o.first)?.name || '';
    meta.credits = (meta.credits || []).filter(c => c.name);
    for (const k of Object.keys(meta)) if (meta[k] === '' || (Array.isArray(meta[k]) && !meta[k].length)) delete meta[k];
    meta.added = today();
    draft.packs[folder] = meta;
    if (u.featured) { setPath(draft.settings, 'home.featured', slugify(packName)); log.settings.add('Hervorgehobenes Pack'); }
    note({ type: 'pack-add', folder, pack: packName, count: motifCount, category: catName(meta.category) });
  } else {
    note({ type: 'images-add', pack: packName, count: motifCount });
  }
  upload = null;
  if (now) { publish($('#commit-msg')?.value.trim() || summarize(changes())); return; }
  toast(`${motifCount} ${motifCount === 1 ? 'Motiv' : 'Motive'} vorgemerkt. Unten veröffentlichen, wenn alles fertig ist.`);
  packFocus = folder;
  go('packs');
}

// sources.json in a pack folder: titles and per-image credits.
async function editSources(folder, fn) {
  const path = folder ? `assets/${folder}/sources.json` : 'assets/sources.json';
  let data = {};
  if (texts.has(path)) data = JSON.parse(texts.get(path));
  else if (vfs.get(path)?.sha) { try { data = JSON.parse(await gh.blobText(vfs.get(path).sha)); } catch { data = {}; } }
  fn(data);
  texts.set(path, JSON.stringify(data, null, 2) + '\n');
  vfs.set(path, { ...(vfs.get(path) || {}), text: true, size: 0 });
}

// ---------------------------------------------------------------- pack fields (upload + edit)
function packFields(meta, onChange, { isNew = false, u = null, slug = '' } = {}) {
  const set = (key, label) => v => { meta[key] = v; onChange(key, label); };
  const credits = h('div', { class: 'credits-ed' });
  const drawCredits = () => {
    meta.credits ||= [];
    credits.replaceChildren(
      ...meta.credits.map((c, i) => h('div', { class: 'cred-row' },
        select(PACK_FIELDS.roles.map(r => [r, r]), c.role || 'Künstler', v => { c.role = v; onChange('credits', 'Credits'); }),
        input(c.name, v => { c.name = v; onChange('credits', 'Credits'); }, { placeholder: 'Name', maxlength: 80 }),
        input(c.url, v => { c.url = v; onChange('credits', 'Credits'); }, { placeholder: 'Link (optional)', type: 'url' }),
        input(c.note, v => { c.note = v; onChange('credits', 'Credits'); }, { placeholder: 'Notiz, z. B. „Motive 1–4“' }),
        h('button', { type: 'button', class: 'x', title: 'Entfernen', onclick: () => { meta.credits.splice(i, 1); onChange('credits', 'Credits'); drawCredits(); } }, '×'))),
      h('button', { type: 'button', class: 'lnk', onclick: () => { meta.credits.push({ role: 'Künstler', name: '', url: '' }); drawCredits(); } }, '+ Credit hinzufügen'));
  };
  drawCredits();

  const catSel = h('div', { class: 'cat-pick' });
  const drawCat = () => {
    const newName = h('input', { class: 'in', placeholder: 'Neuer Ordner, z. B. Collectibles' });
    const parent = select(catOptions(true).map(([v, l]) => [v, v ? `in ${l.replace(/^(— )+/, '')}` : 'oberste Ebene']), meta.category || '', () => {});
    const adder = h('div', { class: 'row cat-new', hidden: true }, newName, parent,
      h('button', { type: 'button', class: 'btn', onclick: () => {
        const name = newName.value.trim();
        if (!name) return;
        const id = newId(parent.value ? `${parent.value}-${name}` : name, new Set(draft.categories.map(c => c.id)));
        draft.categories.push({ id, name, slug: slugify(name), parent: parent.value, description: '', order: draft.categories.length });
        note({ type: 'category-add', name });
        meta.category = id; onChange('category', 'Ordner'); drawCat();
      } }, 'Anlegen'));
    catSel.replaceChildren(h('div', { class: 'row' },
      select(catOptions(true), meta.category || '', set('category', 'Ordner')),
      h('button', { type: 'button', class: 'btn', onclick: () => { adder.hidden = !adder.hidden; if (!adder.hidden) newName.focus(); } }, '+ Neuer Ordner')), adder);
  };
  drawCat();

  const tagsIn = input((meta.tags || []).join(', '), v => { meta.tags = v.split(',').map(t => t.trim()).filter(Boolean); onChange('tags', 'Tags'); }, { placeholder: 'gemütlich, winter, pixel' });
  const lic = select(PACK_FIELDS.licenses.map(l => [l, l || '–']), meta.license || '', set('license', 'Lizenz'));

  return h('div', { class: 'pack-fields' },
    h('div', { class: 'grid2' },
      field('Ordner auf der Seite', catSel, 'Unterordner wie Minecraft › Collectibles werden auf der Seite als verschachtelte Ordner angezeigt.'),
      isNew ? null : field('Angezeigter Name', input(meta.title, set('title', 'Name'), { placeholder: 'Wie Ordnername' })),
      field('Tags für die Suche', tagsIn)),
    field('Beschreibung', area(meta.description, set('description', 'Beschreibung'), { maxlength: 600, placeholder: 'Ein, zwei Sätze für die Pack-Seite.' })),
    h('h3', { class: 'sub-h' }, 'Credits & Herkunft'),
    credits,
    h('div', { class: 'grid2' },
      field('Woher stammen die Bilder?', input(meta.source, set('source', 'Quelle'), { placeholder: 'Link oder z. B. „Eigene Screenshots“' })),
      field('Lizenz', lic),
      field('Lizenz-Link', input(meta.licenseUrl, set('licenseUrl', 'Lizenz'), { type: 'url', placeholder: 'https://…' }))),
    h('h3', { class: 'sub-h' }, 'Aussehen des Packs'),
    field('Kopfbereich der Pack-Seite', choiceCards(PACK_FIELDS.header.map(([v, l]) => [v, l, v ? '' : 'Standard']), meta.header || '', set('header', 'Kopfbereich'))),
    field('Bilder anzeigen als', choiceCards(PACK_FIELDS.layout.map(([v, l]) => [v, l, v ? '' : 'Standard']), meta.layout || '', set('layout', 'Galerie'))),
    h('div', { class: 'grid2' },
      field('Bildtitel', select(PACK_FIELDS.captions, meta.captions || '', set('captions', 'Bildtitel'))),
      field('Eigene Akzentfarbe', colorField(meta.accent || '', set('accent', 'Akzentfarbe'), true))),
    h('div', { class: 'toggles' },
      toggle(meta.unlisted, set('unlisted', 'Sichtbarkeit'), 'Nicht gelistet: nur per Link erreichbar'),
      u ? toggle(u.featured, v => { u.featured = v; }, 'Auf der Startseite hervorheben')
        : toggle(getPath(draft.settings, 'home.featured') === slug, v => { setPath(draft.settings, 'home.featured', v ? slug : ''); log.settings.add('Hervorgehobenes Pack'); renderBar(); }, 'Auf der Startseite hervorheben')));
}

// ---------------------------------------------------------------- views: packs
function viewPacks(main) {
  const list = packs();
  const current = list.find(p => p.folder === packFocus);
  main.append(h('header', { class: 'v-head' }, h('h1', {}, 'Packs'),
    h('button', { type: 'button', class: 'btn btn-main', onclick: () => startUpload('new') }, '+ Neues Pack')));
  if (!current) {
    main.append(h('div', { class: 'pack-list' }, list.map(p => h('button', { type: 'button', class: 'pl', onclick: () => { packFocus = p.folder; render(); } },
      h('span', { class: 'pl-img' }, p.motifs[0]?.thumb ? h('img', { src: (p.motifs.find(m => m.files.some(f => f.name === p.meta.cover)) || p.motifs[0]).thumb, alt: '' }) : null),
      h('b', {}, p.name, p.meta.hidden ? h('span', { class: 'pill bad' }, 'ausgeblendet') : p.meta.unlisted ? h('span', { class: 'pill' }, 'nur per Link') : null,
        p.motifs.some(m => m.hidden) && !p.meta.hidden ? h('span', { class: 'pill' }, `${p.motifs.filter(m => m.hidden).length} Bilder aus`) : null, p.motifs.some(m => m.staged) ? h('span', { class: 'pill run' }, 'neu') : null),
      h('small', {}, `${p.motifs.length} Motive · ${catName(p.meta.category) || 'ohne Ordner'}`)))));
    return;
  }
  const p = current;
  const meta = draft.packs[p.folder] ||= {};
  main.append(h('div', { class: 'crumb' }, h('button', { type: 'button', class: 'lnk', onclick: () => { packFocus = null; render(); } }, '← Alle Packs')),
    h('div', { class: 'pack-top' },
      h('h2', {}, p.name),
      h('div', { class: 'row' },
        h('a', { class: 'btn', href: `/pack/${p.slug}/`, target: '_blank', rel: 'noopener' }, 'Seite ansehen'),
        h('button', { type: 'button', class: 'btn', onclick: () => { startUpload('add', p.folder); } }, '+ Bilder'),
        h('button', { type: 'button', class: 'btn', 'aria-pressed': String(packAi?.folder === p.folder), onclick: () => { packAi = packAi?.folder === p.folder ? null : { folder: p.folder, sel: new Set(), results: null, busy: false }; render(); if (packAi) $('#pack-ai')?.scrollIntoView({ behavior: 'smooth' }); } }, '✦ KI-Titel'),
        h('button', { type: 'button', class: 'btn', onclick: () => { meta.hidden = !meta.hidden; if (!meta.hidden) delete meta.hidden; note({ type: meta.hidden ? 'pack-hide' : 'pack-show', pack: p.name }); render(); } }, meta.hidden ? '◉ Einblenden' : '◌ Ausblenden'),
        p.folder ? h('button', { type: 'button', class: 'btn', onclick: () => renamePack(p) }, 'Ordner umbenennen') : null,
        h('button', { type: 'button', class: 'btn btn-danger', onclick: () => deletePack(p) }, 'Pack löschen'))));
  if (packAi?.folder === p.folder) main.append(packAiPanel(p));
  main.append(section('A', 'Angaben', packFields(meta, (key, label) => { notePack(p.folder, label); }, { slug: p.slug })));
  main.append(section('B', `Bilder · ${p.motifs.length}`, h('div', { class: 'motifs' }, p.motifs.map(m => motifCard(p, m)))));
}

// ---------------------------------------------------------------- KI titles for an existing pack
// Pick images, let the free in-browser AI name them, check/edit, then apply.
let packAi = null;
const motifKey = (p, m) => (p.folder ? m.files[0].rel.slice(p.folder.length + 1) : m.files[0].rel);

async function motifBlob(m) {
  const fresh = m.files.find(f => f.file);
  if (fresh) return fresh.file;
  // the small preview is enough for the AI; the original is the fallback
  const url = m.thumb || '/' + m.files[0].path.split('/').map(encodeURIComponent).join('/');
  const res = await fetch(url);
  if (!res.ok) throw new Error(`Vorschau nicht ladbar (${res.status})`);
  return res.blob();
}

function packAiPanel(p) {
  const st = packAi;
  const box = h('section', { class: 'sec pack-ai', id: 'pack-ai' });
  const head = h('h2', {}, h('span', { class: 'sec-n' }, '✦'), 'KI-Titel');
  if (st.results) {
    // preview: old → new, editable, then apply
    const rows = st.results;
    box.append(head, h('p', { class: 'muted' }, 'Prüfe die Vorschläge, ändere sie bei Bedarf und übernimm sie. Gleiche Titel sind vorne nummeriert.'),
      h('div', { class: 'ai-rows' }, rows.map(r => h('div', { class: 'ai-row' + (r.rename ? ' is-rename' : '') },
        h('img', { src: r.thumb || '', alt: '' }),
        h('div', {}, h('small', { class: 'muted' }, r.rename ? `Nummerierung · vorher „${r.old}“` : `vorher „${r.old}“`),
          h('input', { class: 'in', value: r.title, oninput: e => { r.title = e.target.value; } }))))),
      h('div', { class: 'actions' },
        h('button', { type: 'button', class: 'btn', onclick: () => { st.results = null; render(); } }, 'Zurück'),
        h('button', { type: 'button', class: 'btn btn-main', onclick: async () => {
          await editSources(p.folder, s => { for (const r of rows) { const t = r.title.trim(); s[r.key] = { ...(s[r.key] || {}), title: t }; if (!t) delete s[r.key].title; } });
          notePack(p.folder, 'KI-Titel');
          toast(`${rows.length} ${rows.length === 1 ? 'Titel' : 'Titel'} übernommen. Unten veröffentlichen, wenn alles passt.`);
          packAi = null; render();
        } }, `${rows.length} Titel übernehmen`)));
    return box;
  }
  const isDefault = m => !m.own && m.title === humanTitle(baseName(m.files[0].name), p.name);
  const pick = list => { st.sel = new Set(list.map(m => motifKey(p, m))); render(); };
  const status = h('p', { class: 'muted ai-status', role: 'status' }, st.busy ? st.busy : `${st.sel.size} von ${p.motifs.length} ausgewählt`);
  box.append(head,
    h('p', { class: 'muted' }, 'Wähle die Bilder, die einen neuen Titel bekommen sollen. Die KI läuft kostenlos in deinem Browser.'),
    h('div', { class: 'ai-quick' },
      h('button', { type: 'button', class: 'btn', onclick: () => pick(p.motifs) }, 'Alle'),
      h('button', { type: 'button', class: 'btn', onclick: () => pick(p.motifs.filter(isDefault)) }, 'Nur ohne Titel'),
      h('button', { type: 'button', class: 'btn', onclick: () => pick([]) }, 'Keine')),
    h('div', { class: 'ai-pick' }, p.motifs.map(m => {
      const key = motifKey(p, m);
      return h('label', { class: 'ai-card' + (st.sel.has(key) ? ' on' : '') },
        h('input', { type: 'checkbox', checked: st.sel.has(key), onchange: e => { e.target.checked ? st.sel.add(key) : st.sel.delete(key); e.target.closest('.ai-card').classList.toggle('on', e.target.checked); status.textContent = `${st.sel.size} von ${p.motifs.length} ausgewählt`; go.disabled = !st.sel.size; } }),
        m.thumb ? h('img', { src: m.thumb, alt: '', loading: 'lazy' }) : h('span', { class: 'muted' }, 'keine Vorschau'),
        h('span', {}, m.title));
    })),
    status);
  const go = h('button', { type: 'button', class: 'btn btn-main', disabled: !st.sel.size || Boolean(st.busy), onclick: () => runPackAi(p) }, 'Titel erzeugen');
  box.append(h('div', { class: 'actions' }, go));
  return box;
}

async function runPackAi(p) {
  const st = packAi;
  const chosen = p.motifs.filter(m => st.sel.has(motifKey(p, m)));
  const titles = [];
  try {
    for (const [i, m] of chosen.entries()) {
      st.busy = ai.progress && ai.progress < 100 && !i ? `KI wird geladen … ${ai.progress} %` : `KI beschreibt ${i + 1} von ${chosen.length} …`;
      if (packAi === st) render();
      const r = await aiDescribe(await motifBlob(m));
      if (r.error) throw new Error(r.error);
      titles.push(r.title);
    }
  } catch (e) {
    st.busy = false; if (packAi === st) render();
    toast(`KI-Titel fehlgeschlagen: ${e.message}`, 'err');
    return;
  }
  if (packAi !== st) return;
  // keep numbering rule: duplicates (also with the other images of the pack) get 01, 02 … in front
  const others = p.motifs.filter(m => !st.sel.has(motifKey(p, m)));
  const { titles: final, renames } = numberDuplicates(others.map(m => m.title), titles);
  st.results = [
    ...chosen.map((m, i) => ({ key: motifKey(p, m), thumb: m.thumb, old: m.title, title: final[i] })),
    ...renames.map(([i, title]) => ({ key: motifKey(p, others[i]), thumb: others[i].thumb, old: others[i].title, title, rename: true })),
  ];
  st.busy = false;
  render();
  $('#pack-ai')?.scrollIntoView({ block: 'start' });
}

function motifCard(p, m) {
  const meta = draft.packs[p.folder] ||= {};
  const isCover = m.files.some(f => f.name === meta.cover);
  const titleIn = h('input', { class: 'in in-sm', value: m.title, onchange: async e => {
    const title = e.target.value.trim();
    await editSources(p.folder, s => { const key = m.files[0].rel.split('/').slice(p.folder ? 1 : 0).join('/'); s[key] = { ...(s[key] || {}), title }; if (!title) delete s[key].title; });
    m.title = title;
    notePack(p.folder, 'Bildtitel');
  } });
  const keys = m.files.map(f => (p.folder ? f.rel.slice(p.folder.length + 1) : f.rel));
  const hidden = m.hidden;
  const toggleHidden = () => {
    const set = new Set(meta.hiddenFiles || []);
    keys.forEach(k => (hidden ? set.delete(k) : set.add(k)));
    meta.hiddenFiles = [...set];
    if (!meta.hiddenFiles.length) delete meta.hiddenFiles;
    note({ type: hidden ? 'images-show' : 'images-hide', pack: p.name, count: 1 });
    render();
  };
  return h('div', { class: 'mc' + (isCover ? ' is-cover' : '') + (m.staged ? ' is-new' : '') + (hidden ? ' is-hidden' : '') },
    h('div', { class: 'mc-img' }, m.thumb ? h('img', { src: m.thumb, alt: '', loading: 'lazy' }) : h('span', { class: 'muted' }, 'Vorschau nach dem Build')),
    titleIn,
    h('small', { class: 'muted' }, m.files.map(f => f.name).join(' · ')),
    h('div', { class: 'row' },
      h('button', { type: 'button', class: 'lnk', onclick: () => { meta.cover = m.files[0].name; notePack(p.folder, 'Cover'); render(); } }, isCover ? '★ Cover' : '☆ Cover'),
      h('button', { type: 'button', class: 'lnk', onclick: toggleHidden }, hidden ? '◉ Einblenden' : '◌ Ausblenden'),
      h('button', { type: 'button', class: 'lnk lnk-danger', onclick: async () => {
        if (!(await ask(`„${m.title}“ (${m.files.length} ${m.files.length === 1 ? 'Datei' : 'Dateien'}) entfernen?`, 'Entfernen', true))) return;
        for (const f of m.files) vfs.delete(f.path);
        note({ type: 'images-remove', pack: p.name, count: 1 });
        render();
      } }, 'Entfernen')));
}

function renamePack(p) {
  const name = safeName(window.prompt('Neuer Ordnername für das Pack:', p.folder) || '');
  if (!name || name === p.folder) return;
  if (packs().some(x => x.folder.toLowerCase() === name.toLowerCase())) { toast('Diesen Namen gibt es schon.', 'err'); return; }
  for (const [path, f] of [...vfs]) {
    if (!path.startsWith(`assets/${p.folder}/`)) continue;
    const to = `assets/${name}/` + path.slice(`assets/${p.folder}/`.length);
    vfs.delete(path); vfs.set(to, f);
    if (texts.has(path)) { texts.set(to, texts.get(path)); texts.delete(path); }
  }
  draft.packs[name] = draft.packs[p.folder] || {};
  delete draft.packs[p.folder];
  const oldSlug = slugify(p.name);
  if (getPath(draft.settings, 'home.featured') === oldSlug && !draft.packs[name].title) setPath(draft.settings, 'home.featured', slugify(name));
  note({ type: 'pack-rename', from: p.folder, to: name });
  packFocus = name;
  render();
}

function deletePack(p) {
  const typed = window.prompt(`Zum Löschen den Namen eintippen: ${packLabel(p.folder)}\n\n${p.files.length} Dateien werden aus dem Repository entfernt (in der Git-Historie bleiben sie erhalten).`);
  if (typed !== packLabel(p.folder)) { if (typed != null) toast('Name stimmt nicht, nichts gelöscht.', 'err'); return; }
  const prefix = p.folder ? `assets/${p.folder}/` : 'assets/';
  for (const path of [...vfs.keys()]) {
    const inside = p.folder ? path.startsWith(prefix) : !path.slice(7).includes('/');
    if (inside) { vfs.delete(path); texts.delete(path); }
  }
  delete draft.packs[p.folder];
  log.packs.delete(p.folder);
  note({ type: 'pack-remove', pack: p.name });
  packFocus = null;
  render();
}

// ---------------------------------------------------------------- views: folders
function viewFolders(main) {
  const t = tree();
  const list = packs();
  const nameIn = h('input', { class: 'in', placeholder: 'Name, z. B. Minecraft' });
  const parentSel = select(catOptions(true).map(([v, l]) => [v, v ? l : 'Oberste Ebene']), '', () => {});
  const add = () => {
    const name = nameIn.value.trim();
    if (!name) return;
    const id = newId(parentSel.value ? `${parentSel.value}-${name}` : name, new Set(draft.categories.map(c => c.id)));
    draft.categories.push({ id, name, slug: slugify(name), parent: parentSel.value, description: '', order: draft.categories.filter(c => c.parent === parentSel.value).length });
    note({ type: 'category-add', name });
    render();
  };
  nameIn.addEventListener('keydown', e => { if (e.key === 'Enter') add(); });
  main.append(
    h('header', { class: 'v-head' }, h('h1', {}, 'Ordner'), h('p', { class: 'muted' }, 'Ordner und Unterordner gliedern die Packs auf der Seite. Jeder Ordner bekommt eine eigene Seite unter /kategorie/…')),
    h('div', { class: 'box row' }, nameIn, parentSel, h('button', { type: 'button', class: 'btn btn-main', onclick: add }, 'Ordner anlegen')));
  const rows = [];
  const walk = (nodes, depth) => nodes.forEach((c, i) => {
    const raw = draft.categories.find(x => x.id === c.id);
    const inside = list.filter(p => p.meta.category === c.id);
    const mark = () => { log.cats.add(raw.name); renderBar(); };
    const move = dir => {
      const sib = nodes[i + dir];
      if (!sib) return;
      nodes.forEach((n, k) => { draft.categories.find(x => x.id === n.id).order = k; });
      const a = draft.categories.find(x => x.id === sib.id);
      [raw.order, a.order] = [a.order, raw.order];
      mark(); render();
    };
    rows.push(h('div', { class: 'cat', style: { '--d': depth } },
      h('div', { class: 'cat-main' },
        h('span', { class: 'cat-ico', 'aria-hidden': 'true' }, depth ? '└' : '▣'),
        h('input', { class: 'in cat-name', value: raw.name, onchange: e => { const v = e.target.value.trim(); if (v) { raw.name = v; mark(); render(); } } }),
        h('span', { class: 'muted mono' }, `/kategorie/${c.path}/`),
        h('span', { class: 'pill' }, `${inside.length} Packs`),
        h('button', { type: 'button', class: 'lnk', title: 'Nach oben', onclick: () => move(-1) }, '↑'),
        h('button', { type: 'button', class: 'lnk', title: 'Nach unten', onclick: () => move(1) }, '↓'),
        h('button', { type: 'button', class: 'lnk', onclick: e => e.target.closest('.cat').classList.toggle('open') }, 'Bearbeiten'),
        h('button', { type: 'button', class: 'lnk lnk-danger', onclick: () => removeCat(raw, c) }, 'Löschen')),
      h('div', { class: 'cat-more grid2' },
        field('Übergeordneter Ordner', select(catOptions(true).filter(([v]) => v !== c.id && !subtreeIds(c).includes(v)).map(([v, l]) => [v, v ? l : 'Oberste Ebene']), raw.parent || '', v => { raw.parent = v; mark(); render(); })),
        field('Adresse', input(raw.slug || slugify(raw.name), v => { raw.slug = slugify(v); mark(); }, { placeholder: 'minecraft' })),
        field('Beschreibung', area(raw.description, v => { raw.description = v; mark(); })),
        field('Akzentfarbe', colorField(raw.accent || '', v => { raw.accent = v; mark(); }, true)))));
    walk(c.children, depth + 1);
  });
  walk(t.roots, 0);
  main.append(h('div', { class: 'cats' }, rows.length ? rows : h('p', { class: 'muted' }, 'Noch keine Ordner. Packs ohne Ordner erscheinen direkt auf der Startseite.')));
}
const subtreeIds = c => [c.id, ...c.children.flatMap(subtreeIds)];

async function removeCat(raw, node) {
  const parent = raw.parent || '';
  const inside = packs().filter(p => subtreeIds(node).includes(p.meta.category)).length;
  if (!(await ask(`Ordner „${raw.name}“ löschen?${node.children.length || inside ? ` Unterordner und ${inside} Packs wandern eine Ebene nach oben.` : ''}`, 'Löschen', true))) return;
  for (const c of draft.categories) if (c.parent === raw.id) c.parent = parent;
  for (const m of Object.values(draft.packs)) if (m.category === raw.id) m.category = parent;
  draft.categories = draft.categories.filter(c => c.id !== raw.id);
  note({ type: 'category-remove', name: raw.name });
  render();
}

// ---------------------------------------------------------------- views: design
// Phone only: the setting groups are shown in four big categories (CSS hides the others).
const DESIGN_CATS = [
  ['look', 'Start & Look', '◆', ['Startseite', 'Design']],
  ['gallery', 'Galerie & Packs', '▦', ['Galerie', 'Pack-Seite', 'Downloads']],
  ['folders', 'Ordner', '▣', ['Ordner']],
  ['extra', 'Extras', '✦', ['Hinweis & Badges', 'Suchmaschinen']],
];
let designCat = 'look';
function designCats() {
  const el = h('div', { class: 'dcats', role: 'tablist' }, DESIGN_CATS.map(([id, label, icon, groups]) => h('button', {
    type: 'button', role: 'tab', class: 'dcat', 'aria-selected': String(id === designCat),
    onclick: e => {
      designCat = id;
      el.closest('.design-form').dataset.cat = id;
      el.querySelectorAll('.dcat').forEach(b => b.setAttribute('aria-selected', String(b === e.currentTarget)));
    },
  }, h('span', { class: 'dcat-i', 'aria-hidden': 'true' }, icon), h('b', {}, label), h('small', {}, groups.join(' · ')))));
  return el;
}

function viewDesign(main) {
  const settings = resolveSettings(draft.settings);
  const list = packs();
  const frame = h('iframe', { class: 'pv-frame', title: 'Vorschau', loading: 'lazy' });
  // on touch screens the preview is locked so scrolling over it cannot press buttons inside
  const lock = h('button', { type: 'button', class: 'pv-lock', onclick: () => { lock.hidden = true; } }, 'Antippen, um die Vorschau zu bedienen');
  const pageSel = select([['/', 'Startseite'], ...list.map(p => [`/pack/${p.slug}/`, `Pack: ${p.name}`]), ...[...tree().byId.values()].map(c => [`/kategorie/${c.path}/`, `Ordner: ${c.name}`])], '/', v => { frame.dataset.path = v; refresh(true); });
  const refresh = (immediate = false) => {
    clearTimeout(previewTimer);
    previewTimer = setTimeout(() => {
      if (!frame.isConnected) return;
      try { localStorage.setItem('wp-preview', JSON.stringify({ settings: resolveSettings(draft.settings), packs: previewPacks() })); } catch { /* quota */ }
      frame.src = `${frame.dataset.path || '/'}?vorschau&t=${Date.now()}`;
    }, immediate ? 0 : 700);
  };
  const set = f => v => {
    setPath(draft.settings, f.key, v);
    log.settings.add(f.label);
    renderBar(); refresh();
  };
  const groups = SCHEMA.map(g => h('section', { class: 'sec sec-set', 'data-cat': DESIGN_CATS.find(c => c[3].includes(g.group))?.[0] || 'extra' }, h('h2', {}, h('span', { class: 'sec-n' }, g.icon), g.group),
    g.items.filter(f => !f.inline).map(f => f.type === 'palette'
      ? paletteField(f, getPath(settings, f.key), settings.design.custom, set(f), set(SCHEMA.flatMap(x => x.items).find(x => x.key === 'design.custom')))
      : control(f, getPath(settings, f.key), set(f), list))));
  const device = h('div', { class: 'seg' }, [['desk', 'Desktop'], ['phone', 'Handy']].map(([d, l]) => h('button', {
    type: 'button', 'aria-pressed': String(d === 'desk'), onclick: e => { device.querySelectorAll('button').forEach(b => b.setAttribute('aria-pressed', String(b === e.currentTarget))); frame.parentElement.dataset.device = d; },
  }, l)));
  main.append(h('header', { class: 'v-head' }, h('h1', {}, 'Design & Seite'), h('p', { class: 'muted' }, 'Änderungen erscheinen sofort in der Vorschau. Live geht erst, was du unten veröffentlichst.')),
    h('div', { class: 'design' },
      h('div', { class: 'design-form', 'data-cat': designCat }, designCats(), groups,
        h('button', { type: 'button', class: 'lnk lnk-danger', onclick: async () => { if (await ask('Alle Einstellungen auf Standard zurücksetzen?', 'Zurücksetzen', true)) { draft.settings = {}; log.settings.add('alles zurückgesetzt'); render(); } } }, 'Alles auf Standard')),
      h('div', { class: 'design-pv' }, h('div', { class: 'row' }, pageSel, device, h('button', { type: 'button', class: 'btn', title: 'Vorschau neu laden und Startanimation abspielen', 'aria-label': 'Vorschau neu laden', onclick: () => refresh(true) }, '↻')), h('div', { class: 'pv-wrap', 'data-device': 'desk' }, frame, lock))));
  refresh(true);
}

// ---------------------------------------------------------------- views: live site
// Shows the published site exactly as visitors see it, or (toggle) with the
// unpublished changes, in desktop / tablet / phone size.
let livePath = '/';
let liveMode = 'live';
function viewLive(main) {
  const list = packs();
  const pending = changes().length;
  const frame = h('iframe', { class: 'pv-frame', title: 'Live-Seite' });
  const lock = h('button', { type: 'button', class: 'pv-lock', onclick: () => { lock.hidden = true; } }, 'Antippen, um die Seite zu bedienen');
  const wrap = h('div', { class: 'pv-wrap pv-live', 'data-device': phoneMQ.matches ? 'phone' : 'desk' }, frame, lock);
  const load = () => {
    if (liveMode === 'draft') {
      try { localStorage.setItem('wp-preview', JSON.stringify({ settings: resolveSettings(draft.settings), packs: previewPacks() })); } catch { /* quota */ }
      frame.src = `${livePath}?vorschau&t=${Date.now()}`;
    } else frame.src = `${livePath}?t=${Date.now()}`;
    open.href = livePath;
    lock.hidden = false;
  };
  const pages = [['/', 'Startseite'], ...list.filter(p => !p.meta.hidden).map(p => [`/pack/${p.slug}/`, `Pack: ${p.name}`]), ...[...tree().byId.values()].map(c => [`/kategorie/${c.path}/`, `Ordner: ${c.name}`])];
  const pageSel = select(pages, livePath, v => { livePath = v; load(); });
  const seg = (opts, cur, fn) => {
    const el = h('div', { class: 'seg' }, opts.map(([v, l]) => h('button', {
      type: 'button', 'aria-pressed': String(v === cur), onclick: e => { el.querySelectorAll('button').forEach(b => b.setAttribute('aria-pressed', String(b === e.currentTarget))); fn(v); },
    }, l)));
    return el;
  };
  const mode = seg([['live', 'Live'], ['draft', pending ? `Mit Änderungen (${pending})` : 'Mit Änderungen']], liveMode, v => { liveMode = v; load(); });
  // Desktop/Tablet are rendered at their real width and scaled down to fit, so a phone shows the true layout.
  const fit = () => {
    if (!wrap.isConnected) { removeEventListener('resize', fit); return; }
    const target = { desk: 1280, tab: 820, phone: 390 }[wrap.dataset.device];
    const avail = wrap.clientWidth;
    const scale = Math.min(1, avail / target);
    Object.assign(frame.style, scale < 1
      ? { width: `${target}px`, height: `${wrap.clientHeight / scale}px`, transform: `scale(${scale})`, transformOrigin: '0 0', flex: 'none' }
      : { width: '', height: '', transform: '', transformOrigin: '', flex: '' });
    wrap.style.justifyContent = scale < 1 ? 'flex-start' : '';
  };
  addEventListener('resize', fit);
  const device = seg([['desk', 'Desktop'], ['tab', 'Tablet'], ['phone', 'Handy']], wrap.dataset.device, v => { wrap.dataset.device = v; fit(); });
  const open = h('a', { class: 'btn', href: livePath, target: '_blank', rel: 'noopener' }, 'In neuem Tab ↗');
  const status = h('p', { class: 'live-status muted', role: 'status' }, 'Prüfe letzten Build …');
  main.append(h('header', { class: 'v-head' }, h('h1', {}, 'Live-Seite'),
    h('p', { class: 'muted' }, 'So sieht die Seite gerade für Besucher aus. „Mit Änderungen“ zeigt zusätzlich, was du noch nicht veröffentlicht hast.')),
    h('div', { class: 'live-tools' }, pageSel, mode, device, h('button', { type: 'button', class: 'btn', title: 'Neu laden', onclick: load }, '↻ Neu laden'), open),
    status, wrap);
  load();
  requestAnimationFrame(fit);
  watchDeploy(status, frame, load);
}

// Shows the state of the newest build; when a running build finishes, the live frame reloads itself.
async function watchDeploy(status, frame, reload, wasRunning = false) {
  if (!status.isConnected) return;
  const runs = await gh.runs(1).catch(() => null);
  if (!status.isConnected) return;
  const r = runs?.[0];
  if (!r) { status.textContent = runs === null ? 'Build-Status braucht „Actions: Read“ im Token.' : ''; return; }
  const when = new Date(r.updated_at || r.created_at).toLocaleString('de-DE', { dateStyle: 'short', timeStyle: 'short' });
  const running = r.status !== 'completed';
  const [cls, label] = RUN[r.conclusion || r.status] || ['', r.conclusion || r.status];
  status.replaceChildren(h('span', { class: `pill ${cls}` }, label), ' ',
    running ? 'Build läuft gerade. Die Live-Seite lädt automatisch neu, sobald er fertig ist.' : `Letzter Build: ${r.display_title} · ${when}. Neue Inhalte brauchen danach bis zu 10 Minuten, bis GitHub sie überall ausliefert.`);
  if (wasRunning && !running && r.conclusion === 'success') {
    toast('Veröffentlicht. Live-Seite neu geladen.');
    reload();
  }
  if (running || (r.conclusion === 'failure' && r.run_attempt === 1 &&
      Date.now() - new Date(r.updated_at).getTime() < 5 * 60_000)) {
    if (!running) status.append(' GitHub versucht die Veröffentlichung automatisch noch einmal.');
    setTimeout(() => watchDeploy(status, frame, reload, wasRunning || running), 8000);
  }
}

function previewPacks() {
  const out = {};
  for (const p of packs()) {
    const m = p.meta;
    out[slugify(packLabel(p.folder))] = {
      ...(m.title ? { name: m.title } : {}), description: m.description || '', credits: (m.credits || []).filter(c => c.name),
      layout: m.layout || '', header: m.header || '', captions: m.captions || '', accent: m.accent || '', source: m.source || '', license: m.license || '', licenseUrl: m.licenseUrl || '',
    };
  }
  return out;
}

function control(f, value, onChange, list) {
  let c;
  switch (f.type) {
    case 'choice': c = f.options.some(o => o[2]) || f.key === 'intro.style' ? choiceCards(f.options, value, onChange) : h('div', { class: 'seg' }, f.options.map(([v, l]) => h('button', {
      type: 'button', 'aria-pressed': String(v === value), class: f.key === 'design.font' ? `font-${v}` : null, onclick: e => { e.currentTarget.parentElement.querySelectorAll('button').forEach(b => b.setAttribute('aria-pressed', String(b === e.currentTarget))); onChange(v); },
    }, l))); break;
    case 'toggle': return h('div', { class: 'f' }, toggle(value, onChange, f.label));
    case 'range': {
      // steppers instead of a slider: a slider changes by accident while scrolling on a phone
      let v = Number(value);
      const out = h('output', { class: 'step-v mono' }, `${v}${f.unit || ''}`);
      const set = d => { v = Math.round(Math.min(f.max, Math.max(f.min, v + d * f.step)) * 100) / 100; out.textContent = `${v}${f.unit || ''}`; onChange(v); };
      c = h('div', { class: 'stepper' },
        h('button', { type: 'button', class: 'btn', 'aria-label': 'weniger', onclick: () => set(-1) }, '−'), out,
        h('button', { type: 'button', class: 'btn', 'aria-label': 'mehr', onclick: () => set(1) }, '+'));
      break;
    }
    case 'number': c = input(value, v => onChange(Number(v)), { type: 'number', min: f.min, max: f.max }); break;
    case 'color': c = colorField(value, onChange); break;
    case 'textarea': c = area(value, onChange, { maxlength: f.max }); break;
    case 'pack': c = select([['', 'Keins'], ...list.map(p => [p.slug, p.name])], value, onChange); break;
    case 'url': c = input(value, onChange, { type: 'url', placeholder: 'https://… oder /pack/…' }); break;
    default: c = input(value, onChange, { maxlength: f.max });
  }
  return field(f.label, c, f.hint);
}

// ---------------------------------------------------------------- views: history
function viewHistory(main) {
  const runs = h('div', { class: 'box' }, h('h3', {}, 'Builds'), h('p', { class: 'muted' }, 'Lade …'));
  main.append(h('header', { class: 'v-head' }, h('h1', {}, 'Verlauf'), h('p', { class: 'muted' }, 'Jede Veröffentlichung ist ein Commit. Alte Stände bleiben in GitHub erhalten.')),
    h('div', { class: 'cols' }, runs, recentCard()));
  loadRuns(runs, true);
}

// ---------------------------------------------------------------- views: security
function viewSecurity(main) {
  const exp = gh.expires ? new Date(gh.expires.replace(' UTC', 'Z').replace(' ', 'T')) : null;
  const days = exp && !Number.isNaN(+exp) ? Math.round((exp - Date.now()) / 864e5) : null;
  main.append(h('header', { class: 'v-head' }, h('h1', {}, 'Sicherheit')),
    h('div', { class: 'box sec-list' },
      row('Angemeldet als', h('span', { class: 'row' }, h('img', { src: me.avatar_url + '&s=48', alt: '', width: 24, height: 24, class: 'av' }), `${me.login} (ID ${me.id})`)),
      row('Zugang geprüft', 'GitHub-Konto-ID und Schreibrecht auf das Repository, bei jeder Anmeldung'),
      row('Token läuft ab', days == null ? 'unbekannt' : days < 0 ? 'abgelaufen' : `in ${days} Tagen (${exp.toLocaleDateString('de-DE')})`),
      row('Token-Art', gh.scopes != null ? h('span', { class: 'warn' }, `Klassischer Token mit Rechten „${gh.scopes || 'keine'}“. Besser: Fine-grained Token nur für dieses Repository.`) : 'Fine-grained, nur für dieses Repository'),
      row('Dieses Gerät', vault.has() ? 'gemerkt: Token mit AES-256 verschlüsselt, Schlüssel nicht auslesbar im Browser gespeichert. Abmelden löscht beides.' : 'nicht gemerkt, Token verschwindet beim Schließen des Tabs'),
      row('Automatisch sperren', vault.has() ? 'aus, solange das Gerät gemerkt ist' : 'nach 30 Minuten ohne Eingabe')),
    h('div', { class: 'row' },
      vault.has() ? h('button', { type: 'button', class: 'btn', onclick: () => { vault.clear(); vault.setSession(gh.token); toast('Gemerkter Zugang gelöscht.'); render(); } }, 'Gerät vergessen') : h('button', { type: 'button', class: 'btn', onclick: async () => { await vault.save(gh.token); toast('Dieses Gerät ist jetzt gemerkt.'); render(); } }, 'Dieses Gerät merken'),
      h('a', { class: 'btn', href: 'https://github.com/settings/personal-access-tokens', target: '_blank', rel: 'noopener noreferrer' }, 'Token bei GitHub verwalten oder widerrufen'),
      h('a', { class: 'btn', href: TOKEN_URL, target: '_blank', rel: 'noopener noreferrer' }, 'Neuen Token erzeugen'),
      h('button', { type: 'button', class: 'btn btn-danger', onclick: async () => { if (!dirty() || await confirmDiscard()) signOut(); } }, 'Abmelden')));
}
const row = (k, v) => h('div', { class: 'kv' }, h('span', { class: 'muted' }, k), h('span', {}, v));

boot().catch(e => loginView(e.message));
