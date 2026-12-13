// Image export in the browser: resize, crop or fit, convert format, build ZIPs.

// Aspect first, then one of three resolutions.
export const ASPECTS = [
  { id: 'original', label: 'Original' },
  { id: 'phone', label: 'Smartphone', res: [{ w: 720, h: 1600, label: 'HD+' }, { w: 1080, h: 2400, label: 'Full HD+' }, { w: 1440, h: 3200, label: 'QHD+' }] },
  { id: 'desktop', label: 'Desktop', res: [{ w: 1920, h: 1080, label: 'Full HD' }, { w: 2560, h: 1440, label: 'QHD' }, { w: 3840, h: 2160, label: '4K' }] },
  { id: '43', label: '4:3', res: [{ w: 1600, h: 1200, label: 'UXGA' }, { w: 2048, h: 1536, label: 'QXGA' }, { w: 2732, h: 2048, label: 'Tablet' }] },
];

export const FORMATS = [
  { id: 'keep', label: 'Wie Original' },
  { id: 'jpg', label: 'JPG', mime: 'image/jpeg', q: 0.93 },
  { id: 'png', label: 'PNG', mime: 'image/png' },
  { id: 'webp', label: 'WebP', mime: 'image/webp', q: 0.92 },
];

const MAX_SIDE = 8192;

export function targetSize(opts) {
  const a = ASPECTS.find(x => x.id === opts.size);
  return a && a.res ? a.res[Math.min(opts.res ?? 1, a.res.length - 1)] : null;
}

// Picks the variant whose aspect ratio is closest to the target, then the largest.
export function bestVariant(variants, target) {
  if (!target) return variants[0];
  const want = Math.log(target.w / target.h);
  return [...variants].sort((a, b) =>
    Math.abs(Math.log(a.width / a.height) - want) - Math.abs(Math.log(b.width / b.height) - want) ||
    b.width * b.height - a.width * a.height)[0];
}

// Source rectangle for "cover" with a focus point (0..1) or "contain".
export function layout(sw, sh, tw, th, mode = 'fill', focus = { x: 0.5, y: 0.5 }, zoom = 1) {
  if (mode === 'fit') {
    const s = Math.min(tw / sw, th / sh);
    const w = sw * s, h = sh * s;
    return { src: { x: 0, y: 0, w: sw, h: sh }, dst: { x: (tw - w) / 2, y: (th - h) / 2, w, h } };
  }
  const s = Math.max(tw / sw, th / sh) * Math.max(1, zoom);
  const w = tw / s, h = th / s;
  const x = Math.min(Math.max(focus.x * sw - w / 2, 0), sw - w);
  const y = Math.min(Math.max(focus.y * sh - h / 2, 0), sh - h);
  return { src: { x, y, w, h }, dst: { x: 0, y: 0, w: tw, h: th } };
}

export function outputFormat(variant, formatId) {
  if (formatId !== 'keep') return FORMATS.find(f => f.id === formatId);
  const own = { jpg: 'jpg', jpeg: 'jpg', png: 'png', webp: 'webp' }[variant.format] || 'jpg';
  return FORMATS.find(f => f.id === own);
}

export function isPassthrough(opts) {
  return opts.size === 'original' && opts.format === 'keep';
}

export function fileName(base, w, h, ext) {
  return `${base}-${w}x${h}.${ext}`;
}

export async function fetchBlob(url, onProgress) {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`Datei nicht erreichbar (${res.status})`);
  const total = Number(res.headers.get('content-length')) || 0;
  if (!res.body || !total || !onProgress) return res.blob();
  const reader = res.body.getReader();
  const chunks = [];
  let loaded = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    chunks.push(value); loaded += value.length;
    onProgress(loaded / total);
  }
  return new Blob(chunks, { type: res.headers.get('content-type') || '' });
}

async function decode(blob) {
  if ('createImageBitmap' in window) {
    try { return await createImageBitmap(blob); } catch { /* fall through */ }
  }
  const url = URL.createObjectURL(blob);
  const img = new Image();
  img.src = url;
  try { await img.decode(); return img; } finally { URL.revokeObjectURL(url); }
}

