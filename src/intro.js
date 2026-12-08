// Home intro: every motif lands on one stack, then the stack is dealt into a
// collage that follows the pointer and drifts apart on scroll.

const rand = (a, b) => a + Math.random() * (b - a);
const MAX = 64;

export function intro({ hero, deck, counter, shuffleButton, motifs, onOpen, reduced }) {
  if (!motifs.length) { hero.hidden = true; return { show() {} }; }
  let pool = motifs;
  let cards = [];
  let ready = false;
  let busy = false;
  let size = { w: 0, h: 0 };

  function pick() {
    const order = [...pool].sort(() => Math.random() - 0.5).slice(0, MAX);
    return order.map(m => {
      const v = m.tall && m.wide ? (Math.random() < 0.35 ? m.tall : m.wide) : m.primary;
      return { m, v, ar: v.width / v.height };
    });
  }

  function build(items) {
    deck.replaceChildren();
    cards = items.map(({ m, v, ar }) => {
      const img = document.createElement('img');
      img.src = v.thumb; img.alt = ''; img.decoding = 'async'; img.draggable = false;
      const inner = document.createElement('span');
      inner.className = 'card-p';
      inner.append(img);
      const el = document.createElement('button');
      el.type = 'button';
      el.className = 'card';
      el.setAttribute('aria-label', `${m.title} öffnen`);
      el.style.setProperty('--c', v.average);
      el.append(inner);
      el.addEventListener('click', () => { if (ready) onOpen(m.slug, el); });
      deck.append(el);
      return { el, inner, img, m, v, ar, x: 0, y: 0, w: 0, h: 0, rot: 0, depth: 1 };
    });
  }

  // Loose grid with jitter: every card gets roughly the same area.
  function layout() {
    const W = deck.clientWidth, H = deck.clientHeight;
    size = { w: W, h: H };
    const n = cards.length;
    const cols = Math.max(2, Math.round(Math.sqrt(n * (W / H) * 0.95)));
    const rows = Math.ceil(n / cols);
    const cw = W / cols, ch = H / rows;
    const area = cw * ch * (n < 8 ? 0.42 : 0.62);
    const slots = [];
    for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) slots.push([c, r]);
    slots.sort(() => Math.random() - 0.5);
    cards.forEach((card, i) => {
      const [c, r] = slots[i];
      let w = Math.sqrt(area * card.ar), h = w / card.ar;
      const fit = Math.min(1, (cw * 1.25) / w, (ch * 1.25) / h);
      w *= fit; h *= fit;
      const shift = r % 2 ? cw * 0.25 : -cw * 0.25;
      card.x = (c + 0.5) * cw + shift + rand(-0.18, 0.18) * cw;
      card.y = (r + 0.5) * ch + rand(-0.18, 0.18) * ch;
      const mx = Math.max(0, (W - w) / 2) , my = Math.max(0, (H - h) / 2);
      card.x = Math.min(W / 2 + mx + w * 0.08, Math.max(W / 2 - mx - w * 0.08, card.x));
      card.y = Math.min(H / 2 + my + h * 0.05, Math.max(H / 2 - my - h * 0.05, card.y));
      card.w = w; card.h = h;
      card.rot = rand(-6, 6);
      card.depth = rand(0.35, 1.25);
      Object.assign(card.el.style, {
        width: `${w}px`, height: `${h}px`, left: `${card.x - w / 2}px`, top: `${card.y - h / 2}px`,
        zIndex: String(Math.round(card.depth * 100)),
      });
      seed(card);
    });
  }

  // Transform that puts a card onto the central stack.
  function stacked(card, i) {
    const target = Math.min(size.w * 0.34, size.h * 0.5 * card.ar, 460);
    const s = target / card.w;
    const dx = size.w / 2 - card.x, dy = size.h / 2 - card.y;
    const r = (i % 2 ? 1 : -1) * rand(1, 5);
    return `translate(${dx}px, ${dy}px) rotate(${r}deg) scale(${s})`;
  }
  const placed = card => `translate(0px, 0px) rotate(${card.rot}deg) scale(1)`;

  const wait = ms => new Promise(r => setTimeout(r, ms));
  const decoded = () => Promise.all(cards.map(c => c.img.decode().catch(() => {})));

  async function play() {
    busy = true; ready = false; live = false;
    hero.classList.remove('ready');
    if (reduced.matches) {
      cards.forEach(c => { c.el.style.transform = placed(c); c.el.style.opacity = '1'; });
      counter.textContent = label(cards.length);
      ready = true; busy = false; hero.classList.add('ready');
      return;
    }
    await Promise.race([decoded(), wait(2500)]);
    const n = cards.length;
    // 1. drop every card onto the stack, faster and faster
    let t = 0;
    const stacks = cards.map((c, i) => stacked(c, i));
    cards.forEach((c, i) => {
      c.el.style.opacity = '0';
      c.el.style.zIndex = String(i + 1);
      c.el.style.transform = stacks[i];
    });
    for (let i = 0; i < n; i++) {
      const c = cards[i];
      const gap = Math.max(26, 150 * Math.pow(0.86, i));
      c.el.animate([
        { opacity: 0, transform: stacks[i] + ' translateY(-60px) scale(1.12)' },
        { opacity: 1, transform: stacks[i] },
      ], { duration: 260, delay: t, easing: 'cubic-bezier(.2,.8,.2,1)', fill: 'forwards' });
      setTimeout(() => { counter.textContent = label(i + 1); }, t + 120);
      t += gap;
    }
    await wait(t + 380);
    // 2. deal: top card first, slight overshoot
    const deals = [];
    for (let k = 0; k < n; k++) {
      const i = n - 1 - k;
      const c = cards[i];
      c.el.getAnimations().forEach(a => a.cancel());
      c.el.style.opacity = '1';
      c.el.style.zIndex = String(Math.round(c.depth * 100));
      const a = c.el.animate([
        { transform: stacks[i] },
        { transform: placed(c) },
      ], { duration: 1150, delay: k * Math.max(14, 420 / n), easing: 'cubic-bezier(.16,1.18,.3,1)', fill: 'both' });
      deals.push(a.finished.then(() => { c.el.style.transform = placed(c); a.cancel(); }));
    }
    await Promise.all(deals);
    ready = true; busy = false; live = true;
    hero.classList.add('ready');
  }

  async function gather() {
    busy = true; ready = false; live = false;
    await new Promise(r => setTimeout(r, reduced.matches ? 0 : 260));
    hero.classList.remove('ready');
    if (reduced.matches) return;
    const n = cards.length;
    await Promise.all(cards.map((c, i) => {
      const a = c.el.animate([{ transform: placed(c) }, { transform: stacked(c, i), opacity: 0.0 }],
        { duration: 650, delay: i * Math.max(8, 260 / n), easing: 'cubic-bezier(.7,0,.25,1)', fill: 'forwards' });
      return a.finished;
    }));
  }

  const label = k => `${k} ${k === 1 ? 'Motiv' : 'Motive'}`;

  // ---- live motion: one rAF loop, springs on transform only -------------
  // Each card floats on its own slow Lissajous path, leans towards the
  // pointer, gets nudged away when the pointer comes close and now and then
  // trades places with another card. Everything is spring-damped.
  let amp = 0, live = false, visible = true, raf = 0, last = 0, nextSwap = 0;
  const ptr = { x: -9999, y: -9999, nx: 0, ny: 0, sx: 0, sy: 0, inside: false };
  let hovered = null;

  function seed(card) {
    Object.assign(card, {
      hx: card.x, hy: card.y, hr: card.rot,            // home (can change on swap)
      px: 0, py: 0, vx: 0, vy: 0, pr: 0, vr: 0,        // spring state relative to layout
      tx3: 0, ty3: 0,                                  // tilt
      f1: rand(0.05, 0.11), f2: rand(0.04, 0.09), f3: rand(0.03, 0.07),
      p1: rand(0, 6.28), p2: rand(0, 6.28), p3: rand(0, 6.28),
    });
  }

  function step(now) {
    raf = 0;
    const dt = Math.min(2.5, last ? (now - last) / 16.667 : 1);
    last = now;
    const t = now / 1000;
    amp += ((live ? 1 : 0) - amp) * (live ? 0.02 : 0.12) * dt;
    ptr.sx += (ptr.nx - ptr.sx) * 0.06 * dt;
    ptr.sy += (ptr.ny - ptr.sy) * 0.06 * dt;
    const scroll = Math.min(window.scrollY, size.h * 1.2);
    const rect = deck.getBoundingClientRect();
    const R = Math.max(160, Math.min(size.w, size.h) * 0.32);

    if (live && now > nextSwap && cards.length > 3 && !reduced.matches) {
      nextSwap = now + rand(2600, 4200);
      const pool = cards.filter(c => c !== hovered);
      const a = pool[Math.floor(Math.random() * pool.length)];
      // swap with a neighbour so the move stays short and readable
      const b = pool.filter(c => c !== a).sort((m, n) => Math.hypot(m.hx - a.hx, m.hy - a.hy) - Math.hypot(n.hx - a.hx, n.hy - a.hy))[Math.floor(Math.random() * 2)];
      if (a && b) {
        [a.hx, b.hx] = [b.hx, a.hx]; [a.hy, b.hy] = [b.hy, a.hy]; [a.hr, b.hr] = [b.hr, a.hr];
        const z = Math.max(+a.el.style.zIndex, +b.el.style.zIndex) + 1;
        a.el.style.zIndex = String(z);
      }
    }

    for (const c of cards) {
      // target offset from the card's layout spot
      let gx = (c.hx - c.x) * amp + Math.sin(t * c.f1 * 6.28 + c.p1) * 9 * c.depth * amp;
      let gy = (c.hy - c.y) * amp + Math.cos(t * c.f2 * 6.28 + c.p2) * 7 * c.depth * amp;
      let gr = (c.hr - c.rot) * amp + Math.sin(t * c.f3 * 6.28 + c.p3) * 1.2 * amp;
      // pointer field
      let tiltX = 0, tiltY = 0;
      if (ptr.inside && live) {
        const cx = rect.left + c.x + c.px, cy = rect.top + c.y + c.py;
        const dx = cx - ptr.x, dy = cy - ptr.y, d = Math.hypot(dx, dy) || 1;
        if (d < R && c !== hovered) {
          const f = (1 - d / R) ** 2 * 46 * c.depth;
          gx += (dx / d) * f; gy += (dy / d) * f;
        }
        const near = Math.max(0, 1 - d / (R * 1.6));
        tiltY = Math.max(-1, Math.min(1, -dx / R)) * 10 * near;
        tiltX = Math.max(-1, Math.min(1, dy / R)) * 8 * near;
      }
      gx += ptr.sx * c.depth * -22;
      gy += ptr.sy * c.depth * -16 - scroll * (c.depth - 0.3) * 0.55;
      // springs
      c.vx = (c.vx + (gx - c.px) * 0.045 * dt) * Math.pow(0.84, dt);
      c.vy = (c.vy + (gy - c.py) * 0.045 * dt) * Math.pow(0.84, dt);
      c.vr = (c.vr + (gr - c.pr) * 0.05 * dt) * Math.pow(0.84, dt);
      c.px += c.vx * dt; c.py += c.vy * dt; c.pr += c.vr * dt;
      c.tx3 += (tiltX - c.tx3) * 0.1 * dt; c.ty3 += (tiltY - c.ty3) * 0.1 * dt;
      c.inner.style.transform =
        `translate3d(${c.px.toFixed(2)}px, ${c.py.toFixed(2)}px, 0) rotate(${c.pr.toFixed(3)}deg) ` +
        `perspective(900px) rotateX(${c.tx3.toFixed(2)}deg) rotateY(${c.ty3.toFixed(2)}deg)`;
    }
    if (visible && !document.hidden) raf = requestAnimationFrame(step);
  }
  const kick = () => { if (!raf && visible && !document.hidden) { last = 0; raf = requestAnimationFrame(step); } };

  if (!reduced.matches) {
    new IntersectionObserver(([e]) => { visible = e.isIntersecting; kick(); }).observe(hero);
    document.addEventListener('visibilitychange', kick);
    hero.addEventListener('pointermove', e => {
      if (e.pointerType !== 'mouse') return;
      const r = hero.getBoundingClientRect();
      ptr.x = e.clientX; ptr.y = e.clientY; ptr.inside = true;
      ptr.nx = (e.clientX - r.left) / r.width * 2 - 1;
      ptr.ny = (e.clientY - r.top) / r.height * 2 - 1;
    }, { passive: true });
    hero.addEventListener('pointerleave', () => { ptr.inside = false; ptr.nx = 0; ptr.ny = 0; hovered = null; });
    deck.addEventListener('pointerover', e => { hovered = cards.find(c => c.el === e.target.closest('.card')) || null; });
    kick();
  }

  let resizeTimer;
  new ResizeObserver(() => {
    clearTimeout(resizeTimer);
    resizeTimer = setTimeout(() => {
      if (busy || Math.abs(deck.clientWidth - size.w) < 2 && Math.abs(deck.clientHeight - size.h) < 2) return;
      layout();
      cards.forEach(c => { c.el.style.transform = placed(c); });
    }, 150);
  }).observe(deck);

  // Re-deal with a new set; rapid clicks only play the latest request.
  let pending = null, running = false;
  async function redeal() {
    if (running) return;
    running = true;
    while (pending) {
      const next = pending; pending = null;
      if (next.list) pool = next.list;
      if (cards.length) await gather();
      build(pick());
      layout();
      await play();
    }
    running = false;
  }

  shuffleButton.addEventListener('click', () => { pending = { list: null }; redeal(); });

  pending = { list: null };
  redeal();

  return {
    show(list) {
      if (!list.length) return;
      pending = { list };
      redeal();
    },
  };
}
