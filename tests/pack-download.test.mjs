import { test } from 'node:test';
import assert from 'node:assert/strict';
import { originalPackZip } from '../src/export.js';
import { crc32 } from '../scripts/zip.mjs';

test('browser ZIP preserves original bytes and nested Unicode names without a prebuilt zip', async () => {
  const payloads = [Buffer.from('test first source'), Buffer.from([255, 0, 5, 120])];
  const files = payloads.map((b, i) => ({
    name: 'image.png',
    packPath: i === 0 ? 'Grün/image.png' : 'Anders/image.png',
    src: `data:application/octet-stream;base64,${b.toString('base64')}`,
  }));
  const progress = [];
  const archive = Buffer.from(await (await originalPackZip(files, p => progress.push(p))).arrayBuffer());
  let offset = archive.readUInt32LE(archive.length - 6);
  assert.equal(archive.readUInt16LE(archive.length - 12), 2);
  for (const [i, file] of files.entries()) {
    assert.equal(archive.readUInt32LE(offset), 0x02014b50);
    const len = archive.readUInt16LE(offset + 28);
    assert.equal(archive.subarray(offset + 46, offset + 46 + len).toString(), file.packPath);
    assert.equal(archive.readUInt32LE(offset + 16), crc32(payloads[i]));
    const header = archive.readUInt32LE(offset + 42);
    const start = header + 30 + archive.readUInt16LE(header + 26);
    assert.deepEqual(archive.subarray(start, start + payloads[i].length), payloads[i]);
    offset += 46 + len;
  }
  assert.equal(progress[0], 0);
  assert.equal(progress.at(-1), 1);
  await assert.rejects(originalPackZip([{name: '../image.png', src: files[0].src}]), /Ungültiger Name/);
});
