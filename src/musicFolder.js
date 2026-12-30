import { parseId3, getId3v2TotalSize } from './id3.js';
import { imageBlobToAscii } from './asciiArt.js';
import { saveBundledTrack, deleteTrack, requestPersistentStorage } from './db.js';

export const MEDIA_CACHE_NAME = 'px-deck-media-v1';
const AUDIO_EXT = /\.(mp3|m4a|wav|ogg|flac|aac|opus|webm)$/i;
const HEAD_SLICE_BYTES = 512 * 1024;
const MAX_ID3_READ_BYTES = 8 * 1024 * 1024;

function encodeRelativePath(relPath) {
  return String(relPath || '')
    .split('/')
    .filter(Boolean)
    .map((seg) => encodeURIComponent(seg))
    .join('/');
}

function safeDecode(str) {
  try {
    return decodeURIComponent(str);
  } catch {
    return str;
  }
}

/**
 * Pure, unit-testable parser for standard directory listing HTML
 * (e.g., python3 -m http.server, nginx autoindex, Apache).
 */
export function parseDirectoryListingHtml(html) {
  if (!html || typeof html !== 'string') return [];
  const entries = [];
  const seen = new Set();
  const hrefRegex = /href\s*=\s*["']([^"'#?]+)["']/gi;
  let match;

  while ((match = hrefRegex.exec(html)) !== null) {
    let rawHref = match[1].trim();
    if (!rawHref || rawHref.startsWith('/') || rawHref.startsWith('http://') || rawHref.startsWith('https://')) {
      continue;
    }
    if (rawHref.startsWith('./')) rawHref = rawHref.slice(2);
    if (rawHref.startsWith('..') || rawHref.endsWith('/')) continue;

    const decoded = safeDecode(rawHref).replace(/\\/g, '/');
    const fileName = decoded.split('/').pop() || '';
    if (!fileName || fileName.startsWith('.')) continue;
    if (!AUDIO_EXT.test(fileName)) continue;
    if (seen.has(decoded)) continue;

    seen.add(decoded);
    entries.push({ path: decoded, fileName });
  }

  return entries.sort((a, b) => a.path.localeCompare(b.path));
}

/**
 * Pure, unit-testable normalizer for music/manifest.json.
 */
export function normalizeMusicManifest(json) {
  if (!json || typeof json !== 'object' || !Array.isArray(json.tracks)) return [];
  const out = [];
  const seen = new Set();

  for (const item of json.tracks) {
    if (!item || typeof item !== 'object') continue;
    const rawPath = String(item.path || item.fileName || '').replace(/^\/+/, '').replace(/\\/g, '/');
    if (!rawPath || rawPath.includes('..')) continue;
    const fileName = String(item.fileName || rawPath.split('/').pop() || '');
    if (!fileName || fileName.startsWith('.') || !AUDIO_EXT.test(fileName)) continue;
    if (seen.has(rawPath)) continue;
    seen.add(rawPath);

    const extMatch = fileName.match(/\.([^.]+)$/);
    out.push({
      path: rawPath,
      fileName,
      size: Number.isFinite(item.size) ? item.size : 0,
      title: typeof item.title === 'string' && item.title.trim() ? item.title.trim() : '',
      artist: typeof item.artist === 'string' && item.artist.trim() ? item.artist.trim() : '',
      album: typeof item.album === 'string' && item.album.trim() ? item.album.trim() : '',
      trackNumber: Number.isFinite(item.trackNumber) ? item.trackNumber : null,
      format:
        typeof item.format === 'string' && item.format.trim()
          ? item.format.trim().toUpperCase()
          : extMatch
          ? extMatch[1].toUpperCase()
          : 'AUDIO',
    });
  }

  return out;
}

function probeBlobDuration(blob) {
  return new Promise((resolve) => {
    if (typeof document === 'undefined') return resolve(0);
    const audio = document.createElement('audio');
    const url = URL.createObjectURL(blob);
    let settled = false;

    const finish = (dur) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      audio.removeAttribute('src');
      audio.load();
      URL.revokeObjectURL(url);
      resolve(Number.isFinite(dur) && dur > 0 ? dur : 0);
    };

    const timer = setTimeout(() => finish(0), 5000);
    audio.preload = 'metadata';
    audio.onloadedmetadata = () => finish(audio.duration);
    audio.onerror = () => finish(0);
    audio.src = url;
  });
}

async function readId3FromBlob(blob) {
  const initialSize = Math.min(blob.size, HEAD_SLICE_BYTES);
  let headBuffer = await blob.slice(0, initialSize).arrayBuffer();
  const declaredSize = getId3v2TotalSize(headBuffer);
  if (declaredSize > initialSize && declaredSize <= MAX_ID3_READ_BYTES && blob.size > initialSize) {
    headBuffer = await blob.slice(0, Math.min(blob.size, declaredSize)).arrayBuffer();
  }
  const tailBuffer = blob.size >= 128 ? await blob.slice(blob.size - 128, blob.size).arrayBuffer() : null;
  return { headBuffer, tailBuffer };
}

