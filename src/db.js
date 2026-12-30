/**
 * IndexedDB storage layer for PX//DECK (v2).
 *
 * Track sources:
 * - 'local'   : audio blob copied into `audioBlobs` (universal offline PWA, iOS/Android)
 * - 'linked'  : zero-copy FileSystemFileHandle stored in `fileHandles` (desktop Chrome/Edge/Brave)
 * - 'bundled' : audio file in `./music/` folder cached via Cache Storage (`px-deck-media-v1`)
 */

const DB_NAME = 'px-deck-db';
const DB_VERSION = 2;
const MEDIA_CACHE_NAME = 'px-deck-media-v1';

let dbPromise = null;

function openDb() {
  if (dbPromise) return dbPromise;
  dbPromise = new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);

    req.onupgradeneeded = (event) => {
      const db = event.target.result;
      if (!db.objectStoreNames.contains('tracks')) {
        db.createObjectStore('tracks', { keyPath: 'id' });
      }
      if (!db.objectStoreNames.contains('audioBlobs')) {
        db.createObjectStore('audioBlobs', { keyPath: 'id' });
      }
      if (!db.objectStoreNames.contains('coverBlobs')) {
        db.createObjectStore('coverBlobs', { keyPath: 'id' });
      }
      if (!db.objectStoreNames.contains('playlists')) {
        db.createObjectStore('playlists', { keyPath: 'id' });
      }
      if (!db.objectStoreNames.contains('state')) {
        db.createObjectStore('state', { keyPath: 'key' });
      }
      if (!db.objectStoreNames.contains('fileHandles')) {
        db.createObjectStore('fileHandles', { keyPath: 'id' });
      }
      if (!db.objectStoreNames.contains('dirHandles')) {
        db.createObjectStore('dirHandles', { keyPath: 'id' });
      }
    };

    req.onsuccess = () => resolve(req.result);
    req.onerror = () => {
      dbPromise = null;
      reject(req.error || new Error('Failed to open IndexedDB'));
    };
  });
  return dbPromise;
}

function reqToPromise(request) {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

function txComplete(tx) {
  return new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error || new Error('IndexedDB transaction failed'));
    tx.onabort = () => reject(tx.error || new Error('IndexedDB transaction aborted'));
  });
}

export async function getAllTracks() {
  const db = await openDb();
  const tx = db.transaction('tracks', 'readonly');
  const tracks = await reqToPromise(tx.objectStore('tracks').getAll());
  return tracks || [];
}

export async function saveTrackWithMedia(meta, audioBlob, coverBlob = null) {
  const db = await openDb();
  const storeNames = coverBlob ? ['tracks', 'audioBlobs', 'coverBlobs'] : ['tracks', 'audioBlobs'];
  const tx = db.transaction(storeNames, 'readwrite');
  tx.objectStore('tracks').put(meta);
  tx.objectStore('audioBlobs').put({ id: meta.id, blob: audioBlob });
  if (coverBlob) {
    tx.objectStore('coverBlobs').put({ id: meta.id, blob: coverBlob });
  }
  await txComplete(tx);
  return meta;
}

export async function saveLinkedTrack(meta, fileHandle, dirId, coverBlob = null) {
  const db = await openDb();
  const storeNames = coverBlob ? ['tracks', 'fileHandles', 'coverBlobs'] : ['tracks', 'fileHandles'];
  const tx = db.transaction(storeNames, 'readwrite');
  tx.objectStore('tracks').put(meta);
  tx.objectStore('fileHandles').put({ id: meta.id, handle: fileHandle, dirId });
  if (coverBlob) {
    tx.objectStore('coverBlobs').put({ id: meta.id, blob: coverBlob });
  }
  await txComplete(tx);
  return meta;
}

export async function saveBundledTrack(meta, coverBlob = null) {
  const db = await openDb();
  const storeNames = coverBlob ? ['tracks', 'coverBlobs'] : ['tracks'];
  const tx = db.transaction(storeNames, 'readwrite');
  tx.objectStore('tracks').put(meta);
  if (coverBlob) {
    tx.objectStore('coverBlobs').put({ id: meta.id, blob: coverBlob });
  }
  await txComplete(tx);
  return meta;
}

export async function updateTrackMeta(meta) {
  const db = await openDb();
  const tx = db.transaction('tracks', 'readwrite');
  tx.objectStore('tracks').put(meta);
  await txComplete(tx);
  return meta;
}

