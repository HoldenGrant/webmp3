import fs from 'node:fs';
import path from 'node:path';
import { parseId3, getId3v2TotalSize } from '../src/id3.js';

const ROOT = path.resolve(import.meta.dirname, '..');
const MUSIC_DIR = path.join(ROOT, 'music');
const MANIFEST_PATH = path.join(MUSIC_DIR, 'manifest.json');
const AUDIO_EXT = /\.(mp3|m4a|wav|ogg|flac|aac|opus|webm)$/i;
const HEAD_SLICE_BYTES = 512 * 1024;
const MAX_ID3_READ_BYTES = 8 * 1024 * 1024;

function walkAudioFiles(dir, baseDir) {
  const results = [];
  if (!fs.existsSync(dir)) return results;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (entry.name.startsWith('.')) continue;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      results.push(...walkAudioFiles(full, baseDir));
    } else if (entry.isFile() && AUDIO_EXT.test(entry.name)) {
      const rel = path.relative(baseDir, full).split(path.sep).join('/');
      results.push({ full, rel, fileName: entry.name });
    }
  }
  return results.sort((a, b) => a.rel.localeCompare(b.rel));
}

function readSlice(fd, offset, length) {
  const buf = Buffer.alloc(length);
  const read = fs.readSync(fd, buf, 0, length, offset);
  return buf.subarray(0, read);
}

function inspectFile(item) {
  const stat = fs.statSync(item.full);
  const fd = fs.openSync(item.full, 'r');
  try {
    const initialSize = Math.min(stat.size, HEAD_SLICE_BYTES);
    let head = readSlice(fd, 0, initialSize);
    const declared = getId3v2TotalSize(head);
    if (declared > initialSize && declared <= MAX_ID3_READ_BYTES && stat.size > initialSize) {
      head = readSlice(fd, 0, Math.min(stat.size, declared));
    }
    const tail = stat.size >= 128 ? readSlice(fd, stat.size - 128, 128) : null;
    const parsed = parseId3(head, item.fileName, tail);
    const extMatch = item.fileName.match(/\.([^.]+)$/);
    return {
      path: item.rel,
      fileName: item.fileName,
      size: stat.size,
      title: parsed.title,
      artist: parsed.artist,
      album: parsed.album,
      trackNumber: parsed.trackNumber,
      format: extMatch ? extMatch[1].toUpperCase() : 'AUDIO',
    };
  } finally {
    fs.closeSync(fd);
  }
}

fs.mkdirSync(MUSIC_DIR, { recursive: true });
const files = walkAudioFiles(MUSIC_DIR, MUSIC_DIR);
const tracks = files.map(inspectFile);

const manifest = {
  generatedAt: new Date().toISOString(),
  tracks,
};

fs.writeFileSync(MANIFEST_PATH, JSON.stringify(manifest, null, 2) + '\n', 'utf8');
console.log(`Scanned ${tracks.length} audio file(s) -> ${MANIFEST_PATH}`);