// Renders one variant. Returns { blob, name, w, h }.
export async function render(variant, opts, base, onProgress = () => {}) {
  const blob = await fetchBlob(variant.src, p => onProgress(p * 0.7));
  const format = outputFormat(variant, opts.format);
  const target = targetSize(opts) || { w: variant.width, h: variant.height };
  const tw = Math.max(1, Math.min(MAX_SIDE, Math.round(target.w)));
  const th = Math.max(1, Math.min(MAX_SIDE, Math.round(target.h)));
  const image = await decode(blob);
  onProgress(0.8);
  const sw = image.naturalWidth || image.width, sh = image.naturalHeight || image.height;
  const { src, dst } = layout(sw, sh, tw, th, opts.mode, opts.focus, opts.zoom);
  const canvas = document.createElement('canvas');
  canvas.width = tw; canvas.height = th;
  const ctx = canvas.getContext('2d', { alpha: format.id === 'png' });
  if (!ctx) throw new Error('Der Browser kann dieses Bild nicht erzeugen.');
  if (opts.mode === 'fit' || format.id !== 'png') { ctx.fillStyle = opts.background || '#000'; ctx.fillRect(0, 0, tw, th); }
  ctx.imageSmoothingEnabled = true; ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(image, src.x, src.y, src.w, src.h, dst.x, dst.y, dst.w, dst.h);
  if (image.close) image.close();
  const out = await new Promise(resolve => canvas.toBlob(resolve, format.mime, format.q));
  canvas.width = canvas.height = 0;
  if (!out) throw new Error('Das Bild ist für diesen Browser zu groß. Bitte eine kleinere Größe wählen.');
  // Safari silently falls back to PNG when WebP encoding is not supported.
  const ext = out.type === 'image/jpeg' ? 'jpg' : out.type === 'image/webp' ? 'webp' : 'png';
  onProgress(1);
  return { blob: out, name: fileName(base, tw, th, ext), w: tw, h: th };
}

export function save(blob, name) {
  const url = URL.createObjectURL(blob);
  saveUrl(url, name);
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}

export function saveUrl(url, name) {
  const a = document.createElement('a');
  a.href = url; a.download = name; a.rel = 'noopener';
  document.body.append(a); a.click(); a.remove();
}

// ---- ZIP (stored) ----
const TABLE = Uint32Array.from({ length: 256 }, (_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});
function crc32(bytes) {
  let c = 0xffffffff;
  for (let i = 0; i < bytes.length; i++) c = TABLE[(c ^ bytes[i]) & 255] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

export function zip(entries) {
  const enc = new TextEncoder();
  const parts = [], central = [];
  let offset = 0;
  for (const { name, bytes } of entries) {
    const n = enc.encode(name);
    const crc = crc32(bytes);
    const local = new DataView(new ArrayBuffer(30));
    local.setUint32(0, 0x04034b50, true); local.setUint16(4, 20, true); local.setUint16(6, 0x0800, true);
    local.setUint16(12, 0x21, true); local.setUint32(14, crc, true);
    local.setUint32(18, bytes.length, true); local.setUint32(22, bytes.length, true); local.setUint16(26, n.length, true);
    const head = new DataView(new ArrayBuffer(46));
    head.setUint32(0, 0x02014b50, true); head.setUint16(4, 20, true); head.setUint16(6, 20, true); head.setUint16(8, 0x0800, true);
    head.setUint16(14, 0x21, true); head.setUint32(16, crc, true); head.setUint32(20, bytes.length, true); head.setUint32(24, bytes.length, true);
    head.setUint16(28, n.length, true); head.setUint32(42, offset, true);
    parts.push(local, n, bytes); central.push(head, n);
    offset += 30 + n.length + bytes.length;
    if (offset > 0xffffffff) throw new Error('Das ZIP würde größer als 4 GB.');
  }
  let size = 0;
  for (const c of central) size += c.byteLength;
  const end = new DataView(new ArrayBuffer(22));
  end.setUint32(0, 0x06054b50, true); end.setUint16(8, entries.length, true); end.setUint16(10, entries.length, true);
  end.setUint32(12, size, true); end.setUint32(16, offset, true);
  return new Blob([...parts, ...central, end], { type: 'application/zip' });
}

// Pages hosts the originals only. Assemble the same lossless archive on demand.
export async function originalPackZip(variants, onProgress = () => {}) {
  const sources = variants.map(variant => {
    const name = variant.packPath || variant.name;
    if (!name || name.includes('\\') || name.split('/').some(part => !part || part === '.' || part === '..')) {
      throw new Error('Ungültiger Name im ZIP.');
    }
    return { name, url: variant.src };
  });
  const entries = Array(sources.length);
  const loaded = sources.map(() => 0);
  let next = 0, done = 0, total = 0, failed = false;
  const report = () => onProgress(sources.length ? total / sources.length : 1, done);
  report();
  const worker = async () => {
    while (!failed && next < sources.length) {
      const i = next++;
      const { name, url } = sources[i];
      const progress = (p, finished = false) => {
        if (failed) return;
        total += p - loaded[i];
        loaded[i] = p;
        if (finished) done++;
        report();
      };
      try {
        const blob = await fetchBlob(url, p => progress(p));
        entries[i] = { name, bytes: new Uint8Array(await blob.arrayBuffer()) };
        progress(1, true);
      } catch (error) {
        failed = true;
        throw new Error(name + ': ' + (error.message || 'Download fehlgeschlagen'), { cause: error });
      }
    }
  };
  await Promise.all(Array.from({ length: Math.min(3, sources.length) }, worker));
  return zip(entries);
}
