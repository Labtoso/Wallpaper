// Home collage, animated with GSAP.
// Three layers per card, each with its own job so tweens never fight:
//   .card    deal, gather, swap, drag/throw (x, y, rotation, scale)
//   .card-p  pointer parallax, push-away and 3D tilt (quickTo)
//   .card-a  endless ambient float (yoyo tweens)
const { gsap, Draggable, ScrollTrigger } = window;

const rand = gsap.utils.random;
const MAX = 32;

export function intro({ hero, deck, counter, shuffleButton, motifs, onOpen, reduced, speed = 1, switchSpeed = 1, style = 'collage' }) {
  if (!motifs.length) { hero.hidden = true; return { show() {} }; }
  const fine = matchMedia('(hover: hover) and (pointer: fine)').matches;
  let pool = motifs;
  let cards = [];
  let ready = false;
  let size = { w: 0, h: 0 };
  let swapCall = null;
  const limit = fine ? MAX : 16;

  function pick() {
    return gsap.utils.shuffle([...pool]).slice(0, limit).map(m => {
      const v = m.tall && m.wide ? (Math.random() < 0.35 ? m.tall : m.wide) : m.primary;
      return { m, v, ar: v.width / v.height };
    });
  }

  function build(items) {
    cards.forEach(c => {
      c.drag?.kill(); c.float?.kill(); c.swap?.kill(); gsap.killTweensOf([c.el, c.p]);
    });
    deck.replaceChildren();
    cards = items.map(({ m, v, ar }) => {
      const img = document.createElement('img');
      img.src = v.thumb; img.alt = ''; img.decoding = 'async'; img.draggable = false;
      const a = document.createElement('span'); a.className = 'card-a'; a.append(img);
      const p = document.createElement('span'); p.className = 'card-p'; p.append(a);
      const el = document.createElement('button');
      el.type = 'button'; el.className = 'card';
      el.setAttribute('aria-label', `${m.title} öffnen`);
      el.style.setProperty('--c', v.average);
      el.append(p);
      gsap.set(p, { transformPerspective: 900 });
      const card = { el, p, a, img, m, v, ar };
      el.addEventListener('click', e => { if (ready && (!fine || e.detail === 0)) onOpen(m.slug, el); });
      deck.append(el);
      return card;
    });
  }

  // Loose grid with jitter; every card gets about the same area.
  function layout() {
    const W = deck.clientWidth, H = deck.clientHeight;
    size = { w: W, h: H };
    const n = cards.length;
    const cols = Math.max(2, Math.round(Math.sqrt(n * (W / H) * 0.95)));
    const rows = Math.ceil(n / cols);
    const cw = W / cols, ch = H / rows;
    const area = cw * ch * (n < 8 ? 0.42 : 0.62);
    const slots = gsap.utils.shuffle(Array.from({ length: cols * rows }, (_, i) => [i % cols, Math.floor(i / cols)]));
    cards.forEach((c, i) => {
      const [col, row] = slots[i];
      let w = Math.sqrt(area * c.ar), h = w / c.ar;
      const fit = Math.min(1, (cw * 1.25) / w, (ch * 1.25) / h);
      w *= fit; h *= fit;
      let x = (col + 0.5) * cw + (row % 2 ? 0.25 : -0.25) * cw + rand(-0.18, 0.18) * cw;
      let y = (row + 0.5) * ch + rand(-0.18, 0.18) * ch;
      const mx = Math.max(0, (W - w) / 2), my = Math.max(0, (H - h) / 2);
      x = gsap.utils.clamp(W / 2 - mx - w * 0.08, W / 2 + mx + w * 0.08, x);
      y = gsap.utils.clamp(H / 2 - my - h * 0.05, H / 2 + my + h * 0.05, y);
      Object.assign(c, { x, y, w, h, rot: rand(-6, 6), depth: rand(0.35, 1.25) });
      c.home = { x: 0, y: 0, rot: c.rot };
      Object.assign(c.el.style, { width: `${w}px`, height: `${h}px`, left: `${x - w / 2}px`, top: `${y - h / 2}px`, zIndex: String(Math.round(c.depth * 100)) });
    });
  }

  function stackVars(c, i) {
    const target = Math.min(size.w * 0.34, size.h * 0.5 * c.ar, 460);
    return { x: size.w / 2 - c.x, y: size.h / 2 - c.y, rotation: (i % 2 ? 1 : -1) * rand(1, 5), scale: target / c.w };
  }

  const label = k => `${k} ${k === 1 ? 'Motiv' : 'Motive'}`;

  // ---------------------------------------------------------------- deal
  function deal({ quick = false, category = false } = {}) {
    ready = false;
    hero.classList.remove('ready');
    if (reduced.matches) {
      cards.forEach(c => gsap.set(c.el, { x: 0, y: 0, rotation: c.rot, scale: 1, autoAlpha: 1 }));
      counter.textContent = label(pool.length);
      afterDeal();
      return Promise.resolve();
    }
    const tl = gsap.timeline({ onComplete: afterDeal }).timeScale(quick ? (category ? switchSpeed : 1) : speed);
    if (style !== 'collage') {
      // Both entrances share the same tested card layout and interaction,
      // but tell different stories using only composited transforms.
      const panorama = style === 'panorama';
      const order = [...cards].sort(panorama
        ? (a, b) => (a.x + a.y * 0.5) - (b.x + b.y * 0.5)
        : (a, b) => Math.abs(a.x - size.w / 2) - Math.abs(b.x - size.w / 2));
      const drift = Math.min(140, size.w * 0.21);
      counter.textContent = label(pool.length);
      order.forEach((c, i) => gsap.set(c.el, {
        x: panorama ? -drift : (size.w / 2 - c.x) * 0.25,
        y: panorama ? 12 : 32 + i % 4 * 5,
        rotation: panorama ? c.rot - 4 : (i % 2 ? 9 : -9),
        scale: panorama ? 0.94 : 0.80, autoAlpha: 0,
      }));
      tl.to(order.map(c => c.el), {
        x: 0, y: 0, scale: 1, rotation: i => order[i].rot, autoAlpha: 1,
        duration: quick ? 0.58 : 1.26,
        ease: panorama ? 'power3.out' : 'back.out(1.13)',
        stagger: { amount: quick ? 0.34 : 0.83, ease: 'power1.inOut' },
      });
      return tl.then();
    }
    const stacks = cards.map(stackVars);
    cards.forEach((c, i) => gsap.set(c.el, { ...stacks[i], autoAlpha: 0, zIndex: i + 1 }));
    // 1. cards drop onto the stack, faster and faster
    counter.textContent = label(pool.length);
    tl.fromTo(cards.map(c => c.el), { autoAlpha: 0, yPercent: -8 }, {
      autoAlpha: 1, yPercent: 0, duration: quick ? 0.18 : 0.40, ease: 'power2.out',
      stagger: { amount: quick ? 0.12 : 0.50 },
    }, 0);
    const order = [...cards].reverse();
    tl.add(() => cards.forEach(c => { c.el.style.zIndex = String(Math.round(c.depth * 100)); }), quick ? 0.10 : 0.50);
    tl.to(order.map(c => c.el), {
      x: 0, y: 0, scale: 1, rotation: i => order[i].rot,
      duration: quick ? 0.36 : 1.16, ease: 'power3.out',
      stagger: { amount: quick ? 0.14 : 0.38 },
    }, quick ? 0.10 : 0.50);
    return tl.then();
  }

  function afterDeal() {
    ready = true;
    hero.classList.add('ready');
    cards.forEach(c => {
      if (fine && !reduced.matches) startAmbient(c);
      if (fine) makeDraggable(c);
    });
    if (fine) startSwaps();
  }

  // ---------------------------------------------------------------- leave animations
  function pauseCards() {
    stopSwaps();
    for (const c of cards) {
      c.drag?.disable();
      c.swap?.kill();
      c.float?.pause();
    }
  }

  function scatter() {
    pauseCards();
    ready = false;
    hero.classList.remove('ready');
    if (reduced.matches || !cards.length) return Promise.resolve();
    const cx = size.w / 2, cy = size.h / 2;
    return gsap.to(cards.map(c => c.el), {
      x: i => gsap.getProperty(cards[i].el, 'x') + (cards[i].x - cx) * 1.5,
      y: i => gsap.getProperty(cards[i].el, 'y') + (cards[i].y - cy) * 1.5 + 50,
      rotation: () => rand(-35, 35), scale: 0.65, autoAlpha: 0,
      duration: 0.18, ease: 'power2.in', stagger: { amount: 0.08, from: 'random' },
    }).timeScale(switchSpeed).then();
  }

  function gatherToStack() {
    pauseCards();
    ready = false;
    hero.classList.remove('ready');
    if (reduced.matches) return Promise.resolve();
    return gsap.to(cards.map(c => c.el), {
      x: i => stackVars(cards[i], i).x, y: i => stackVars(cards[i], i).y,
      rotation: () => rand(-8, 8), scale: i => stackVars(cards[i], i).scale, autoAlpha: 0,
      duration: 0.30, ease: 'power2.inOut', stagger: { amount: 0.10, from: 'random' },
    }).then();
  }

  // ---------------------------------------------------------------- live: ambient float
  function startAmbient(c) {
    const amp = 5 + c.depth * 8;
    gsap.set(c.a, { x: 0, y: 0, rotation: 0 });
    c.float = gsap.to(c.a, {
      x: rand(-amp, amp), y: rand(-amp, amp), rotation: rand(-1.6, 1.6), duration: rand(4, 7),
      ease: 'sine.inOut', repeat: -1, yoyo: true, paused: !visible || document.hidden,
    });
  }

  // ---------------------------------------------------------------- live: swaps
  const dist = (m, a) => Math.hypot(m.x + m.home.x - a.x - a.home.x, m.y + m.home.y - a.y - a.home.y);
  function startSwaps() {
    stopSwaps();
    if (reduced.matches || cards.length < 4) return;
    const tick = () => {
      swapCall = gsap.delayedCall(rand(2.4, 4) / speed, tick);
      if (!visible || document.hidden) return;
      const free = cards.filter(c => !c.busy && !c.el.matches(':hover'));
      const a = free.length ? gsap.utils.random(free) : null;
      if (!a) return;
      const b = free.filter(c => c !== a).sort((m, n) => dist(m, a) - dist(n, a))[Math.random() < 0.5 ? 0 : 1];
      if (!b) return;
      const pa = { x: a.x + a.home.x, y: a.y + a.home.y, rot: a.home.rot };
      const pb = { x: b.x + b.home.x, y: b.y + b.home.y, rot: b.home.rot };
      a.home = { x: pb.x - a.x, y: pb.y - a.y, rot: pb.rot };
      b.home = { x: pa.x - b.x, y: pa.y - b.y, rot: pa.rot };
      a.el.style.zIndex = String(Math.max(+a.el.style.zIndex, +b.el.style.zIndex) + 1);
      for (const c of [a, b]) {
        c.busy = true;
        c.swap = gsap.timeline({ onComplete: () => { c.busy = false; } })
          .to(c.el, { scale: 0.92, duration: 0.35, ease: 'power2.out' })
          .to(c.el, { x: c.home.x, y: c.home.y, rotation: c.home.rot, duration: 1.3, ease: 'expo.inOut' }, 0.1)
          .to(c.el, { scale: 1, duration: 0.7, ease: 'back.out(2)' }, '-=0.45');
      }
    };
    swapCall = gsap.delayedCall(rand(1.6, 2.6) / speed, tick);
  }
  function stopSwaps() { swapCall?.kill(); swapCall = null; }

  // ---------------------------------------------------------------- live: drag and throw (mouse)
  function makeDraggable(c) {
    if (c.drag) { c.drag.enable(); return; }
    const spin = gsap.quickTo(c.el, 'rotation', { duration: 0.5, ease: 'power3' });
    let lastX = 0;
    const done = d => {
      c.home = { x: d.x, y: d.y, rot: c.home.rot };
      spin(c.home.rot);
      c.el.style.zIndex = String(Math.round(c.depth * 100) + 200);
      c.busy = false;
    };
    c.drag = Draggable.create(c.el, {
      type: 'x,y', inertia: true, dragClickables: true, zIndexBoost: false, minimumMovement: 4,
      bounds: { minX: -c.x - c.w * 0.2, maxX: size.w - c.x + c.w * 0.2, minY: -c.y - c.h * 0.2, maxY: size.h - c.y + c.h * 0.2 },
      onPress() { c.busy = true; lastX = this.x; c.el.style.zIndex = '600'; gsap.to(c.el, { scale: 1.06, duration: 0.3, ease: 'power3.out' }); },
      onRelease() { gsap.to(c.el, { scale: 1, duration: 0.7, ease: 'elastic.out(1, 0.5)' }); if (!this.isDragging && !this.isThrowing) c.busy = false; },
      onDrag() { spin(c.home.rot + gsap.utils.clamp(-18, 18, (this.x - lastX) * 1.5)); lastX = this.x; },
      onThrowUpdate() { spin(c.home.rot + gsap.utils.clamp(-18, 18, (this.x - lastX) * 2)); lastX = this.x; },
      onThrowComplete() { done(this); },
      onDragEnd() { if (!this.isThrowing) done(this); },
      onClick() { if (ready) onOpen(c.m.slug, c.el); },
    })[0];
  }

  // ---------------------------------------------------------------- live: pointer field + scroll drift
  let visible = true;
  const ptr = { x: 0, y: 0, nx: 0, ny: 0, inside: false };
  const movers = new WeakMap();
  const moverOf = c => {
    if (!movers.has(c)) movers.set(c, {
      x: gsap.quickTo(c.p, 'x', { duration: 0.9, ease: 'power3' }),
      y: gsap.quickTo(c.p, 'y', { duration: 0.9, ease: 'power3' }),
      rx: gsap.quickTo(c.p, 'rotationX', { duration: 0.8, ease: 'power3' }),
      ry: gsap.quickTo(c.p, 'rotationY', { duration: 0.8, ease: 'power3' }),
    });
    return movers.get(c);
  };
  let queued = false;
  function field() {
    queued = false;
    if (!ready || !visible || document.hidden || reduced.matches) return;
    const rect = deck.getBoundingClientRect();
    const R = Math.max(160, Math.min(size.w, size.h) * 0.32);
    const scroll = Math.min(window.scrollY, size.h * 1.2);
    for (const c of cards) {
      const mv = moverOf(c);
      let gx = ptr.nx * c.depth * -22, gy = ptr.ny * c.depth * -16 - scroll * (c.depth - 0.3) * 0.55;
      let rx = 0, ry = 0;
      if (ptr.inside) {
        const cx = rect.left + c.x + gsap.getProperty(c.el, 'x'), cy = rect.top + c.y + gsap.getProperty(c.el, 'y');
        const dx = cx - ptr.x, dy = cy - ptr.y, d = Math.hypot(dx, dy) || 1;
        if (d < R && !c.el.matches(':hover') && !c.busy) { const f = (1 - d / R) ** 2 * 46 * c.depth; gx += (dx / d) * f; gy += (dy / d) * f; }
        const near = Math.max(0, 1 - d / (R * 1.6));
        ry = gsap.utils.clamp(-1, 1, -dx / R) * 12 * near;
        rx = gsap.utils.clamp(-1, 1, dy / R) * 9 * near;
      }
      mv.x(gx); mv.y(gy); mv.rx(rx); mv.ry(ry);
    }
  }
  const queue = () => { if (!queued) { queued = true; requestAnimationFrame(field); } };
  const syncFloat = () => cards.forEach(c => c.float?.paused(!visible || document.hidden || reduced.matches || !ready));
  if (fine && !reduced.matches) {
    hero.addEventListener('pointermove', e => {
      if (e.pointerType !== 'mouse') return;
      const r = hero.getBoundingClientRect();
      Object.assign(ptr, { x: e.clientX, y: e.clientY, inside: true, nx: (e.clientX - r.left) / r.width * 2 - 1, ny: (e.clientY - r.top) / r.height * 2 - 1 });
      queue();
    }, { passive: true });
    hero.addEventListener('pointerleave', () => { Object.assign(ptr, { inside: false, nx: 0, ny: 0 }); queue(); });
    addEventListener('scroll', () => { if (window.scrollY < size.h * 1.3) queue(); }, { passive: true });
    new IntersectionObserver(([e]) => {
      visible = e.isIntersecting;
      syncFloat();
    }).observe(hero);
    document.addEventListener('visibilitychange', syncFloat);
    reduced.addEventListener('change', syncFloat);
  }

  // ---------------------------------------------------------------- resize
  let resizeTimer;
  new ResizeObserver(() => {
    clearTimeout(resizeTimer);
    resizeTimer = setTimeout(() => {
      if (!ready || (Math.abs(deck.clientWidth - size.w) < 2 && Math.abs(deck.clientHeight - size.h) < 2)) return;
      cards.forEach(c => { c.drag?.kill(); c.drag = null; c.swap?.kill(); c.busy = false; });
      layout();
      gsap.to(cards.map(c => c.el), { x: 0, y: 0, rotation: i => cards[i].rot, duration: 0.8, ease: 'expo.out' });
      if (fine) cards.forEach(makeDraggable);
    }, 180);
  }).observe(deck);

  // Decode every picture before the deal, so no card is ever painted without its image
  // (on phones that shows up as a dark flash once the cards settle). Capped, never blocks long.
  function decoded() {
    const all = Promise.all(cards.map(c => c.img.decode().catch(() => {})));
    return Promise.race([all, new Promise(r => setTimeout(r, 1500))]);
  }

  // ---------------------------------------------------------------- queued re-deals
  let pending = null, running = false;
  async function run() {
    if (running) return;
    running = true;
    try {
      let first = !cards.length;
      while (pending) {
        let next = pending; pending = null;
        if (cards.length) await (next.mode === 'scatter' ? scatter() : gatherToStack());
        // A tab clicked during the exit animation replaces the pending deal.
        if (pending) { next = pending; pending = null; }
        pool = next.list;
        build(pick());
        layout();
        if (first && !reduced.matches) await decoded();
        if (!pending) await deal({ quick: !first, category: next.mode === 'scatter' });
        first = false;
      }
    } finally { running = false; }
  }

  shuffleButton?.addEventListener('click', () => { pending = { list: pending?.list || pool, mode: 'gather' }; run(); });
  pending = { list: pool, mode: 'gather' };
  run();
  // scroll: the collage tips back into depth as you leave it
  if (!reduced.matches) {
    gsap.to(deck, {
      rotationX: 22, scale: 0.86, yPercent: -6, autoAlpha: 0.15, transformPerspective: 1100, transformOrigin: '50% 100%', ease: 'none',
      scrollTrigger: { trigger: hero, start: 'top top', end: 'bottom top', scrub: 0.6 },
    });
  }

  return {
    show(list) {
      if (!list.length) return;
      pending = { list, mode: 'scatter' };
      run();
    },
  };
}
