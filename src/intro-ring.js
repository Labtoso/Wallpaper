// Home: the motifs stand on a slowly turning 3D ring.
// Drag (mouse or touch) to spin it with momentum, click a picture to open it.
// The ring unfolds on load, folds and re-deals on pack change and tips away on scroll.
const { gsap, Draggable, ScrollTrigger } = window;

const MAX = 20;
const maxCards = () => (innerWidth < 700 ? 9 : MAX);
const AUTO = 7;            // degrees per second when idle
const DRAG = 0.22;         // degrees per dragged pixel

export function intro({ hero, deck, counter, shuffleButton, motifs, onOpen, reduced, speed = 1, switchSpeed = 1 }) {
  if (!motifs.length) { hero.hidden = true; return { show() {} }; }

  const ring = document.createElement('div');
  ring.className = 'ring';
  const cap = document.createElement('div');
  cap.className = 'ring-cap';
  cap.innerHTML = '<span class="ring-title"><span></span></span><span class="ring-no num"></span>';
  deck.replaceChildren(ring, cap);
  const capTitle = cap.querySelector('.ring-title > span');
  const capNo = cap.querySelector('.ring-no');

  let pool = motifs, cards = [], step = 0, R = 0, cw = 0, ch = 0;
  const st = { rot: 0, tilt: 0, lift: 0, spin: 1, open: 0, scroll: 0, hoverTilt: 0 };
  let ready = false, front = -1;

  const pick = () => gsap.utils.shuffle([...pool]).slice(0, maxCards()).map(m => ({ m, v: m.wide || m.primary }));

  function build(items) {
    ring.replaceChildren();
    cards = items.map(({ m, v }, i) => {
      const el = document.createElement('button');
      el.type = 'button';
      el.className = 'rcard';
      el.setAttribute('aria-label', `${m.title} öffnen`);
      el.style.setProperty('--c', v.average);
      const img = document.createElement('img');
      img.src = v.thumb; img.alt = ''; img.draggable = false; img.decoding = 'sync';
      const shade = document.createElement('span');
      shade.className = 'rshade';
      el.append(img, shade);
      ring.append(el);
      return { el, img, shade, m, i, push: 0 };
    });
  }

  function measure() {
    const W = deck.clientWidth, H = deck.clientHeight;
    const n = Math.max(cards.length, 6), t = Math.tan(Math.PI / n);
    const phone = W < 700;
    // the ring is about as wide as the screen; card size follows from it
    R = W * (phone ? 1.0 : 0.85);
    cw = (2 * R * t) / (1 + 0.12 * t);
    ch = cw / 1.5;
    const maxH = H * (phone ? 0.4 : 0.5);
    if (ch > maxH) { ch = maxH; cw = ch * 1.5; R = (cw / 2) / t + cw * 0.06; }
    step = 360 / cards.length;
    cap.style.top = `${Math.min(H * 0.47 + ch * 0.5 + 22, H - 52)}px`;
    gsap.set(deck, { perspective: Math.max(800, R * 2.4) });
    cards.forEach(c => Object.assign(c.el.style, { width: `${cw}px`, height: `${ch}px`, marginLeft: `${-cw / 2}px`, marginTop: `${-ch / 2}px` }));
  }

  // ---------------------------------------------------------------- per-frame render
  function render() {
    const open = st.open;
    ring.style.transform =
      `translate3d(0, ${st.lift}px, 0) rotateX(${st.tilt + st.hoverTilt}deg) translateZ(${-R * open}px) rotateY(${st.rot}deg)`;
    let best = 999, bestI = -1;
    for (const c of cards) {
      const a = c.i * step;
      c.el.style.transform = `rotateY(${a}deg) translateZ(${R * open + c.push}px)`;
      let rel = ((a + st.rot) % 360 + 540) % 360 - 180;          // -180..180, 0 = front
      const abs = Math.abs(rel);
      c.shade.style.opacity = String(Math.min(0.86, (abs / 95) ** 1.4 * 0.86));
      if (abs < best) { best = abs; bestI = c.i; }
    }
    if (ready && bestI !== front && bestI >= 0) setFront(bestI);
  }

  function setFront(i) {
    front = i;
    const c = cards[i];
    gsap.timeline()
      .to(capTitle, { yPercent: -110, duration: 0.18, ease: 'power2.in' })
      .add(() => { capTitle.textContent = c.m.title; capNo.textContent = `${i + 1} / ${cards.length}`; })
      .fromTo(capTitle, { yPercent: 110 }, { yPercent: 0, duration: 0.5, ease: 'expo.out' });
  }

  // ---------------------------------------------------------------- spin loop
  let vel = 0, dragging = false;
  gsap.ticker.add((time, dt) => {
    if (!cards.length) return;
    if (!dragging && !reduced.matches) {
      vel += (AUTO * speed * st.spin - vel) * Math.min(1, dt / 900);
      st.rot -= vel * dt / 1000;
    }
    render();
  });

  // ---------------------------------------------------------------- drag with momentum
  const proxy = document.createElement('div');
  let lastX = 0;
  Draggable.create(proxy, {
    type: 'x', trigger: deck, inertia: true, allowNativeTouchScrolling: true, minimumMovement: 6, dragClickables: true,
    onPress() { lastX = this.x; },
    onDragStart() { dragging = true; hero.classList.add('spinning'); },
    onDrag() { st.rot += (this.x - lastX) * DRAG; lastX = this.x; },
    onThrowUpdate() { st.rot += (this.x - lastX) * DRAG; lastX = this.x; },
    onThrowComplete() { dragging = false; vel = 0; hero.classList.remove('spinning'); },
    onDragEnd() { if (!this.isThrowing) { dragging = false; vel = 0; hero.classList.remove('spinning'); } },
    onClick(e) {
      const el = e.target.closest?.('.rcard');
      const c = el && cards.find(x => x.el === el);
      if (!c || !ready) return;
      const rel = ((c.i * step + st.rot) % 360 + 540) % 360 - 180;
      if (Math.abs(rel) < step * 0.6) onOpen(c.m.slug, el);
      else gsap.to(st, { rot: st.rot - rel, duration: 0.9, ease: 'expo.out' });   // bring it to the front first
    },
  });

  // hover: the card under the pointer steps forward, the ring leans to the pointer
  deck.addEventListener('pointerover', e => {
    const el = e.target.closest('.rcard');
    cards.forEach(c => gsap.to(c, { push: c.el === el && ready ? cw * 0.12 : 0, duration: 0.6, ease: 'expo.out', overwrite: 'auto' }));
  });
  deck.addEventListener('pointerleave', () => {
    cards.forEach(c => gsap.to(c, { push: 0, duration: 0.6, ease: 'expo.out', overwrite: 'auto' }));
    gsap.to(st, { hoverTilt: 0, duration: 1 });
  });
  deck.addEventListener('pointermove', e => {
    if (e.pointerType !== 'mouse' || reduced.matches) return;
    const r = deck.getBoundingClientRect();
    gsap.to(st, { hoverTilt: ((e.clientY - r.top) / r.height - 0.5) * -8, duration: 1, ease: 'power3', overwrite: 'auto' });
  }, { passive: true });

  // ---------------------------------------------------------------- unfold / fold
  function unfold({ first, category }) {
    ready = false; front = -1;
    if (reduced.matches) { Object.assign(st, { open: 1, lift: 0, tilt: -6 }); finish(); return Promise.resolve(); }
    const tl = gsap.timeline({ onComplete: finish }).timeScale(first ? speed : category ? switchSpeed : 1);
    gsap.set(st, { open: 0, tilt: first ? -40 : -20, lift: ch * 0.4 });
    gsap.set(cards.map(c => c.img), { clipPath: 'inset(50% 50% 50% 50%)' });
    tl.to(st, { open: 1, duration: first ? 2.2 : 1.5, ease: 'expo.inOut' }, 0)
      .to(st, { tilt: -6, lift: 0, duration: first ? 2.4 : 1.6, ease: 'expo.out' }, first ? 0.5 : 0.25)
      .fromTo(st, { spin: first ? 40 : 30 }, { spin: 1, duration: first ? 3 : 2.2, ease: 'power3.out' }, 0)
      .to(cards.map(c => c.img), { clipPath: 'inset(0% 0% 0% 0%)', duration: 1.1, ease: 'expo.out', stagger: { amount: first ? 1 : 0.6, from: 'random' } }, first ? 0.5 : 0.25);
    let k = 0;
    tl.to({}, { duration: 1, onUpdate() { const v = Math.round(this.progress() * cards.length); if (v !== k) { k = v; counter.textContent = `${k} ${k === 1 ? 'Motiv' : 'Motive'}`; } } }, first ? 0.4 : 0.2);
    return tl.then();
  }
  function finish() {
    ready = true;
    hero.classList.add('ready');
    gsap.to(cap, { autoAlpha: 1, duration: 0.4, overwrite: 'auto' });
    counter.textContent = `${pool.length} ${pool.length === 1 ? 'Motiv' : 'Motive'}`;
  }
  function fold(category) {
    ready = false;
    hero.classList.remove('ready');
    gsap.to(cap, { autoAlpha: 0, duration: 0.25, overwrite: 'auto' });
    if (reduced.matches) return Promise.resolve();
    return gsap.timeline().timeScale(category ? switchSpeed : 1)
      .to(st, { spin: 45, duration: 0.6, ease: 'power2.in' }, 0)
      .to(cards.map(c => c.img), { clipPath: 'inset(50% 50% 50% 50%)', duration: 0.55, ease: 'power3.in', stagger: { amount: 0.25, from: 'random' } }, 0.1)
      .to(st, { open: 0, tilt: -30, duration: 0.7, ease: 'power3.in' }, 0.15)
      .then();
  }

  // ---------------------------------------------------------------- scroll: tip the ring away
  if (!reduced.matches) {
    ScrollTrigger.create({
      trigger: hero, start: 'top top', end: 'bottom top', scrub: 0.6,
      onUpdate: self => {
        const p = self.progress;
        gsap.set(ring.parentElement, { '--fade': 1 - p * 0.85 });
        gsap.to(st, { tilt: -6 - p * 38, lift: -p * ch * 0.5, duration: 0.4, overwrite: 'auto' });
        st.spin = 1 + p * 4;
      },
    });
  }

  // ---------------------------------------------------------------- queue
  let pending = null, running = false;
  async function run() {
    if (running) return;
    running = true;
    let first = !cards.length;
    while (pending) {
      const next = pending; pending = null;
      if (next.list) pool = next.list;
      if (cards.length) await fold(Boolean(next.list));
      build(pick());
      measure();
      await unfold({ first, category: Boolean(next.list) });
      first = false;
    }
    running = false;
  }
  new ResizeObserver(() => { if (cards.length) measure(); }).observe(deck);
  shuffleButton?.addEventListener('click', () => { pending = {}; run(); });
  pending = {};
  run();

  return { show(list) { if (list.length) { pending = { list }; run(); } } };
}
