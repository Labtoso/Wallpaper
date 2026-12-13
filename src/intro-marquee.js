// Home: rows of motifs run endlessly in alternating directions, like a
// departure board. Hover slows a row down, scrolling pushes the rows apart,
// pack change wipes the rows out and back in.
const { gsap, ScrollTrigger } = window;

const label = n => `${n} ${n === 1 ? 'Motiv' : 'Motive'}`;

export function intro({ hero, deck, counter, shuffleButton, motifs, onOpen, reduced, speed = 1, switchSpeed = 1 }) {
  if (!motifs.length) { hero.hidden = true; return { show() {} }; }
  const root = document.createElement('div');
  root.className = 'mq';
  deck.replaceChildren(root);

  let pool = motifs, rows = [], scrollP = 0, ready = false;

  function tile(m) {
    const v = m.wide || m.primary;
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'mq-tile';
    b.dataset.slug = m.slug;
    b.style.setProperty('--c', v.average);
    b.style.setProperty('--ar', Math.min(2.2, Math.max(0.5, v.width / v.height)).toFixed(3));
    b.setAttribute('aria-label', `${m.title} öffnen`);
    const img = document.createElement('img');
    img.src = v.thumb; img.alt = ''; img.draggable = false; img.decoding = 'sync';
    const cap = document.createElement('span');
    cap.className = 'mq-cap';
    cap.textContent = m.title;
    b.append(img, cap);
    return b;
  }

  function build() {
    const n = deck.clientWidth < 700 ? 2 : 3;
    const shuffled = gsap.utils.shuffle([...pool]);
    root.replaceChildren();
    rows = [];
    for (let i = 0; i < n; i++) {
      const row = document.createElement('div');
      row.className = 'mq-row';
      const track = document.createElement('div');
      track.className = 'mq-track';
      row.append(track);
      root.append(row);
      const own = shuffled.filter((_, k) => k % n === i);
      const list = own.length ? own : shuffled;
      const set = [];
      while (set.length < Math.max(7, list.length)) set.push(...list);
      set.forEach(m => track.append(tile(m)));
      // second copy so the loop has no seam
      [...track.children].forEach(c => { const d = c.cloneNode(true); d.tabIndex = -1; d.setAttribute('aria-hidden', 'true'); track.append(d); });
      const r = { row, track, x: 0, dir: i % 2 ? 1 : -1, v: (26 + i * 10) * speed, slow: 1, w: 0 };
      row.addEventListener('pointerenter', e => { if (e.pointerType === 'mouse') gsap.to(r, { slow: 0.12, duration: 0.8, ease: 'power3.out', overwrite: true }); });
      row.addEventListener('pointerleave', () => gsap.to(r, { slow: 1, duration: 1.2, ease: 'power2.inOut', overwrite: true }));
      rows.push(r);
    }
    requestAnimationFrame(() => rows.forEach(r => { r.w = r.track.scrollWidth / 2; r.x = r.dir > 0 ? -r.w * Math.random() : -r.w * Math.random(); }));
  }

  gsap.ticker.add((time, dt) => {
    if (document.hidden) return;
    const s = reduced.matches ? 0 : 1;
    rows.forEach((r, i) => {
      if (!r.w) return;
      r.x += r.dir * r.v * r.slow * s * dt / 1000;
      if (r.x > 0) r.x -= r.w;
      if (r.x < -r.w) r.x += r.w;
      const push = scrollP * 120 * (i % 2 ? 1 : -1);
      r.track.style.transform = `translate3d(${(r.x + push).toFixed(1)}px,0,0)`;
    });
  });

  root.addEventListener('click', e => {
    const t = e.target.closest('.mq-tile');
    if (t && ready) onOpen(t.dataset.slug, t);
  });

  function enter({ first, category }) {
    const tl = gsap.timeline().timeScale(first ? speed : category ? switchSpeed : 1);
    rows.forEach((r, i) => {
      tl.fromTo(r.row, { clipPath: i % 2 ? 'inset(0 0 0 100%)' : 'inset(0 100% 0 0)' }, { clipPath: 'inset(0 0% 0 0%)', duration: 1.3, ease: 'expo.inOut' }, i * 0.12);
      tl.fromTo(r.track.querySelectorAll('img'), { scale: 1.25 }, { scale: 1, duration: 1.6, ease: 'expo.out' }, i * 0.12 + 0.3);
    });
    let k = -1;
    tl.to({}, { duration: 1, onUpdate() { const v = Math.round(this.progress() * pool.length); if (v !== k) { k = v; counter.textContent = label(v); } } }, 0.2);
    return tl.then();
  }
  function leave(category) {
    return gsap.timeline().timeScale(category ? switchSpeed : 1).to(rows.map(r => r.row), { clipPath: (i) => (i % 2 ? 'inset(0 100% 0 0)' : 'inset(0 0 0 100%)'), duration: 0.7, ease: 'power3.in', stagger: 0.06 }).then();
  }

  let pending = { first: true }, running = false;
  async function run() {
    if (running) return;
    running = true;
    while (pending) {
      const job = pending; pending = null;
      ready = false;
      if (job.list) pool = job.list;
      if (!job.first && !reduced.matches) await leave(Boolean(job.list));
      build();
      if (!reduced.matches) await enter({ first: job.first, category: Boolean(job.list) });
      ready = true;
      counter.textContent = label(pool.length);
      hero.classList.add('ready');
    }
    running = false;
  }
  run();

  if (!reduced.matches) {
    ScrollTrigger.create({ trigger: hero, start: 'top top', end: 'bottom top', scrub: 0.5, onUpdate: self => { scrollP = self.progress; deck.style.setProperty('--fade', String(1 - self.progress * 0.8)); } });
  }
  let lastW = deck.clientWidth;
  new ResizeObserver(() => { if (Math.abs(deck.clientWidth - lastW) > 40 && ready) { lastW = deck.clientWidth; build(); } }).observe(deck);
  shuffleButton?.addEventListener('click', () => { pending = {}; run(); });
  return { show(list) { if (list.length) { pending = { list }; run(); } } };
}
