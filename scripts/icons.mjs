// Renders the PNG and ICO favicons from favicon.svg. Run once after changing the SVG:
// node scripts/icons.mjs
import { readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const svg = await readFile(path.join(root, 'favicon.svg'), 'utf8');
// Home-screen icons get a full-bleed square, the OS rounds the corners itself.
const square = svg.replace(/<rect width="64" height="64" rx="[^"]*"/, '<rect width="64" height="64"');
const png = (src, size) => sharp(Buffer.from(src), { density: Math.ceil(72 * size / 64) * 2 }).resize(size, size).png({ compressionLevel: 9 }).toBuffer();

const out = {
  'icons/favicon-16.png': await png(svg, 16),
  'icons/favicon-32.png': await png(svg, 32),
  'icons/icon-192.png': await png(svg, 192),
  'icons/icon-512.png': await png(svg, 512),
  'apple-touch-icon.png': await png(square, 180),
};
for (const [file, buf] of Object.entries(out)) await writeFile(path.join(root, file), buf);

// favicon.ico with embedded 16 and 32 px PNGs
const imgs = [[16, out['icons/favicon-16.png']], [32, out['icons/favicon-32.png']], [48, await png(svg, 48)]];
const head = Buffer.alloc(6 + 16 * imgs.length);
head.writeUInt16LE(1, 2); head.writeUInt16LE(imgs.length, 4);
let offset = head.length;
imgs.forEach(([size, buf], i) => {
  const e = 6 + 16 * i;
  head.writeUInt8(size, e); head.writeUInt8(size, e + 1);
  head.writeUInt16LE(1, e + 4); head.writeUInt16LE(32, e + 6);
  head.writeUInt32LE(buf.length, e + 8); head.writeUInt32LE(offset, e + 12);
  offset += buf.length;
});
await writeFile(path.join(root, 'favicon.ico'), Buffer.concat([head, ...imgs.map(([, b]) => b)]));
console.log('Icons geschrieben');