export async function deleteTrack(id) {
  const db = await openDb();
  const tx = db.transaction(
    ['tracks', 'audioBlobs', 'coverBlobs', 'fileHandles', 'playlists'],
    'readwrite'
  );
  tx.objectStore('tracks').delete(id);
  tx.objectStore('audioBlobs').delete(id);
  tx.objectStore('coverBlobs').delete(id);
  tx.objectStore('fileHandles').delete(id);

  // Remove track reference from any user playlists
  const playlistStore = tx.objectStore('playlists');
  const playlists = await reqToPromise(playlistStore.getAll());
  for (const pl of playlists || []) {
    if (Array.isArray(pl.trackIds) && pl.trackIds.includes(id)) {
      playlistStore.put({
        ...pl,
        trackIds: pl.trackIds.filter((tid) => tid !== id),
      });
    }
  }
  await txComplete(tx);
}

export async function getAudioBlob(id) {
  const db = await openDb();
  const tx = db.transaction('audioBlobs', 'readonly');
  const record = await reqToPromise(tx.objectStore('audioBlobs').get(id));
  return record ? record.blob : null;
}

export async function getFileHandle(id) {
  const db = await openDb();
  const tx = db.transaction('fileHandles', 'readonly');
  const record = await reqToPromise(tx.objectStore('fileHandles').get(id));
  return record || null;
}

export async function getAllDirHandles() {
  const db = await openDb();
  const tx = db.transaction('dirHandles', 'readonly');
  const records = await reqToPromise(tx.objectStore('dirHandles').getAll());
  return records || [];
}

export async function saveDirHandle(record) {
  const db = await openDb();
  const tx = db.transaction('dirHandles', 'readwrite');
  tx.objectStore('dirHandles').put(record);
  await txComplete(tx);
  return record;
}

export async function deleteDirHandle(id) {
  const db = await openDb();
  const tx = db.transaction('dirHandles', 'readwrite');
  tx.objectStore('dirHandles').delete(id);
  await txComplete(tx);
}

export async function getCoverBlob(id) {
  const db = await openDb();
  const tx = db.transaction('coverBlobs', 'readonly');
  const record = await reqToPromise(tx.objectStore('coverBlobs').get(id));
  return record ? record.blob : null;
}

export async function getAllPlaylists() {
  const db = await openDb();
  const tx = db.transaction('playlists', 'readonly');
  const lists = await reqToPromise(tx.objectStore('playlists').getAll());
  return (lists || []).sort((a, b) => (a.createdAt || 0) - (b.createdAt || 0));
}

export async function savePlaylist(playlist) {
  const db = await openDb();
  const tx = db.transaction('playlists', 'readwrite');
  tx.objectStore('playlists').put(playlist);
  await txComplete(tx);
  return playlist;
}

export async function deletePlaylist(id) {
  const db = await openDb();
  const tx = db.transaction('playlists', 'readwrite');
  tx.objectStore('playlists').delete(id);
  await txComplete(tx);
}

export async function getState(key, fallback = undefined) {
  const db = await openDb();
  const tx = db.transaction('state', 'readonly');
  const record = await reqToPromise(tx.objectStore('state').get(key));
  return record ? record.value : fallback;
}

export async function setState(key, value) {
  const db = await openDb();
  const tx = db.transaction('state', 'readwrite');
  tx.objectStore('state').put({ key, value });
  await txComplete(tx);
}

export async function clearAllData() {
  const db = await openDb();
  const tx = db.transaction(
    ['tracks', 'audioBlobs', 'coverBlobs', 'fileHandles', 'dirHandles', 'playlists', 'state'],
    'readwrite'
  );
  tx.objectStore('tracks').clear();
  tx.objectStore('audioBlobs').clear();
  tx.objectStore('coverBlobs').clear();
  tx.objectStore('fileHandles').clear();
  tx.objectStore('dirHandles').clear();
  tx.objectStore('playlists').clear();
  tx.objectStore('state').clear();
  await txComplete(tx);
  if (typeof caches !== 'undefined' && typeof caches.delete === 'function') {
    await caches.delete(MEDIA_CACHE_NAME).catch(() => {});
  }
}

export async function requestPersistentStorage() {
  try {
    if (navigator.storage && typeof navigator.storage.persist === 'function') {
      const already = await navigator.storage.persisted();
      if (already) return true;
      return await navigator.storage.persist();
    }
  } catch {
    // Ignore unsupported storage persistence API
  }
  return false;
}

export async function getStorageEstimate() {
  try {
    if (navigator.storage && typeof navigator.storage.estimate === 'function') {
      const est = await navigator.storage.estimate();
      let persisted = false;
      if (typeof navigator.storage.persisted === 'function') {
        persisted = await navigator.storage.persisted();
      }
      return {
        usage: est.usage || 0,
        quota: est.quota || 0,
        persisted,
      };
    }
  } catch {
    // Fallback below
  }
  return { usage: 0, quota: 0, persisted: false };
}
