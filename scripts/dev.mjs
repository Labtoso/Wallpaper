// Local preview: builds into dist/, serves it and rebuilds when assets/ or the site changes.
import { createServer } from 'node:http';
import { createReadStream, watch } from 'node:fs';
import { stat } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from './build.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const dist = path.join(root, 'dist');
const port = Number(process.env.PORT) || 4173;
const types = {
  '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8', '.js': 'text/javascript; charset=utf-8',
  '.json': 'application/json', '.svg': 'image/svg+xml', '.webp': 'image/webp', '.png': 'image/png', '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg', '.gif': 'image/gif', '.avif': 'image/avif', '.woff2': 'font/woff2', '.zip': 'application/zip',
};

let building = null, again = false;
async function rebuild() {
  if (building) { again = true; return; }
  building = build().catch(error => console.error('Build fehlgeschlagen:', error.message));
  await building;
  building = null;
  if (again) { again = false; rebuild(); }
}
await rebuild();

let timer;
for (const dir of ['assets', 'src', 'content', 'admin']) {
  watch(path.join(root, dir), { recursive: true }, () => { clearTimeout(timer); timer = setTimeout(rebuild, 400); });
}
watch(path.join(root, 'index.html'), () => { clearTimeout(timer); timer = setTimeout(rebuild, 400); });

createServer(async (req, res) => {
  await building;
  const url = new URL(req.url, 'http://x');
  let file = path.join(dist, decodeURIComponent(url.pathname));
  if (!file.startsWith(dist)) { res.writeHead(403).end(); return; }
  try {
    if ((await stat(file)).isDirectory()) file = path.join(file, 'index.html');
    const info = await stat(file);
    res.writeHead(200, { 'content-type': types[path.extname(file).toLowerCase()] || 'application/octet-stream', 'content-length': info.size, 'cache-control': 'no-cache' });
    createReadStream(file).pipe(res);
  } catch {
    try {
      const fallback = path.join(dist, '404.html');
      res.writeHead(404, { 'content-type': 'text/html; charset=utf-8' });
      createReadStream(fallback).pipe(res);
    } catch { res.writeHead(404).end(); }
  }
}).listen(port, '127.0.0.1', () => console.log(`Vorschau: http://127.0.0.1:${port}`));
