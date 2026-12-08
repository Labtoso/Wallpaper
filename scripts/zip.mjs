// Minimal ZIP writer (stored, no compression: images are already compressed).
import { open, readFile, mkdir } from 'node:fs/promises';
import path from 'node:path';

const TABLE = Uint32Array.from({ length: 256 }, (_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});

export function crc32(bytes) {
  let c = 0xffffffff;
  for (let i = 0; i < bytes.length; i++) c = TABLE[(c ^ bytes[i]) & 255] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

export async function writeZip(target, entries) {
  if (entries.length > 0xffff) throw new Error('Ein Pack darf höchstens 65535 Dateien enthalten.');
  await mkdir(path.dirname(target), { recursive: true });
  const handle = await open(target, 'w');
  const central = [];
  let offset = 0;
  const write = async buffer => { await handle.write(buffer, 0, buffer.length, offset); offset += buffer.length; };
  try {
    for (const entry of entries) {
      if (entry.name.split('/').some(part => part === '..' || part === '') ) throw new Error(`Ungültiger Name im ZIP: ${entry.name}`);
      const name = Buffer.from(entry.name, 'utf8');
      const data = await readFile(entry.file);
      if (offset + data.length + 30 + name.length > 0xffffffff) throw new Error('ZIP-Packs über 4 GB werden nicht unterstützt.');
      const crc = crc32(data);
      const local = Buffer.alloc(30);
      local.writeUInt32LE(0x04034b50, 0); local.writeUInt16LE(20, 4); local.writeUInt16LE(0x0800, 6);
      local.writeUInt16LE(0x21, 12); local.writeUInt32LE(crc, 14);
      local.writeUInt32LE(data.length, 18); local.writeUInt32LE(data.length, 22); local.writeUInt16LE(name.length, 26);
      const head = Buffer.alloc(46);
      head.writeUInt32LE(0x02014b50, 0); head.writeUInt16LE(20, 4); head.writeUInt16LE(20, 6); head.writeUInt16LE(0x0800, 8);
      head.writeUInt16LE(0x21, 14); head.writeUInt32LE(crc, 16); head.writeUInt32LE(data.length, 20); head.writeUInt32LE(data.length, 24);
      head.writeUInt16LE(name.length, 28); head.writeUInt32LE(offset, 42);
      central.push(head, name);
      await write(local); await write(name); await write(data);
    }
    const start = offset;
    for (const part of central) await write(part);
    const end = Buffer.alloc(22);
    end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(entries.length, 8); end.writeUInt16LE(entries.length, 10);
    end.writeUInt32LE(offset - start, 12); end.writeUInt32LE(start, 16);
    await write(end);
  } finally {
    await handle.close();
  }
  return offset;
}
