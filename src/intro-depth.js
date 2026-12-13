// Home: motifs float towards you out of the depth of the room. The mouse
// shifts the vanishing point, hovering slows the flight, pack change and
// "Neu mischen" make a short warp jump with the new motifs.
const { gsap, ScrollTrigger } = window;

const FAR = -3200, NEAR = 420;
const label = n => `${n} ${n === 1 ? 'Motiv' : 'Motive'}`;

export function intro({ hero, deck, counter, shuffleButton, motifs, onOpen, reduced, speed = 1, switchSpeed = 1 }) {
  if (!motifs.length) { hero.hidden = true; return { show() {} }; }
  const space = document.createElement('div');
  space.className = 'dp';
  const room = document.createElement('div');
  room.className = 'dp-room';
  space.append(room);
  deck.replaceChildren(space);

  let pool = motifs, queue = [], cards = [], W = 0, H = 0, ready = false;
  const st = { v: 1, warp: reduced.matches ? 0 : 9, ox: 50, oy: 50 };
  const next = () => { if (!queue.length) queue = gsap.utils.shuffle([...pool]); return queue.pop(); };

  function place(c) {
    // keep a calm corridor in the middle so the flight reads as depth
    let x, y;
    do { x = gsap.utils.random(-0.5, 0.5); y = gsap.utils.random(-0.42, 0.42); } while (Math.abs(x) < 0.13 && Math.abs(y) < 0.14);
    c.x = x * W; c.y = y * H;
  }
  function paint(c, m) {
    c.m = m;
    const v = m.wide || m.primary;
    const ar = Math.min(1.9, Math.max(0.56, v.width / v.height));
    const w = Math.min(W < 700 ? W * 0.36 : W * 0.2, 300);
    c.el.style.width = `${w}px`;
    c.el.style.height = `${w / ar}px`;
    c.el.style.setProperty('--c', v.average);
    c.img.src = v.thumb;
    c.el.setAttribute('aria-label', `${m.title} öffnen`);
  }

  function build() {
    W = deck.clientWidth; H = deck.clientHeight;
    const n = W < 700 ? 14 : 26;
    room.replaceChildren();
    queue = [];
    cards = Array.from({ length: n }, (_, k) => {
      const el = document.createElement('button');
      el.type = 'button';
      el.className = 'dp-card';
      const img = document.createElement('img');
      img.alt = ''; img.draggable = false; img.decoding = 'sync';
      el.append(img);
      room.append(el);
      const c = { el, img, z: FAR + (k / n) * (NEAR - FAR - 300), m: null };
      place(c);
      paint(c, next());
      return c;
    });
  }

  gsap.ticker.add((time, dt) => {
    if (document.hidden || !cards.length) return;
    const travel = (reduced.matches ? 0 : 140 * speed * st.v + st.warp * 900) * dt / 1000;
    space.style.perspectiveOrigin = `${st.ox}% ${st.oy}%`;
    for (const c of cards) {
      c.z += travel;
      if (c.z > NEAR) { c.z = FAR + (c.z - NEAR); place(c); paint(c, next()); }
      const near = (c.z - FAR) / (NEAR - FAR);
      const o = Math.min(1, near * 5) * Math.min(1, (NEAR - c.z) / 260);
      c.el.style.transform = `translate(-50%,-50%) translate3d(${c.x.toFixed(1)}px,${c.y.toFixed(1)}px,${c.z.toFixed(1)}px)`;
      c.el.style.opacity = o.toFixed(3);
      c.el.style.zIndex = String(Math.round(c.z + 4000));
      c.el.style.pointerEvents = o > 0.5 ? 'auto' : 'none';
    }
  });

  const ox = gsap.quickTo(st, 'ox', { duration: 1.4, ease: 'power3' });
  const oy = gsap.quickTo(st, 'oy', { duration: 1.4, ease: 'power3' });
  space.addEventListener('pointermove', e => {
    if (e.pointerType !== 'mouse') return;
    const r = space.getBoundingClientRect();
    ox(50 + ((e.clientX - r.left) / r.width - 0.5) * -30);
    oy(50 + ((e.clientY - r.top) / r.height - 0.5) * -30);
  });
  space.addEventListener('pointerleave', () => { ox(50); oy(50); });
  room.addEventListener('pointerover', e => { if (e.target.closest('.dp-card')) gsap.to(st, { v: 0.15, duration: 0.8, ease: 'power3.out', overwrite: 'auto' }); });
  room.addEventListener('pointerout', e => { if (e.target.closest('.dp-card')) gsap.to(st, { v: 1, duration: 1.2, ease: 'power2.inOut', overwrite: 'auto' }); });
  room.addEventListener('click', e => {
    const el = e.target.closest('.dp-card');
    const c = cards.find(x => x.el === el);
    if (c && ready) onOpen(c.m.slug, c.el);
  });

  function warp(category) {
    queue = [];
    cards.filter(c => c.z < -1400).forEach(c => paint(c, next()));
    if (reduced.matches) { cards.forEach(c => paint(c, next())); return Promise.resolve(); }
    return gsap.timeline().timeScale(category ? switchSpeed : 1).to(st, { warp: 7, duration: 0.45, ease: 'power2.in' }).to(st, { warp: 0, duration: 1.4, ease: 'power3.out' }).then();
  }

  let pending = { first: true }, running = false;
  async function run() {
    if (running) return;
    running = true;
    while (pending) {
      const job = pending; pending = null;
      if (job.list) pool = job.list;
      if (job.first) {
        build();
        if (!reduced.matches) {
          let k = -1;
          await gsap.timeline().timeScale(speed)
            .to(st, { warp: 0, duration: 2.2, ease: 'power3.out' }, 0)
            .to({}, { duration: 1.2, onUpdate() { const v = Math.round(this.progress() * pool.length); if (v !== k) { k = v; counter.textContent = label(v); } } }, 0.2)
            .then();
        }
      } else await warp(Boolean(job.list));
      ready = true;
      counter.textContent = label(pool.length);
      hero.classList.add('ready');
    }
    running = false;
  }
  run();

  if (!reduced.matches) {
    ScrollTrigger.create({ trigger: hero, start: 'top top', end: 'bottom top', scrub: 0.5, onUpdate: self => { deck.style.setProperty('--fade', String(1 - self.progress * 0.85)); st.warp = Math.max(st.warp, self.getVelocity() > 0 ? Math.min(3, self.getVelocity() / 900) : 0); gsap.to(st, { warp: 0, duration: 0.8, overwrite: 'auto' }); } });
  }
  let lastW = deck.clientWidth;
  new ResizeObserver(() => { if (Math.abs(deck.clientWidth - lastW) > 40) { lastW = deck.clientWidth; build(); } }).observe(deck);
  shuffleButton?.addEventListener('click', () => { pending = {}; run(); });
  return { show(list) { if (list.length) { pending = { list }; run(); } } };
}
