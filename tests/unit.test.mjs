import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

import { parseId3, parseFileNameMetadata, decodeSynchsafe } from '../src/id3.js';
import {
  createQueueState,
  toggleShuffle,
  cycleRepeat,
  getNextTrackId,
  getPrevTrackId,
  insertPlayNext,
  appendToQueue,
  removeFromQueue,
  clearUpcoming,
} from '../src/queue.js';
import {
  formatTime,
  formatBytes,
  renderProgressBar,
  renderScrubLine,
  getAsciiSpectrum,
  getCassetteFrame,
  getAnimeDeckFrame,
  THEME_PALETTES,
  pixelsToAscii,
} from '../src/asciiArt.js';
import {
  parseDirectoryListingHtml,
  normalizeMusicManifest,
} from '../src/musicFolder.js';

const ROOT = path.resolve(import.meta.dirname, '..');

function encodeSynchsafe(value) {
  return [
    (value >> 21) & 0x7f,
    (value >> 14) & 0x7f,
    (value >> 7) & 0x7f,
    value & 0x7f,
  ];
}

function encodeUInt32BE(value) {
  return [
    (value >>> 24) & 0xff,
    (value >>> 16) & 0xff,
    (value >>> 8) & 0xff,
    value & 0xff,
  ];
}

function buildId3v2Frame(id, payloadBytes, version = 3) {
  const idBytes = Array.from(Buffer.from(id, 'ascii'));
  const sizeBytes =
    version === 4 ? encodeSynchsafe(payloadBytes.length) : encodeUInt32BE(payloadBytes.length);
  return [...idBytes, ...sizeBytes, 0, 0, ...payloadBytes];
}

function buildTextPayload(text, encoding = 3) {
  if (encoding === 0) {
    return [0, ...Array.from(Buffer.from(text, 'latin1'))];
  }
  if (encoding === 1) {
    // UTF-16LE with BOM
    return [1, 0xff, 0xfe, ...Array.from(Buffer.from(text, 'utf16le'))];
  }
  return [3, ...Array.from(Buffer.from(text, 'utf8'))];
}

function buildId3v2Tag(frames, version = 3) {
  const body = frames.flat();
  const header = [0x49, 0x44, 0x33, version, 0, 0, ...encodeSynchsafe(body.length)];
  return new Uint8Array([...header, ...body]).buffer;
}

// ─────────────────────────── ID3 TESTS ───────────────────────────

test('decodeSynchsafe decodes 7-bit-per-byte integers correctly', () => {
  const bytes = new Uint8Array([0x00, 0x00, 0x02, 0x01]); // 256 + 1 = 257
  assert.equal(decodeSynchsafe(bytes, 0), 257);
  const bytes2 = new Uint8Array(encodeSynchsafe(123456));
  assert.equal(decodeSynchsafe(bytes2, 0), 123456);
});

test('parseId3 reads ID3v2.3 UTF-16, ISO-8859-1, UTF-8, and APIC cover', () => {
  const fakePng = new Uint8Array([
    0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a,
    0x00, 0x00, 0x00, 0x0d, 0x49, 0x48, 0x44, 0x52,
    0x00, 0x00, 0x00, 0x01, 0x00, 0x00, 0x00, 0x01,
  ]);
  const apicPayload = [
    0x00, // ISO-8859-1 description
    ...Array.from(Buffer.from('image/png', 'ascii')),
    0x00, // mime terminator
    0x03, // cover (front)
    0x00, // empty description terminator
    ...Array.from(fakePng),
  ];

  const buf = buildId3v2Tag(
    [
      buildId3v2Frame('TIT2', buildTextPayload('Midnight Loop', 1), 3),
      buildId3v2Frame('TPE1', buildTextPayload('Analog Kid', 0), 3),
      buildId3v2Frame('TALB', buildTextPayload('Cassette 94', 3), 3),
      buildId3v2Frame('TRCK', buildTextPayload('4/12', 0), 3),
      buildId3v2Frame('APIC', apicPayload, 3),
    ],
    3
  );

  const meta = parseId3(buf, 'fallback.mp3');
  assert.equal(meta.title, 'Midnight Loop');
  assert.equal(meta.artist, 'Analog Kid');
  assert.equal(meta.album, 'Cassette 94');
  assert.equal(meta.trackNumber, 4);
  assert.ok(meta.cover, 'Expected cover art to be extracted');
  assert.equal(meta.cover.mime, 'image/png');
  assert.equal(meta.cover.bytes.length, fakePng.length);
});

