import { test } from 'node:test';
import assert from 'node:assert/strict';
import { resolveSettings, categoryTree, subtree, applyScheme, applyTitle, summarize, safeName, newId, numberDuplicates } from '../src/shared.js';
import { pageHtml } from '../scripts/pages.mjs';
import { THEMES, palette, paletteCss, contrast } from '../src/palette.js';

test('every colour theme keeps text readable in both looks', () => {
  for (const design of [...THEMES.map(t => ({ palette: t[0] })), ...['#4f8a8b', '#ffff00', '#000000', '#ffffff', '#0000ff', '#808080'].map(c => ({ palette: 'custom', custom: c }))]) {
    const p = palette(design);
    for (const mode of ['dark', 'light']) {
      const q = p[mode];
      const at = `${design.palette} ${design.custom || ''} ${mode}`;
      assert.ok(contrast(q.ink, q.bg) >= 12, `ink ${at}`);
      assert.ok(contrast(q.mute, q.bg) >= 4.5, `mute ${at}`);
      assert.ok(contrast(q.accent, q.bg) >= 4.5, `accent ${at}`);
      assert.ok(contrast(q['accent-ink'], q.accent) >= 4.5, `accent-ink ${at}`);
    }
  }
  assert.match(paletteCss({ palette: 'fjord' }), /^\[data-theme='dark'\]\{--bg:#[0-9a-f]{6};.*--accent:var\(--accent-custom,#[0-9a-f]{6}\)/);
  assert.deepEqual(palette({ palette: 'custom', custom: 'kaputt' }), palette({}));
});

test('settings fall back to defaults and reject bad values', () => {
  const s = resolveSettings({ intro: { style: 'ring', speed: 9 }, design: { palette: 'neon', custom: 'red' }, banner: { link: 'javascript:alert(1)' }, extra: 1 });
  assert.equal(s.intro.style, 'ring');
  assert.equal(s.intro.speed, 2);
  assert.equal(s.design.palette, 'canyon');
  assert.equal(s.design.custom, '#4f8a8b');
  assert.equal(s.banner.link, '');
  assert.equal(s.gallery.layout, 'sheet');
  assert.equal(s.extra, undefined);
  assert.equal(resolveSettings({}).intro.style, 'wall');
});

test('categories nest by parent and build paths', () => {
  const t = categoryTree([
    { id: 'mc', name: 'Minecraft', parent: '' },
    { id: 'mc-col', name: 'Collectibles', parent: 'mc' },
    { id: 'loop', name: 'Loop', parent: 'loop' },
  ]);
  assert.equal(t.byId.get('mc-col').path, 'minecraft/collectibles');
  assert.deepEqual(subtree(t, 'mc'), ['mc', 'mc-col']);
  assert.equal(t.byId.get('loop').path, 'loop');
  assert.equal(newId('Minecraft', new Set(['minecraft'])), 'minecraft-2');
});

test('naming schemes', () => {
  assert.equal(applyScheme('{pack}-{nr}', { pack: 'Grüne Weite', nr: 3 }), 'gruene-weite-03');
  assert.equal(applyScheme('{name}', { name: 'a/b:c' }), 'abc');
  assert.equal(applyScheme('{ki}-{nr}', { ai: 'Kirschblütenwald bei Nacht', nr: 2 }), 'kirschbluetenwald-bei-nacht-02');
  assert.equal(applyScheme('{ki}', { name: 'IMG_1' }), 'img-1');
  assert.equal(applyTitle('{ki} #{nr}', { ai: 'Schneeberge', nr: 4 }), 'Schneeberge #4');
  assert.equal(applyTitle('{pack} #{nr}', { pack: 'Cozy', nr: 4 }), 'Cozy #4');
  assert.equal(safeName('  ..Pack: <1>  '), 'Pack 1');
});

test('commit messages are generated from changes', () => {
  assert.equal(summarize([{ type: 'pack-add', pack: 'Cozy', count: 12, category: 'Minecraft › Collectibles' }]), 'Pack „Cozy“ mit 12 Bilder in Minecraft › Collectibles hinzugefügt');
  const multi = summarize([{ type: 'images-add', pack: 'A', count: 1 }, { type: 'settings', keys: ['Akzentfarbe'] }]);
  assert.match(multi, /^1 Bild zu „A“ hinzugefügt und 1 weitere Änderung\n\n- /);
  assert.equal(summarize([]), 'Inhalte aktualisiert');
});

test('pages get base, canonical and escaped titles', () => {
  const html = pageHtml('<html lang="de" data-theme="dark"><head><meta charset="utf-8"><title>x</title><meta name="description" content="d"></head></html>', {
    settings: resolveSettings({}), title: 'A "B" <C>', description: 'Text', url: '/pack/a/', image: 'img/x.webp', noindex: true,
  });
  assert.match(html, /<base href="\/">/);
  assert.match(html, /<title>A &quot;B&quot; &lt;C&gt;<\/title>/);
  assert.match(html, /rel="canonical" href="https:\/\/wallpaper.labtoso.de\/pack\/a\/"/);
  assert.match(html, /name="robots" content="noindex"/);
  assert.match(html, /data-intro="wall"/);
});

test('duplicate titles get a number in front', () => {
  assert.deepEqual(numberDuplicates(['Cherry Grove', 'Taiga'], ['Cherry Grove', '', 'Desert']), { titles: ['02 Cherry Grove', '', 'Desert'], renames: [[0, '01 Cherry Grove']] });
  assert.deepEqual(numberDuplicates(['01 Cherry Grove', '02 Cherry Grove'], ['cherry grove']).titles, ['03 cherry grove']);
  assert.deepEqual(numberDuplicates([], ['Taiga', 'Taiga', 'Beach']).titles, ['01 Taiga', '02 Taiga', 'Beach']);
});

// SVG browsing must not show Minecraft motifs even when a mixed pack belongs there.
test('SVG category excludes Minecraft without changing pack membership', async () => {
  const { categoryTree, motifInCategory } = await import('../src/shared.js');
  const tree = categoryTree([
    { id: 'svg-scenes', name: 'SVG Scenes' }, { id: 'sub', name: 'Sub', parent: 'svg-scenes' },
    { id: 'minecraft', name: 'Minecraft' },
  ]);
  const ids = new Set(['svg-scenes', 'sub']);
  assert.ok(motifInCategory({ category: 'sub', title: 'Mountain Lake' }, ids, tree));
  assert.ok(!motifInCategory({ category: 'svg-scenes', title: 'Minecraft Lighthouse' }, ids, tree));
  assert.ok(!motifInCategory({ category: 'sub', title: 'Snowy Plains', tags: ['minecraft'] }, ids, tree));
  assert.ok(!motifInCategory({ category: 'minecraft', title: 'Lighthouse' }, ids, tree));
  assert.ok(motifInCategory({ category: 'minecraft', title: 'Minecraft Lighthouse' }, new Set(['minecraft']), tree));
});
