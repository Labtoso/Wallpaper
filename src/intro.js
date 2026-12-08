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
    busy = true; ready = false;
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
    ready = true; busy = false;
    hero.classList.add('ready');
  }

  async function gather() {
    busy = true; ready = false;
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

  // pointer parallax + scroll drift
  let mx = 0, my = 0, tx = 0, ty = 0, raf = 0;
  const frame = () => {
    mx += (tx - mx) * 0.07; my += (ty - my) * 0.07;
    const scroll = Math.min(window.scrollY, size.h * 1.2);
    for (const c of cards) {
      const lift = scroll * (c.depth - 0.3) * 0.55;
      c.inner.style.transform = `translate3d(${mx * c.depth * -26}px, ${my * c.depth * -18 - lift}px, 0)`;
    }
    raf = Math.abs(tx - mx) > 0.001 || Math.abs(ty - my) > 0.001 ? requestAnimationFrame(frame) : 0;
  };
  const kick = () => { if (!raf) raf = requestAnimationFrame(frame); };
  hero.addEventListener('pointermove', e => {
    if (e.pointerType !== 'mouse') return;
    const r = hero.getBoundingClientRect();
    tx = (e.clientX - r.left) / r.width * 2 - 1;
    ty = (e.clientY - r.top) / r.height * 2 - 1;
    kick();
  }, { passive: true });
  hero.addEventListener('pointerleave', () => { tx = 0; ty = 0; kick(); });
  window.addEventListener('scroll', () => { if (window.scrollY < size.h * 1.3) { raf = raf || requestAnimationFrame(frame); } }, { passive: true });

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