/**
 * Offline-first fetch of a bundled audio file inside `./music/`.
 * Reads from Cache Storage first, fetching & caching on miss.
 */
export async function getBundledAudioBlob(url) {
  if (!url) return null;
  if (typeof caches !== 'undefined') {
    const cache = await caches.open(MEDIA_CACHE_NAME);
    const cached = await cache.match(url);
    if (cached) return cached.blob();
    const resp = await fetch(url);
    if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
    await cache.put(url, resp.clone());
    return resp.blob();
  }
  const resp = await fetch(url);
  if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
  return resp.blob();
}

async function discoverMusicEntries() {
  let manifestOk = false;
  // 1. Prefer generated manifest.json (works on static hosts without directory listing)
  try {
    const resp = await fetch('./music/manifest.json', { cache: 'no-cache' });
    if (resp.ok) {
      const json = await resp.json();
      const entries = normalizeMusicManifest(json);
      manifestOk = true;
      if (entries.length > 0) {
        return { ok: true, entries };
      }
    }
  } catch {
    // Fall through to directory listing
  }

  // 2. Fallback: parse directory listing HTML from python3 -m http.server etc.
  try {
    const resp = await fetch('./music/', { cache: 'no-cache' });
    if (resp.ok) {
      const ct = (resp.headers.get('content-type') || '').toLowerCase();
      if (ct.includes('html') || ct === '') {
        const html = await resp.text();
        const entries = parseDirectoryListingHtml(html);
        return { ok: true, entries };
      }
    }
  } catch {
    // Offline or unreachable
  }

  return { ok: manifestOk, entries: [] };
}

/**
 * Scans `./music/` (via manifest.json or directory listing HTML), caches audio
 * files in Cache Storage for offline playback, and syncs metadata into IndexedDB.
 */
export async function syncMusicFolder(existingTracks = [], onProgress = null) {
  if (typeof navigator !== 'undefined' && !navigator.onLine) {
    return { added: [], removedIds: [], totalFound: 0, ok: false };
  }

  const { ok, entries } = await discoverMusicEntries();
  if (!ok) {
    return { added: [], removedIds: [], totalFound: 0, ok: false };
  }

  const existingBundledById = new Map();
  for (const t of existingTracks || []) {
    if (t.source === 'bundled') {
      existingBundledById.set(t.id, t);
    }
  }

  const foundIds = new Set(entries.map((e) => `bundled::${e.path}`));
  const added = [];
  const removedIds = [];

  for (let i = 0; i < entries.length; i++) {
    const entry = entries[i];
    const id = `bundled::${entry.path}`;
    if (existingBundledById.has(id)) continue;

    if (onProgress) {
      onProgress({ current: i + 1, total: entries.length, fileName: entry.fileName });
    }

    const url = `./music/${encodeRelativePath(entry.path)}`;
    try {
      const blob = await getBundledAudioBlob(url);
      if (!blob || blob.size === 0) continue;

      const { headBuffer, tailBuffer } = await readId3FromBlob(blob);
      const parsed = parseId3(headBuffer, entry.fileName, tailBuffer);
      const duration = await probeBlobDuration(blob);

      let coverBlob = null;
      let asciiCover = null;
      if (parsed.cover && parsed.cover.bytes && parsed.cover.bytes.length > 0) {
        coverBlob = new Blob([parsed.cover.bytes], { type: parsed.cover.mime });
        asciiCover = await imageBlobToAscii(coverBlob, 28, 9);
      }

      const extMatch = entry.fileName.match(/\.([^.]+)$/);
      const meta = {
        id,
        source: 'bundled',
        url,
        relPath: entry.path,
        title: entry.title || parsed.title,
        artist: entry.artist || parsed.artist,
        album: entry.album || parsed.album,
        trackNumber: entry.trackNumber ?? parsed.trackNumber,
        duration,
        size: blob.size || entry.size || 0,
        mimeType: blob.type || 'audio/mpeg',
        format: entry.format || (extMatch ? extMatch[1].toUpperCase() : 'AUDIO'),
        fileName: entry.fileName,
        addedAt: Date.now() + i,
        favorite: false,
        hasCover: Boolean(coverBlob),
        asciiCover,
        playCount: 0,
        lastPlayedAt: 0,
      };

      await saveBundledTrack(meta, coverBlob);
      added.push(meta);
    } catch {
      // Skip individual unreadable track
    }
  }

  // Prune stale bundled entries whose files were removed from music/
  for (const [id, track] of existingBundledById.entries()) {
    if (!foundIds.has(id)) {
      await deleteTrack(id).catch(() => {});
      if (typeof caches !== 'undefined' && track.url) {
        const cache = await caches.open(MEDIA_CACHE_NAME).catch(() => null);
        if (cache) await cache.delete(track.url).catch(() => {});
      }
      removedIds.push(id);
    }
  }

  if (added.length > 0) {
    requestPersistentStorage().catch(() => {});
  }

  return { added, removedIds, totalFound: entries.length, ok: true };
}
