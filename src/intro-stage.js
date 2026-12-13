// Home: one motif fills the stage with a slow camera move (Ken Burns).
// Every few seconds the next one wipes in, the title rolls up, a thin line
// shows the time to the next picture. Thumbnails below jump directly.
const { gsap, ScrollTrigger } = window;

const label = n => `${n} ${n === 1 ? 'Motiv' : 'Motive'}`;
const pad = n => String(n).padStart(2, '0');

export function intro({ hero, deck, counter, shuffleButton, motifs, onOpen, reduced, speed = 1, switchSpeed = 1 }) {
  if (!motifs.length) { hero.hidden = true; return { show() {} }; }
  const BEAT = 6 / speed;

  const stage = document.createElement('div');
  stage.className = 'st';
  stage.innerHTML = '<div class="st-layers"></div><div class="st-shade"></div><div class="st-cap"><span class="st-no num"></span><span class="st-title"><span></span></span><span class="st-pack"></span></div><div class="st-line"><i></i></div><div class="st-thumbs"></div>';
  deck.replaceChildren(stage);
  const layers = stage.querySelector('.st-layers');
  const no = stage.querySelector('.st-no');
  const title = stage.querySelector('.st-title > span');
  const pack = stage.querySelector('.st-pack');
  const line = stage.querySelector('.st-line i');
  const thumbs = stage.querySelector('.st-thumbs');

  let pool = gsap.utils.shuffle([...motifs]), i = -1, current = null, timer = null, busy = false;

  function layer(m) {
    const v = m.wide || m.primary;
    const el = document.createElement('div');
    el.className = 'st-layer';
    el.style.setProperty('--c', v.average);
    const img = new Image();
    img.alt = ''; img.decoding = 'sync'; img.draggable = false;
    img.src = v.preview;
    el.append(img);
    return { el, img, m };
  }

  function drawThumbs() {
    const n = Math.min(pool.length, deck.clientWidth < 700 ? 4 : 7);
    thumbs.replaceChildren(...Array.from({ length: n }, (_, k) => {
      const m = pool[(i + 1 + k) % pool.length];
      const v = m.wide || m.primary;
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'st-thumb';
      b.style.setProperty('--c', v.average);
      b.setAttribute('aria-label', `${m.title} zeigen`);
      const img = new Image(); img.decoding = 'sync'; img.src = v.thumb; img.alt = '';
      b.append(img);
      b.addEventListener('click', e => { e.stopPropagation(); go((i + 1 + k) % pool.length); });
      return b;
    }));
    gsap.fromTo(thumbs.children, { autoAlpha: 0, y: 12 }, { autoAlpha: 1, y: 0, duration: 0.6, stagger: 0.04, ease: 'power3.out' });
  }

  let queuedCategory = null;
  async function go(to, first = false, category = false) {
    if (busy) return;
    busy = true;
    timer?.kill();
    i = (to + pool.length) % pool.length;
    const next = layer(pool[i]);
    layers.append(next.el);
    await next.img.decode().catch(() => {});
    const prev = current;
    current = next;
    const tl = gsap.timeline().timeScale(first ? speed : category ? switchSpeed : 1);
    if (reduced.matches) tl.set(next.el, { clipPath: 'none' });
    else {
      tl.fromTo(next.el, { clipPath: first ? 'inset(50% 50% 50% 50%)' : 'inset(0% 0% 0% 100%)' }, { clipPath: 'inset(0% 0% 0% 0%)', duration: first ? 1.6 : 1.4, ease: 'expo.inOut' }, 0);
      if (prev) tl.to(prev.img, { xPercent: -8, duration: 1.4, ease: 'expo.inOut' }, 0);
      gsap.fromTo(next.img, { scale: 1.16, xPercent: 3 }, { scale: 1.02, xPercent: -2, duration: BEAT + 2.5, ease: 'none' });
      tl.to(title, { yPercent: -110, duration: 0.45, ease: 'power3.in' }, 0.1);
    }
    tl.add(() => {
      title.textContent = next.m.title;
      pack.textContent = next.m.packInfo?.name || '';
      no.textContent = `${pad(i + 1)} / ${pad(pool.length)}`;
      stage.setAttribute('aria-label', `${next.m.title} öffnen`);
    }, reduced.matches ? 0 : 0.55);
    if (!reduced.matches) tl.fromTo(title, { yPercent: 110 }, { yPercent: 0, duration: 0.9, ease: 'expo.out' }, 0.56).fromTo(pack, { autoAlpha: 0 }, { autoAlpha: 1, duration: 0.6 }, 0.7);
    await tl.then();
    if (prev) prev.el.remove();
    drawThumbs();
    busy = false;
    if (queuedCategory) {
      const next = queuedCategory; queuedCategory = null;
      selectCategory(next);
      return;
    }
    if (!reduced.matches) {
      gsap.fromTo(line, { scaleX: 0 }, { scaleX: 1, duration: BEAT, ease: 'none', overwrite: true });
      timer = gsap.delayedCall(BEAT, () => (document.hidden || hero.getBoundingClientRect().bottom < 0 ? timer.restart(true) : go(i + 1)));
    }
  }

  stage.addEventListener('click', e => { if (current && !e.target.closest('.st-thumb')) onOpen(current.m.slug, current.el); });
  stage.setAttribute('role', 'button');
  stage.tabIndex = 0;
  stage.addEventListener('keydown', e => { if (e.key === 'Enter') stage.click(); });

  if (!reduced.matches) {
    ScrollTrigger.create({ trigger: hero, start: 'top top', end: 'bottom top', scrub: 0.5, onUpdate: self => { stage.style.setProperty('--sp', self.progress.toFixed(3)); } });
  }

  shuffleButton?.addEventListener('click', () => { pool = gsap.utils.shuffle([...pool]); go(0); });
  counter.textContent = label(pool.length);
  go(0, true).then(() => hero.classList.add('ready'));
  function selectCategory(list) {
    pool = gsap.utils.shuffle([...list]);
    counter.textContent = label(pool.length);
    go(0, false, true);
  }
  return {
    show(list) {
      if (!list.length) return;
      if (busy) queuedCategory = list;
      else selectCategory(list);
    },
  };
}
