// Turns a normalized CLIP image embedding into a short German title.
// Shared by the browser worker and the CI self-test.
export function describe(img, labels) {
  const score = list => list.map(([de, e]) => [de, labels.scale * e.reduce((s, x, i) => s + x * img[i], 0)]);
  const softmax = rows => {
    const m = Math.max(...rows.map(r => r[1]));
    const ex = rows.map(([d, v]) => [d, Math.exp(v - m)]);
    const sum = ex.reduce((s, r) => s + r[1], 0);
    return ex.map(([d, v]) => [d, v / sum]).sort((a, b) => b[1] - a[1]);
  };
  const [subject, p] = softmax(score(labels.subjects))[0];
  const [cond, pc] = softmax(score(labels.conditions))[0];
  // "Schneeberge im Schnee" or "Sternenhimmel bei Nacht" would say the same twice
  const SAME = { 'bei Nacht': /nacht|stern|mond|milch|nordlicht|lichter/i, 'im Abendrot': /abendrot/i, 'im Schnee': /schnee|winter|eis/i, 'im Regen': /regen/i, 'im Nebel': /nebel/i };
  const title = cond && pc > 0.75 && !subject.includes(' ') && !SAME[cond]?.test(subject) ? `${subject} ${cond}` : subject;
  return { title, confidence: Math.round(p * 100) / 100 };
}
export const unit = v => { const n = Math.hypot(...v) || 1; return v.map(x => x / n); };
