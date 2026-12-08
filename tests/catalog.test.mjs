import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, writeFile, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { baseName, humanTitle, slugify, scan } from '../scripts/catalog.mjs';
import { writeZip, crc32 } from '../scripts/zip.mjs';
import { colorFamily, palette } from '../scripts/build.mjs';

test('size suffixes are stripped to find variants', () => {
  assert.equal(baseName('wallpaper_minecraft_beach_3840x2160.png'), 'wallpaper_minecraft_beach');
  assert.equal(baseName('wallpaper_minecraft_beach_1140x2560.png'), 'wallpaper_minecraft_beach');
  assert.equal(baseName('SS_Cherry_Wallpaper_04_9x16.png'), 'SS_Cherry_Wallpaper_04');
  assert.equal(baseName('Berg-mobile.jpg'), 'Berg');
  assert.equal(baseName('1015-full.jpg'), '1015');
  assert.equal(baseName('4k.jpg'), '4k');
});

test('titles drop noise and pack words', () => {
  assert.equal(humanTitle('wallpaper_minecraft_warm_ocean', 'Minecraft Cozy Scenes'), 'Warm Ocean');
  assert.equal(humanTitle('nebel-im-wald', ''), 'Nebel Im Wald');
  assert.equal(slugify('Grüne Weite!'), 'gruene-weite');
});

test('scan groups variants, skips thumbs and hidden files, reads sources.json', async () => {
  const dir = await mkdtemp(path.join(tmpdir(), 'wp-'));
  try {
    const a = path.join(dir, 'assets');
    await mkdir(path.join(a, 'Wald', 'Extra'), { recursive: true });
    await mkdir(path.join(a, '.versteckt'), { recursive: true });
    for (const f of ['Wald/Nebel_3840x2160.jpg', 'Wald/Nebel_1080x2400.jpg', 'Wald/Extra/Moos.png', '1-full.jpg', '1-thumb.jpg', '.versteckt/x.jpg', 'Wald/notiz.txt']) {
      await writeFile(path.join(a, f), 'x');
    }
    await writeFile(path.join(a, 'Wald', 'sources.json'), JSON.stringify({ 'Nebel_3840x2160.jpg': { title: 'Morgennebel', author: 'Ich' } }));
    const { packs, motifs } = await scan(a);
    assert.deepEqual(packs.map(p => p.name), ['Wald', 'Sammlung']);
    assert.deepEqual(motifs.map(m => m.title), ['Moos', 'Morgennebel', '1']);
    const nebel = motifs.find(m => m.title === 'Morgennebel');
    assert.equal(nebel.files.length, 2);
    assert.equal(nebel.author, 'Ich');
    assert.equal(nebel.pack, 'wald');
    assert.ok(!motifs.some(m => m.files.some(f => f.rel.includes('thumb') || f.rel.includes('versteckt'))));
  } finally { await rm(dir, { recursive: true, force: true }); }
});

test('zip is readable and CRCs match', async () => {
  const dir = await mkdtemp(path.join(tmpdir(), 'wpz-'));
  try {
    await writeFile(path.join(dir, 'a.bin'), Buffer.from('hallo welt'));
    await writeFile(path.join(dir, 'b.bin'), Buffer.alloc(5000, 7));
    const target = path.join(dir, 'out.zip');
    await writeZip(target, [{ file: path.join(dir, 'a.bin'), name: 'Grün/a.bin' }, { file: path.join(dir, 'b.bin'), name: 'b.bin' }]);
    const zip = await readFile(target);
    const end = zip.length - 22;
    assert.equal(zip.readUInt32LE(end), 0x06054b50);
    assert.equal(zip.readUInt16LE(end + 10), 2);
    let at = zip.readUInt32LE(end + 16);
    const names = [];
    for (let i = 0; i < 2; i++) {
      assert.equal(zip.readUInt32LE(at), 0x02014b50);
      const crc = zip.readUInt32LE(at + 16), size = zip.readUInt32LE(at + 24), n = zip.readUInt16LE(at + 28), local = zip.readUInt32LE(at + 42);
      const name = zip.subarray(at + 46, at + 46 + n).toString();
      const ln = zip.readUInt16LE(local + 26);
      const data = zip.subarray(local + 30 + ln, local + 30 + ln + size);
      assert.equal(crc32(data), crc);
      names.push(name);
      at += 46 + n;
    }
    assert.deepEqual(names, ['Grün/a.bin', 'b.bin']);
    await assert.rejects(writeZip(path.join(dir, 'bad.zip'), [{ file: path.join(dir, 'a.bin'), name: '../a' }]));
  } finally { await rm(dir, { recursive: true, force: true }); }
});

test('colour families', () => {
  assert.equal(colorFamily([200, 40, 40]), 'rot');
  assert.equal(colorFamily([30, 80, 200]), 'blau');
  assert.equal(colorFamily([120, 120, 120]), 'neutral');
  const px = Buffer.from([10, 10, 10, 10, 10, 10, 10, 10, 10, 230, 120, 20]);
  assert.equal(colorFamily(palette(px).dominant), 'orange');
});
