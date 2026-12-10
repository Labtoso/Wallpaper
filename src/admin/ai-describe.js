// Turns a normalized CLIP image embedding into a short English title.
// Stage 1 finds the source (a game, a photo, art), stage 2 the subject from
// the list for that source, plus a time of day / weather when clearly visible.
// Shared by the browser worker and the CI self-test.
const softmax = (rows, scale) => {
  const v = rows.map(r => scale * r.score);
  const m = Math.max(...v);
  const ex = v.map(x => Math.exp(x - m));
  const sum = ex.reduce((s, x) => s + x, 0);
  return rows.map((r, i) => ({ ...r, p: ex[i] / sum })).sort((a, b) => b.p - a.p);
};
const dot = (a, b) => a.reduce((s, x, i) => s + x * b[i], 0);
// a condition is left out when the subject already says it
const SAME = { 'at Night': /night|star|moon|milky|aurora|northern|neon|deep dark/i, 'at Sunset': /sunset/i, 'in Snow': /snow|ice|frozen|winter|igloo/i, 'in the Rain': /rain/i, 'in Fog': /fog/i };

export function describe(img, labels) {
  const sources = softmax(labels.sources.map(([key, prefix, e]) => ({ key, prefix, score: dot(e, img) })), labels.scale);
  // Minecraft is by far the most common source here and CLIP knows it well:
  // it wins whenever it is a serious candidate; other games need a clear lead.
  const mc = sources.find(r => r.key === 'minecraft');
  const src = sources[0];
  const game = mc.p > 0.2 ? mc : src.prefix && src.p > 0.6 ? src : null;
  const set = game?.key === 'minecraft' ? labels.sets.minecraft : labels.sets.generic;
  const subject = softmax(set.map(([title, e]) => ({ title, score: dot(e, img) })), labels.scale)[0];
  const cond = softmax(labels.conditions.map(([title, e]) => ({ title, score: dot(e, img) })), labels.scale)[0];
  const useCond = cond.title && cond.p > 0.7 && !SAME[cond.title]?.test(subject.title);
  const title = [game?.prefix, subject.title, useCond ? cond.title : ''].filter(Boolean).join(' ');
  return { title, source: game?.prefix || '', confidence: Math.round(subject.p * 100) / 100, debug: sources.slice(0, 2).map(r => `${r.key} ${Math.round(r.p * 100)}`).join('/') };
}
export const unit = v => { const n = Math.hypot(...v) || 1; return v.map(x => x / n); };
