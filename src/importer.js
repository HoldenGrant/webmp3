import { parseId3, getId3v2TotalSize } from './id3.js';
import { imageBlobToAscii } from './asciiArt.js';
import {
  saveTrackWithMedia,
  saveLinkedTrack,
  getAllDirHandles,
  saveDirHandle,
  requestPersistentStorage,
} from './db.js';

const AUDIO_EXTENSIONS = /\.(mp3|m4a|wav|ogg|flac|aac|opus|webm)$/i;
const HEAD_SLICE_BYTES = 512 * 1024; // 512 KB
const MAX_ID3_READ_BYTES = 8 * 1024 * 1024; // 8 MB safety cap for huge cover art

function isAudioFile(file) {
  if (!file) return false;
  if (file.type && file.type.startsWith('audio/')) return true;
  return AUDIO_EXTENSIONS.test(file.name || '');
}

function isAudioName(name) {
  return Boolean(name) && !name.startsWith('.') && AUDIO_EXTENSIONS.test(name);
}

function makeTrackId() {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `trk-${Date.now()}-${Math.random().toString(36).slice(2, 9)}`;
}

function probeDuration(file) {
  return new Promise((resolve) => {
    const audio = document.createElement('audio');
    const url = URL.createObjectURL(file);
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

async function readId3Buffers(file) {
  const initialSize = Math.min(file.size, HEAD_SLICE_BYTES);
  let headBuffer = await file.slice(0, initialSize).arrayBuffer();

  // If ID3v2 header declares a larger tag (e.g., high-res cover art), expand head slice
  const declaredSize = getId3v2TotalSize(headBuffer);
  if (declaredSize > initialSize && declaredSize <= MAX_ID3_READ_BYTES && file.size > initialSize) {
    headBuffer = await file.slice(0, Math.min(file.size, declaredSize)).arrayBuffer();
  }

  let tailBuffer = null;
  if (file.size >= 128) {
    tailBuffer = await file.slice(file.size - 128, file.size).arrayBuffer();
  }
  return { headBuffer, tailBuffer };
}

async function buildTrackMeta(file, extra = {}) {
  const { headBuffer, tailBuffer } = await readId3Buffers(file);
  const parsed = parseId3(headBuffer, file.name, tailBuffer);
  const duration = await probeDuration(file);

  let coverBlob = null;
  let asciiCover = null;
  if (parsed.cover && parsed.cover.bytes && parsed.cover.bytes.length > 0) {
    coverBlob = new Blob([parsed.cover.bytes], { type: parsed.cover.mime });
    asciiCover = await imageBlobToAscii(coverBlob, 28, 9);
  }

  const extMatch = (file.name || '').match(/\.([^.]+)$/);
  const ext = extMatch ? extMatch[1].toUpperCase() : 'AUDIO';

  const meta = {
    id: extra.id || makeTrackId(),
    source: extra.source || 'local',
    title: parsed.title,
    artist: parsed.artist,
    album: parsed.album,
    trackNumber: parsed.trackNumber,
    duration,
    size: file.size,
    mimeType: file.type || (ext === 'MP3' ? 'audio/mpeg' : 'audio/wav'),
    format: ext,
    fileName: file.name,
    addedAt: extra.addedAt || Date.now(),
    favorite: false,
    hasCover: Boolean(coverBlob),
    asciiCover,
    playCount: 0,
    lastPlayedAt: 0,
  };

  if (extra.dirId) meta.dirId = extra.dirId;
  if (extra.relPath) meta.relPath = extra.relPath;
  return { meta, coverBlob };
}

/**
 * Imports a FileList / File[] into IndexedDB (copies audio blobs for offline mobile playback).
 * Skips non-audio files and exact (fileName + size) duplicates.
 */
export async function importFiles(fileList, existingTracks = [], onProgress = null) {
  const candidates = Array.from(fileList || []).filter(isAudioFile);
  if (candidates.length === 0) {
    return { imported: [], skipped: 0, failed: 0 };
  }

  const existingKeys = new Set(
    existingTracks.map((t) => `${t.fileName}::${t.size}`)
  );

  const imported = [];
  let skipped = 0;
  let failed = 0;

  for (let i = 0; i < candidates.length; i++) {
    const file = candidates[i];
    const dupKey = `${file.name}::${file.size}`;
    if (onProgress) {
      onProgress({
        current: i + 1,
        total: candidates.length,
        fileName: file.name,
      });
    }

    if (existingKeys.has(dupKey)) {
      skipped++;
      continue;
    }

    try {
      const { meta, coverBlob } = await buildTrackMeta(file, {
        source: 'local',
        addedAt: Date.now() + i,
      });
      await saveTrackWithMedia(meta, file, coverBlob);
      existingKeys.add(dupKey);
      imported.push(meta);
    } catch {
      failed++;
    }
  }

  if (imported.length > 0) {
    requestPersistentStorage().catch(() => {});
  }

  return { imported, skipped, failed };
}

/**
 * Zero-copy folder linking support check (Chrome / Edge / Brave desktop).
 */
export function isFolderLinkSupported() {
  return (
    typeof window !== 'undefined' &&
    typeof window.showDirectoryPicker === 'function'
  );
}

async function collectAudioHandles(dirHandle, prefix = '') {
  const out = [];
  for await (const [name, handle] of dirHandle.entries()) {
    if (!name || name.startsWith('.')) continue;
    const relPath = prefix ? `${prefix}/${name}` : name;
    if (handle.kind === 'directory') {
      const nested = await collectAudioHandles(handle, relPath);
      out.push(...nested);
    } else if (handle.kind === 'file' && isAudioName(name)) {
      out.push({ name, relPath, handle });
    }
  }
  return out;
}

async function scanDirectoryHandle(dirRecord, existingTracks, onProgress) {
  const handles = await collectAudioHandles(dirRecord.handle, '');
  if (handles.length === 0) {
    return { imported: [], skipped: 0, failed: 0 };
  }

  const existingKeys = new Set(
    existingTracks.map((t) => `${t.fileName}::${t.size}`)
  );
  const existingPaths = new Set(
    existingTracks
      .filter((t) => t.source === 'linked' && t.dirId === dirRecord.id)
      .map((t) => t.relPath)
  );

  const imported = [];
  let skipped = 0;
  let failed = 0;

  for (let i = 0; i < handles.length; i++) {
    const item = handles[i];
    if (onProgress) {
      onProgress({
        current: i + 1,
        total: handles.length,
        fileName: item.name,
      });
    }

    if (existingPaths.has(item.relPath)) {
      skipped++;
      continue;
    }

    try {
      const file = await item.handle.getFile();
      const dupKey = `${file.name}::${file.size}`;
      if (existingKeys.has(dupKey)) {
        skipped++;
        continue;
      }

      const { meta, coverBlob } = await buildTrackMeta(file, {
        source: 'linked',
        dirId: dirRecord.id,
        relPath: item.relPath,
        addedAt: Date.now() + i,
      });

      await saveLinkedTrack(meta, item.handle, dirRecord.id, coverBlob);
      existingKeys.add(dupKey);
      existingPaths.add(item.relPath);
      imported.push(meta);
    } catch {
      failed++;
    }
  }

  return { imported, skipped, failed };
}

/**
 * Prompts the user to pick a local music folder and stores lightweight
 * FileSystemFileHandles without duplicating any audio bytes in IndexedDB.
 */
export async function linkLocalFolder(existingTracks = [], onProgress = null) {
  if (!isFolderLinkSupported()) {
    throw new Error('Zero-copy folder linking is not supported in this browser.');
  }

  const dirHandle = await window.showDirectoryPicker({ mode: 'read' });
  const existingDirs = await getAllDirHandles();
  let dirRecord = null;

  for (const existing of existingDirs) {
    if (existing.handle && typeof existing.handle.isSameEntry === 'function') {
      try {
        if (await existing.handle.isSameEntry(dirHandle)) {
          dirRecord = existing;
          break;
        }
      } catch {
        // ignore stale handle
      }
    }
  }

  if (!dirRecord) {
    dirRecord = {
      id: `dir-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      name: dirHandle.name || 'Linked Folder',
      handle: dirHandle,
      addedAt: Date.now(),
    };
    await saveDirHandle(dirRecord);
  }

  const result = await scanDirectoryHandle(dirRecord, existingTracks, onProgress);
  return { ...result, folderName: dirRecord.name };
}

/**
 * Rescans all previously linked folders for newly added audio files.
 */
export async function rescanLinkedFolders(existingTracks = [], onProgress = null) {
  const dirs = await getAllDirHandles();
  const imported = [];
  let skipped = 0;
  let failed = 0;
  let scannedDirs = 0;
  const workingTracks = [...existingTracks];

  for (const dirRecord of dirs) {
    if (!dirRecord || !dirRecord.handle) continue;
    try {
      let perm = await dirRecord.handle.queryPermission({ mode: 'read' });
      if (perm !== 'granted' && typeof dirRecord.handle.requestPermission === 'function') {
        perm = await dirRecord.handle.requestPermission({ mode: 'read' });
      }
      if (perm !== 'granted') continue;

      const res = await scanDirectoryHandle(dirRecord, workingTracks, onProgress);
      imported.push(...res.imported);
      workingTracks.push(...res.imported);
      skipped += res.skipped;
      failed += res.failed;
      scannedDirs++;
    } catch {
      failed++;
    }
  }

  return { imported, skipped, failed, scannedDirs };
}

/**
 * Synthesizes a charming ~12-second 8-bit chiptune arpeggio WAV file offline
 * using pure PCM math (zero network, zero external assets).
 */
export async function importDemoTrack() {
  const sampleRate = 22050;
  const durationSec = 12;
  const numSamples = sampleRate * durationSec;
  const pcm = new Int16Array(numSamples);

  // Retro pocket synth chord progression (Am - F - C - G)
  const chords = [
    [220.0, 261.63, 329.63, 440.0], // Am
    [174.61, 220.0, 261.63, 349.23], // F
    [130.81, 196.0, 261.63, 329.63], // C
    [196.0, 246.94, 293.66, 392.0], // G
  ];
  const stepSec = 0.1875; // 16th notes at 80 BPM / 8th at 160 BPM
  const leadNotes = [
    440, 523.25, 659.25, 523.25, 440, 392, 329.63, 392,
    349.23, 440, 523.25, 440, 349.23, 293.66, 261.63, 329.63,
  ];

  for (let i = 0; i < numSamples; i++) {
    const t = i / sampleRate;
    const step = Math.floor(t / stepSec);
    const chordIdx = Math.floor(step / 8) % chords.length;
    const chord = chords[chordIdx];
    const arpFreq = chord[step % chord.length];
    const bassFreq = chord[0] * 0.5;
    const stepLocal = (t % stepSec) / stepSec;

    // Soft envelope per arpeggio note
    const arpEnv = Math.exp(-stepLocal * 4.5) * 0.22;
    const arpPhase = (t * arpFreq) % 1;
    const arpWave = arpPhase < 0.25 ? 1 : -1; // 25% pulse wave

    // Warm triangle bass
    const bassPhase = (t * bassFreq) % 1;
    const bassWave = 4 * Math.abs(bassPhase - 0.5) - 1;
    const bassEnv = 0.16;

    // Occasional square lead
    const leadIdx = Math.floor(step / 2) % leadNotes.length;
    const leadFreq = leadNotes[leadIdx];
    const leadLocal = ((t % (stepSec * 2)) / (stepSec * 2));
    const leadEnv = (step % 2 === 0 ? Math.exp(-leadLocal * 3.0) : Math.exp(-leadLocal * 4.5)) * 0.09;
    const leadPhase = (t * leadFreq) % 1;
    const leadWave = leadPhase < 0.5 ? 1 : -1;

    // Gentle fade-in / fade-out
    let masterEnv = 1;
    if (t < 0.15) masterEnv = t / 0.15;
    if (t > durationSec - 0.6) masterEnv = Math.max(0, (durationSec - t) / 0.6);

    const sample = (arpWave * arpEnv + bassWave * bassEnv + leadWave * leadEnv) * masterEnv;
    pcm[i] = Math.max(-32767, Math.min(32767, Math.round(sample * 32767)));
  }

  // Encode RIFF WAVE header + 16-bit mono PCM
  const dataSize = pcm.length * 2;
  const buffer = new ArrayBuffer(44 + dataSize);
  const view = new DataView(buffer);

  const writeStr = (offset, str) => {
    for (let i = 0; i < str.length; i++) {
      view.setUint8(offset + i, str.charCodeAt(i));
    }
  };

  writeStr(0, 'RIFF');
  view.setUint32(4, 36 + dataSize, true);
  writeStr(8, 'WAVE');
  writeStr(12, 'fmt ');
  view.setUint32(16, 16, true); // PCM chunk size
  view.setUint16(20, 1, true); // PCM format
  view.setUint16(22, 1, true); // mono
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * 2, true); // byte rate
  view.setUint16(32, 2, true); // block align
  view.setUint16(34, 16, true); // bits per sample
  writeStr(36, 'data');
  view.setUint32(40, dataSize, true);

  const bytes = new Uint8Array(buffer);
  bytes.set(new Uint8Array(pcm.buffer), 44);

  const blob = new Blob([buffer], { type: 'audio/wav' });
  const meta = {
    id: makeTrackId(),
    source: 'local',
    title: 'PX-88 Pocket Groove',
    artist: 'PX//DECK Synth',
    album: 'Demo Tape (Local)',
    trackNumber: 1,
    duration: durationSec,
    size: blob.size,
    mimeType: 'audio/wav',
    format: 'WAV',
    fileName: 'px-88-pocket-groove.wav',
    addedAt: Date.now(),
    favorite: true,
    hasCover: false,
    asciiCover: null,
    playCount: 0,
    lastPlayedAt: 0,
  };

  await saveTrackWithMedia(meta, blob, null);
  return meta;
}