test('parseId3 reads ID3v2.4 synchsafe frame sizes and UTF-8 text', () => {
  const buf = buildId3v2Tag(
    [
      buildId3v2Frame('TIT2', buildTextPayload('Café Tape', 3), 4),
      buildId3v2Frame('TPE1', buildTextPayload('PX Synth', 3), 4),
    ],
    4
  );

  const meta = parseId3(buf, 'track.mp3');
  assert.equal(meta.title, 'Café Tape');
  assert.equal(meta.artist, 'PX Synth');
  assert.equal(meta.album, 'Local Library');
});

test('parseId3 falls back to ID3v1 tail block', () => {
  const tail = Buffer.alloc(128);
  tail.write('TAG', 0, 'ascii');
  tail.write('Retro Wave', 3, 'latin1');
  tail.write('Neon Deck', 33, 'latin1');
  tail.write('Pocket Tape', 63, 'latin1');
  tail[125] = 0;
  tail[126] = 7; // track number

  const head = new Uint8Array(64).buffer;
  const meta = parseId3(head, '01 - Ignored - Name.mp3', new Uint8Array(tail).buffer);
  assert.equal(meta.title, 'Retro Wave');
  assert.equal(meta.artist, 'Neon Deck');
  assert.equal(meta.album, 'Pocket Tape');
  assert.equal(meta.trackNumber, 7);
});

test('parseFileNameMetadata handles common filename conventions', () => {
  assert.deepEqual(parseFileNameMetadata('03 - Aphex Twin - Xtal.mp3'), {
    trackNumber: 3,
    artist: 'Aphex Twin',
    title: 'Xtal',
  });
  assert.deepEqual(parseFileNameMetadata('Daft Punk - Voyager.mp3'), {
    trackNumber: null,
    artist: 'Daft Punk',
    title: 'Voyager',
  });
  assert.deepEqual(parseFileNameMetadata('09. Sunrise.wav'), {
    trackNumber: 9,
    artist: 'Unknown Artist',
    title: 'Sunrise',
  });
  assert.deepEqual(parseFileNameMetadata('my_voice_memo.m4a'), {
    trackNumber: null,
    artist: 'Unknown Artist',
    title: 'my voice memo',
  });
});

// ─────────────────────────── QUEUE TESTS ───────────────────────────

test('createQueueState shuffle keeps startId at index 0 and preserves originalOrder', () => {
  const ids = ['a', 'b', 'c', 'd', 'e'];
  const q = createQueueState(ids, 'c', true, () => 0.42);
  assert.equal(q.order[0], 'c');
  assert.equal(q.order.length, ids.length);
  assert.deepEqual(q.originalOrder, ids);
  assert.deepEqual([...q.order].sort(), [...ids].sort());

  const unshuffled = toggleShuffle(q, 'c');
  assert.equal(unshuffled.shuffle, false);
  assert.deepEqual(unshuffled.order, ids);
});

test('cycleRepeat rotates off -> all -> one -> off', () => {
  assert.equal(cycleRepeat('off'), 'all');
  assert.equal(cycleRepeat('all'), 'one');
  assert.equal(cycleRepeat('one'), 'off');
});

test('getNextTrackId respects repeat modes and manual advance', () => {
  const q = createQueueState(['a', 'b', 'c'], 'a', false);
  assert.equal(getNextTrackId(q, 'a', 'off', false), 'b');
  assert.equal(getNextTrackId(q, 'c', 'off', false), null);
  assert.equal(getNextTrackId(q, 'c', 'off', true), 'a');
  assert.equal(getNextTrackId(q, 'c', 'all', false), 'a');
  assert.equal(getNextTrackId(q, 'b', 'one', false), 'b');
  assert.equal(getNextTrackId(q, 'b', 'one', true), 'c');
});

test('getPrevTrackId restarts after 3s and wraps only when repeat all', () => {
  const q = createQueueState(['a', 'b', 'c'], 'a', false);
  assert.deepEqual(getPrevTrackId(q, 'b', 'off', 4.2), { action: 'restart', trackId: 'b' });
  assert.deepEqual(getPrevTrackId(q, 'b', 'off', 1.2), { action: 'play', trackId: 'a' });
  assert.deepEqual(getPrevTrackId(q, 'a', 'off', 0.5), { action: 'restart', trackId: 'a' });
  assert.deepEqual(getPrevTrackId(q, 'a', 'all', 0.5), { action: 'play', trackId: 'c' });
});

