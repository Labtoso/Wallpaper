// Home: a wall of motifs in columns. Every beat the columns click one tile on,
// in alternating directions, like a mechanism. Pack change and "Neu mischen"
// run a snap wave across the wall; on load the tiles snap in from the centre.
const { gsap, ScrollTrigger } = window;

const BEAT = 2.4;                                         // seconds between steps
const RATIOS = [1.25, 0.7, 1.05, 1.45, 0.8, 1.15, 0.62, 1.3];   // tile height / width per column

export function intro({ hero, deck, counter, shuffleButton, motifs, onOpen, reduced, speed = 1, switchSpeed = 1 }) {
  if (!motifs.length) { hero.hidden = true; return { show() {} }; }

  const wall = document.createElement('div');
  wall.className = 'wall';
  deck.replaceChildren(wall);

  let pool = motifs, queue = [], cols = [], W = 0, H = 0, ready = false, hovered = null, scrollP = 0;

  const variant = m => m.wide || m.primary;
  function next() {
    if (!queue.length) queue = gsap.utils.shuffle([...pool]);
    return queue.pop();
  }
  function paint(t, m) {
    t.m = m;
    const v = variant(m);
    t.img.src = v.thumb;
    t.el.style.setProperty('--c', v.average);
    t.el.setAttribute('aria-label', `${m.title} öffnen`);
    t.label.textContent = m.title;
  }

  // ---------------------------------------------------------------- layout
  function layout() {
    W = deck.clientWidth; H = deck.clientHeight;
    const phone = W < 700;
    const g = phone ? 6 : 10;
    const visible = phone ? 2.5 : gsap.utils.clamp(3.5, 6.5, W / 250);
    const cw = (W - g * (visible - 1)) / visible;
    const n = Math.ceil(visible) + 1;
    const x0 = (W - (n * cw + (n - 1) * g)) / 2;
    const old = cols;
    wall.replaceChildren();
    queue = [];
    cols = [];
    for (let i = 0; i < n; i++) {
      const h = cw * RATIOS[i % RATIOS.length] * (phone ? 0.9 : 1);
      const pitch = h + g;
      const k = Math.ceil(H / pitch) + 2;
      const col = { i, x: x0 + i * (cw + g), w: cw, h, pitch, k, dir: i % 2 ? 1 : -1, off: old[i]?.off ?? -pitch * ((i * 0.37) % 1), tiles: [] };
      for (let j = 0; j < k; j++) {
        const el = document.createElement('button');
        el.type = 'button';
        el.className = 'tile';
        el.style.cssText = `width:${cw}px;height:${h}px;left:${col.x}px`;
        const inner = document.createElement('span');
        inner.className = 'tile-in';
        const img = document.createElement('img');
        img.alt = ''; img.draggable = false; img.decoding = 'sync';
        const label = document.createElement('span');
        label.className = 'tile-label';
        inner.append(img, label);
        el.append(inner);
        wall.append(el);
        const t = { el, inner, img, label, col, j, lap: null, m: null };
        paint(t, next());
        col.tiles.push(t);
      }
      cols.push(col);
    }
    render();
  }

  // ---------------------------------------------------------------- per-frame
  const tileY = (col, j) => {
    const par = scrollP * H * 0.45 * col.dir;
    const raw = j * col.pitch + col.off + par;
    const span = col.k * col.pitch;
    return { y: gsap.utils.wrap(-col.pitch, span - col.pitch, raw), lap: Math.floor((raw + col.pitch) / span) };
  };
  function render() {
    for (const col of cols) for (const t of col.tiles) {
      const { y, lap } = tileY(col, t.j);
      if (t.lap !== null && lap !== t.lap) paint(t, next());     // wrapped around while off screen: new motif
      t.lap = lap;
      t.y = y;
      t.el.style.transform = `translate3d(0,${y}px,0)`;
    }
  }
  gsap.ticker.add(render);

  // ---------------------------------------------------------------- the beat
  let beat = null;
  function step() {
    if (ready && !document.hidden && hero.getBoundingClientRect().bottom > 0) {
      cols.forEach((col, i) => {
        if (col === hovered) return;
        gsap.to(col, { off: `+=${col.dir * col.pitch}`, duration: 1.05, ease: 'expo.inOut', delay: i * 0.07 });
      });
    }
    beat = gsap.delayedCall(BEAT / speed, step);
  }

  // ---------------------------------------------------------------- entrances
  const onScreen = t => t.y > -t.col.h && t.y < H;
  const distance = t => Math.hypot(t.col.x + t.col.w / 2 - W / 2, t.y + t.col.h / 2 - H / 2);

  function snapIn() {
    const tiles = cols.flatMap(c => c.tiles);
    if (reduced.matches) { gsap.set(tiles.map(t => t.inner), { clipPath: 'none' }); return Promise.resolve(); }
    const max = Math.max(...tiles.map(distance));
    const tl = gsap.timeline().timeScale(speed);
    tiles.forEach(t => {
      const d = distance(t) / max;
      tl.fromTo(t.inner, { clipPath: 'inset(50% 50% 50% 50% round 2px)' }, { clipPath: 'inset(0% 0% 0% 0% round 2px)', duration: 0.9, ease: 'expo.out' }, 0.15 + d * 0.9)
        .fromTo(t.img, { scale: 1.6 }, { scale: 1, duration: 1.4, ease: 'expo.out' }, 0.15 + d * 0.9);
    });
    countUp(tl, 0.2);
    return tl.then();
  }

  // wipe: every visible tile wipes up and out, the new motif wipes in from below, in a diagonal wave
  function flap(category) {
    queue = [];
    const tiles = cols.flatMap(c => c.tiles);
    const vis = tiles.filter(onScreen), hidden = tiles.filter(t => !onScreen(t));
    hidden.forEach(t => paint(t, next()));
    if (reduced.matches) { vis.forEach(t => paint(t, next())); return Promise.resolve(); }
    const tl = gsap.timeline().timeScale(category ? switchSpeed : 1);
    const diag = t => (t.col.x / W) * 0.4 + (t.y / H) * 0.25;
    vis.forEach(t => {
      const m = next();
      const at = diag(t);
      tl.to(t.inner, { clipPath: 'inset(0% 0% 100% 0% round 2px)', duration: 0.38, ease: 'power3.in' }, at)
        .add(() => paint(t, m), at + 0.38)
        .fromTo(t.inner, { clipPath: 'inset(100% 0% 0% 0% round 2px)' }, { clipPath: 'inset(0% 0% 0% 0% round 2px)', duration: 0.9, ease: 'expo.out' }, at + 0.38)
        .fromTo(t.img, { scale: 1.25, yPercent: 8 }, { scale: 1, yPercent: 0, duration: 1.2, ease: 'expo.out' }, at + 0.38);
    });
    countUp(tl, 0);
    return tl.then();
  }

  function countUp(tl, at) {
    let k = -1;
    tl.to({}, { duration: 0.9, onUpdate() { const v = Math.round(this.progress() * pool.length); if (v !== k) { k = v; counter.textContent = `${v} ${v === 1 ? 'Motiv' : 'Motive'}`; } } }, at);
  }

  // ---------------------------------------------------------------- pointer
  const fine = matchMedia('(hover: hover) and (pointer: fine)');
  wall.addEventListener('pointerover', e => {
    if (!fine.matches || !ready) return;
    const el = e.target.closest('.tile');
    const t = el && cols.flatMap(c => c.tiles).find(x => x.el === el);
    hovered = t ? t.col : null;
    for (const c of cols) for (const x of c.tiles) {
      const on = x === t;
      gsap.to(x.inner, { opacity: !t || on ? 1 : 0.38, duration: 0.45, ease: 'power3.out', overwrite: 'auto' });
      gsap.to(x.img, { scale: on ? 1.06 : 1, duration: 0.9, ease: 'expo.out', overwrite: 'auto' });
      gsap.to(x.label, { yPercent: on ? 0 : 110, autoAlpha: on ? 1 : 0, duration: on ? 0.5 : 0.25, ease: on ? 'expo.out' : 'power2.in', overwrite: 'auto' });
    }
  });
  wall.addEventListener('pointerleave', () => {
    hovered = null;
    for (const c of cols) for (const x of c.tiles) {
      gsap.to(x.inner, { opacity: 1, duration: 0.45, overwrite: 'auto' });
      gsap.to(x.img, { scale: 1, duration: 0.9, overwrite: 'auto' });
      gsap.to(x.label, { yPercent: 110, autoAlpha: 0, duration: 0.25, overwrite: 'auto' });
    }
  });
  wall.addEventListener('click', e => {
    const el = e.target.closest('.tile');
    const t = el && cols.flatMap(c => c.tiles).find(x => x.el === el);
    if (t && ready) onOpen(t.m.slug, t.inner);
  });

  // ---------------------------------------------------------------- scroll: columns slide apart
  if (!reduced.matches) {
    ScrollTrigger.create({
      trigger: hero, start: 'top top', end: 'bottom top', scrub: 0.5,
      onUpdate: self => { scrollP = self.progress; deck.style.setProperty('--fade', String(1 - self.progress * 0.8)); },
    });
  }

  // ---------------------------------------------------------------- queue
  let pending = null, running = false, built = false;
  async function run() {
    if (running) return;
    running = true;
    while (pending) {
      const nextJob = pending; pending = null;
      if (nextJob.list) pool = nextJob.list;
      ready = false;
      if (!built) { built = true; layout(); await snapIn(); }
      else await flap(Boolean(nextJob.list));
      ready = true;
      counter.textContent = `${pool.length} ${pool.length === 1 ? 'Motiv' : 'Motive'}`;
      hero.classList.add('ready');
    }
    running = false;
  }

  let lastW = 0;
  new ResizeObserver(() => {
    if (!built || Math.abs(deck.clientWidth - lastW) < 2 && Math.abs(deck.clientHeight - H) < 40) return;
    lastW = deck.clientWidth;
    layout();
    gsap.set(cols.flatMap(c => c.tiles).map(t => t.inner), { clipPath: 'none' });
  }).observe(deck);
  lastW = deck.clientWidth;

  shuffleButton?.addEventListener('click', () => { pending = {}; run(); });
  pending = {};
  run();
  if (!reduced.matches) beat = gsap.delayedCall(BEAT / speed + 1.2, step);

  return { show(list) { if (list.length) { pending = { list }; run(); } } };
}
