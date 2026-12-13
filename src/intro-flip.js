// Home: a mosaic of tiles, some double size. Every beat a few tiles turn over
// to show a new motif; pack change turns the whole wall in a diagonal wave.
const { gsap, ScrollTrigger } = window;

const BEAT = 2.2;
const label = n => `${n} ${n === 1 ? 'Motiv' : 'Motive'}`;

export function intro({ hero, deck, counter, shuffleButton, motifs, onOpen, reduced, speed = 1, switchSpeed = 1 }) {
  if (!motifs.length) { hero.hidden = true; return { show() {} }; }
  const grid = document.createElement('div');
  grid.className = 'fl';
  deck.replaceChildren(grid);

  let pool = motifs, queue = [], tiles = [], ready = false, beat = null;
  const next = () => { if (!queue.length) queue = gsap.utils.shuffle([...pool]); return queue.pop(); };

  function paint(t, m) {
    t.m = m;
    const v = m.wide || m.primary;
    t.img.src = v.thumb;
    t.el.style.setProperty('--c', v.average);
    t.el.setAttribute('aria-label', `${m.title} öffnen`);
  }

  function layout() {
    const W = deck.clientWidth, H = deck.clientHeight;
    const cols = W < 700 ? 3 : Math.round(gsap.utils.clamp(5, 9, W / 190));
    const cell = (W - (cols - 1) * 8) / cols;
    const rows = Math.max(2, Math.round((H + 8) / (cell * 0.72 + 8)));
    grid.style.gridTemplateColumns = `repeat(${cols}, 1fr)`;
    grid.style.gridTemplateRows = `repeat(${rows}, 1fr)`;
    const cells = cols * rows;
    const bigs = Math.max(1, Math.floor(cells / 16));
    const spots = new Set();
    // place big tiles on a loose diagonal so they never collide
    for (let b = 0; b < bigs; b++) {
      const c = Math.min(cols - 2, Math.floor(((b + 0.5) / bigs) * (cols - 1)));
      const r = Math.min(rows - 2, (b * 2 + 1) % Math.max(1, rows - 1));
      spots.add(`${c},${r}`);
    }
    const taken = new Set();
    for (const s of spots) { const [c, r] = s.split(',').map(Number); [[0, 0], [1, 0], [0, 1], [1, 1]].forEach(([dx, dy]) => taken.add(`${c + dx},${r + dy}`)); }
    grid.replaceChildren();
    queue = [];
    tiles = [];
    for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) {
      const key = `${c},${r}`;
      if (taken.has(key) && !spots.has(key)) continue;
      const big = spots.has(key);
      const el = document.createElement('button');
      el.type = 'button';
      el.className = 'fl-tile';
      el.style.gridArea = `${r + 1} / ${c + 1} / span ${big ? 2 : 1} / span ${big ? 2 : 1}`;
      const inner = document.createElement('span');
      inner.className = 'fl-in';
      const img = document.createElement('img');
      img.alt = ''; img.draggable = false; img.decoding = 'sync';
      inner.append(img);
      el.append(inner);
      grid.append(el);
      const t = { el, inner, img, c, r, m: null };
      paint(t, next());
      tiles.push(t);
    }
  }

  function turn(t, m, delay = 0, dir = 1) {
    return gsap.timeline({ delay })
      .to(t.inner, { rotationY: 90 * dir, duration: 0.38, ease: 'power2.in' })
      .add(() => paint(t, m))
      .fromTo(t.inner, { rotationY: -90 * dir }, { rotationY: 0, duration: 0.6, ease: 'power3.out' });
  }

  function step() {
    if (ready && !document.hidden && hero.getBoundingClientRect().bottom > 0 && !reduced.matches) {
      const visible = new Set(tiles.map(t => t.m));
      const picks = gsap.utils.shuffle([...tiles]).slice(0, Math.max(2, Math.round(tiles.length / 9)));
      picks.forEach((t, k) => {
        let m = next();
        for (let g = 0; g < 4 && visible.has(m) && pool.length > tiles.length; g++) m = next();
        turn(t, m, k * 0.14, k % 2 ? -1 : 1);
      });
    }
    beat = gsap.delayedCall(BEAT / speed, step);
  }

  function enter() {
    const max = Math.max(...tiles.map(t => t.c + t.r)) || 1;
    const tl = gsap.timeline().timeScale(speed);
    tl.fromTo(tiles.map(t => t.inner), { autoAlpha: 0, scale: 0.7, rotationX: -40 }, { autoAlpha: 1, scale: 1, rotationX: 0, duration: 1.1, ease: 'expo.out', stagger: i => (tiles[i].c + tiles[i].r) / max * 0.9 }, 0.1);
    let k = -1;
    tl.to({}, { duration: 1, onUpdate() { const v = Math.round(this.progress() * pool.length); if (v !== k) { k = v; counter.textContent = label(v); } } }, 0.2);
    return tl.then();
  }
  function wave(category) {
    queue = [];
    const max = Math.max(...tiles.map(t => t.c + t.r)) || 1;
    if (reduced.matches) { tiles.forEach(t => paint(t, next())); return Promise.resolve(); }
    const tl = gsap.timeline().timeScale(category ? switchSpeed : 1);
    tiles.forEach(t => tl.add(turn(t, next(), 0, 1), (t.c + t.r) / max * 0.8));
    return tl.then();
  }

  grid.addEventListener('click', e => {
    const el = e.target.closest('.fl-tile');
    const t = tiles.find(x => x.el === el);
    if (t && ready) onOpen(t.m.slug, t.inner);
  });

  let pending = { first: true }, running = false;
  async function run() {
    if (running) return;
    running = true;
    while (pending) {
      const job = pending; pending = null;
      ready = false;
      if (job.list) pool = job.list;
      if (job.first) { layout(); if (!reduced.matches) await enter(); }
      else await wave(Boolean(job.list));
      ready = true;
      counter.textContent = label(pool.length);
      hero.classList.add('ready');
    }
    running = false;
  }
  run();
  if (!reduced.matches) {
    beat = gsap.delayedCall(BEAT / speed + 1.4, step);
    ScrollTrigger.create({ trigger: hero, start: 'top top', end: 'bottom top', scrub: 0.5, onUpdate: self => { deck.style.setProperty('--fade', String(1 - self.progress * 0.8)); grid.style.transform = `translate3d(0,${self.progress * -60}px,0) scale(${1 - self.progress * 0.06})`; } });
  }
  let lastW = deck.clientWidth;
  new ResizeObserver(() => { if (Math.abs(deck.clientWidth - lastW) > 40 && ready) { lastW = deck.clientWidth; layout(); } }).observe(deck);
  shuffleButton?.addEventListener('click', () => { pending = {}; run(); });
  return { show(list) { if (list.length) { pending = { list }; run(); } } };
}