test('insertPlayNext, appendToQueue, removeFromQueue, clearUpcoming', () => {
  let q = createQueueState(['a', 'b', 'c'], 'a', false);
  q = insertPlayNext(q, 'a', 'c');
  assert.deepEqual(q.order, ['a', 'c', 'b']);

  q = appendToQueue(q, 'd');
  assert.deepEqual(q.order, ['a', 'c', 'b', 'd']);

  q = removeFromQueue(q, 'c');
  assert.deepEqual(q.order, ['a', 'b', 'd']);

  q = clearUpcoming(q, 'a');
  assert.deepEqual(q.order, ['a']);
});

// ─────────────────────────── ASCII ART TESTS ───────────────────────────

test('formatTime and formatBytes handle normal and edge values', () => {
  assert.equal(formatTime(0), '00:00');
  assert.equal(formatTime(65), '01:05');
  assert.equal(formatTime(3723), '1:02:03');
  assert.equal(formatTime(NaN), '00:00');
  assert.equal(formatTime(-5), '00:00');

  assert.equal(formatBytes(0), '0 KB');
  assert.equal(formatBytes(4500), '4 KB');
  assert.equal(formatBytes(4.2 * 1024 * 1024), '4.2 MB');
});

test('renderProgressBar renders exact requested width', () => {
  assert.equal(renderProgressBar(0, 100, 10), '░░░░░░░░░░');
  assert.equal(renderProgressBar(50, 100, 10), '█████░░░░░');
  assert.equal(renderProgressBar(100, 100, 10), '██████████');
  assert.equal(renderProgressBar(10, 0, 12).length, 12);
});

test('renderScrubLine renders playhead marker at exact width', () => {
  assert.equal(renderScrubLine(0, 100, 10), '░░░░░░░░░░');
  assert.equal(renderScrubLine(50, 100, 10), '████▸░░░░░');
  assert.equal(renderScrubLine(100, 100, 10), '█████████▸');
  assert.equal(renderScrubLine(25, 100, 22).length, 22);
});

test('getAsciiSpectrum returns fixed-width dual-channel ASCII meter lines', () => {
  const idle = getAsciiSpectrum(0, false);
  assert.equal(idle, 'L [░░░░░░░░░░░░] R [░░░░░░░░░░░░]');
  const active0 = getAsciiSpectrum(0, true);
  const active1 = getAsciiSpectrum(1, true);
  assert.equal(active0.length, idle.length);
  assert.equal(active1.length, idle.length);
  assert.notEqual(active0, active1);
});

test('getCassetteFrame produces consistent fixed-width 9-line frames', () => {
  for (let step = 0; step < 4; step++) {
    const frame = getCassetteFrame(step, true);
    const lines = frame.split('\n');
    assert.equal(lines.length, 9);
    const widths = new Set(lines.map((l) => l.length));
    assert.equal(widths.size, 1, `Step ${step} has inconsistent line widths`);
  }
  assert.notEqual(getCassetteFrame(0, true), getCassetteFrame(1, true));
});

test('getAnimeDeckFrame produces consistent fixed-width 9-line frames', () => {
  const idleLines = getAnimeDeckFrame(0, false).split('\n');
  assert.equal(idleLines.length, 9);
  assert.equal(new Set(idleLines.map((l) => l.length)).size, 1, 'Idle frame has inconsistent widths');
  for (let step = 0; step < 4; step++) {
    const frame = getAnimeDeckFrame(step, true);
    const lines = frame.split('\n');
    assert.equal(lines.length, 9);
    const widths = new Set(lines.map((l) => l.length));
    assert.equal(widths.size, 1, `Anime step ${step} has inconsistent line widths: ${lines.map((l) => l.length).join(',')}`);
  }
  assert.notEqual(getAnimeDeckFrame(0, true), getAnimeDeckFrame(1, true));
});

test('THEME_PALETTES includes anime and magi retro anime palettes', () => {
  assert.ok(THEME_PALETTES.anime);
  assert.ok(THEME_PALETTES.magi);
  assert.match(THEME_PALETTES.anime.primary, /^#[0-9A-Fa-f]{6}$/);
  assert.match(THEME_PALETTES.anime.secondary, /^#[0-9A-Fa-f]{6}$/);
  assert.match(THEME_PALETTES.magi.primary, /^#[0-9A-Fa-f]{6}$/);
  assert.match(THEME_PALETTES.magi.secondary, /^#[0-9A-Fa-f]{6}$/);
});

test('pixelsToAscii maps dark, mid, and bright RGBA pixels to ASCII blocks', () => {
  const rgba = new Uint8Array([
    0, 0, 0, 255,       // black -> space
    128, 128, 128, 255, // mid -> ▒
    255, 255, 255, 255, // white -> █
  ]);
  assert.equal(pixelsToAscii(rgba, 3, 1), ' ▒█');
});

// ─────────────────────────── PWA INTEGRITY TESTS ───────────────────────────

test('manifest.webmanifest is valid and all PNG icons have valid signatures and dimensions', () => {
  const manifestPath = path.join(ROOT, 'manifest.webmanifest');
  const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
  assert.equal(manifest.display, 'standalone');
  assert.ok(Array.isArray(manifest.icons) && manifest.icons.length >= 3);

  for (const icon of manifest.icons) {
    const iconFile = path.join(ROOT, icon.src);
    assert.ok(fs.existsSync(iconFile), `Missing icon file: ${icon.src}`);
    const data = fs.readFileSync(iconFile);
    // PNG magic bytes
    assert.deepEqual(
      Array.from(data.subarray(0, 8)),
      [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]
    );
    const width = data.readUInt32BE(16);
    const height = data.readUInt32BE(20);
    assert.equal(`${width}x${height}`, icon.sizes);
  }
});

test('sw.js PRECACHE_ASSETS entries all exist on disk', () => {
  const swSrc = fs.readFileSync(path.join(ROOT, 'sw.js'), 'utf8');
  const match = swSrc.match(/PRECACHE_ASSETS\s*=\s*\[([\s\S]*?)\]/);
  assert.ok(match, 'Could not find PRECACHE_ASSETS array in sw.js');

  const assets = [...match[1].matchAll(/['"]([^'"]+)['"]/g)].map((m) => m[1]);
  assert.ok(assets.length >= 10);

  for (const asset of assets) {
    if (asset === './') continue;
    const diskPath = path.join(ROOT, asset.replace(/^\.\//, ''));
    assert.ok(fs.existsSync(diskPath), `Precached asset missing on disk: ${asset}`);
  }
});

// ─────────────────────────── MUSIC FOLDER PARSER TESTS ───────────────────────────

test('parseDirectoryListingHtml extracts decoded audio files and ignores non-audio/dotfiles', () => {
  const html = `
    <!doctype html>
    <ul>
      <li><a href="../">Parent</a></li>
      <li><a href="README.txt">README.txt</a></li>
      <li><a href="manifest.json">manifest.json</a></li>
      <li><a href=".DS_Store">.DS_Store</a></li>
      <li><a href="._hidden.mp3">._hidden.mp3</a></li>
      <li><a href="subfolder/">subfolder/</a></li>
      <li><a href="01%20-%20Midnight%20Loop.mp3">01 - Midnight Loop.mp3</a></li>
      <li><a href="./ambient_pad.wav">ambient_pad.wav</a></li>
      <li><a href="ambient_pad.wav">duplicate</a></li>
      <li><a href="https://example.com/nope.mp3">external</a></li>
    </ul>
  `;
  const entries = parseDirectoryListingHtml(html);
  assert.deepEqual(entries, [
    { path: '01 - Midnight Loop.mp3', fileName: '01 - Midnight Loop.mp3' },
    { path: 'ambient_pad.wav', fileName: 'ambient_pad.wav' },
  ]);
});

test('normalizeMusicManifest validates entries and skips traversal or non-audio paths', () => {
  const normalized = normalizeMusicManifest({
    generatedAt: '2026-12-30T00:00:00Z',
    tracks: [
      { path: '../secret.mp3', fileName: 'secret.mp3' },
      { path: 'notes.txt', fileName: 'notes.txt' },
      {
        path: 'album/track-1.mp3',
        fileName: 'track-1.mp3',
        size: 1024,
        title: 'First Light',
        artist: 'Synth',
        album: 'Dawn',
        trackNumber: 1,
      },
      { path: 'album/track-1.mp3', fileName: 'track-1.mp3' }, // duplicate
      { path: 'jam.flac' },
    ],
  });

  assert.equal(normalized.length, 2);
  assert.equal(normalized[0].path, 'album/track-1.mp3');
  assert.equal(normalized[0].format, 'MP3');
  assert.equal(normalized[0].title, 'First Light');
  assert.equal(normalized[1].path, 'jam.flac');
  assert.equal(normalized[1].fileName, 'jam.flac');
  assert.equal(normalized[1].format, 'FLAC');
});
