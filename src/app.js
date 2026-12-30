import {
  getAllTracks,
  updateTrackMeta,
  deleteTrack,
  getAllPlaylists,
  getAllDirHandles,
  savePlaylist,
  deletePlaylist,
  getState,
  setState,
  clearAllData,
  getStorageEstimate,
} from './db.js';
import {
  importFiles,
  importDemoTrack,
  isFolderLinkSupported,
  linkLocalFolder,
  rescanLinkedFolders,
} from './importer.js';
import { syncMusicFolder } from './musicFolder.js';
import { DeckPlayer } from './player.js';
import {
  getCassetteFrame,
  getAnimeDeckFrame,
  getAsciiSpectrumParts,
  formatTime,
  formatBytes,
  renderScrubLine,
  THEME_PALETTES,
  THEME_ORDER,
} from './asciiArt.js';
import {
  renderTrackList,
  renderPlaylistList,
  renderQueueList,
  formatTelemetry,
  formatProgressLine,
} from './ui.js';

const SPEED_OPTIONS = [0.75, 1, 1.25, 1.5, 2];
const SORT_OPTIONS = [
  { id: 'recent', label: 'NEW' },
  { id: 'title', label: 'A-Z' },
  { id: 'artist', label: 'ART' },
];

const state = {
  tracks: [],
  tracksById: new Map(),
  playlists: [],
  theme: 'anime',
  activeTab: 'deck', // deck | tracks | lists
  filterFavOnly: false,
  sortIndex: 0,
  searchQuery: '',
  activePlaylistId: null, // null | '__all__' | '__favs__' | '__recent__' | playlist.id
  showRemainingTime: false,
  visualMode: 'anime', // 'anime' | 'tape' | 'art'
  reelStep: 0,
  reelTimer: null,
  sleepDisplayTimer: null,
  swStatus: 'CHECKING',
  deferredInstallPrompt: null,
  editingTrackId: null,
  editingPlaylistId: null,
  addingTrackToPlId: null,
  isScrubbing: false,
  currentDuration: 0,
  currentTime: 0,
};

const player = new DeckPlayer();

// DOM references
const $ = (id) => document.getElementById(id);

const dom = {
  themeColorMeta: $('theme-color-meta'),
  netStatus: $('net-status'),
  btnInstall: $('btn-install'),
  btnTheme: $('btn-theme'),
  btnInfo: $('btn-info'),
  panelDeck: $('panel-deck'),
  panelTracks: $('panel-tracks'),
  panelLists: $('panel-lists'),
  playLed: $('play-led'),
  deckStateText: $('deck-state-text'),
  btnArtToggle: $('btn-art-toggle'),
  asciiArt: $('ascii-art'),
  asciiVu: $('ascii-vu'),
  vuLeft: $('vu-left'),
  vuRight: $('vu-right'),
  deckTitle: $('deck-title'),
  deckSubtitle: $('deck-subtitle'),
  deckTelemetry: $('deck-telemetry'),
  btnDeckFav: $('btn-deck-fav'),
  scrubBarText: $('scrub-bar-text'),
  scrubRange: $('scrub-range'),
  timeElapsed: $('time-elapsed'),
  sleepBadge: $('sleep-badge'),
  btnTimeMode: $('btn-time-mode'),
  btnShuffle: $('btn-shuffle'),
  btnPrev: $('btn-prev'),
  btnPlay: $('btn-play'),
  btnNext: $('btn-next'),
  btnRepeat: $('btn-repeat'),
  btnDeckAddlist: $('btn-deck-addlist'),
  btnSleep: $('btn-sleep'),
  btnSpeed: $('btn-speed'),
  btnQueueOpen: $('btn-queue-open'),
  queueCount: $('queue-count'),
  btnAddOpen: $('btn-add-open'),
  dialogImport: $('dialog-import'),
  btnLinkFolder: $('btn-link-folder'),
  btnImportFiles: $('btn-import-files'),
  btnImportFolder: $('btn-import-folder'),
  btnSyncMusic: $('btn-sync-music'),
  btnImportDemo: $('btn-import-demo'),
  btnRescanLinked: $('btn-rescan-linked'),
  inputFiles: $('input-files'),
  inputFolder: $('input-folder'),
  activeListBanner: $('active-list-banner'),
  activeListName: $('active-list-name'),
  btnBannerShuffle: $('btn-banner-shuffle'),
  btnBannerClear: $('btn-banner-clear'),
  searchInput: $('search-input'),
  btnFilterAll: $('btn-filter-all'),
  btnFilterFav: $('btn-filter-fav'),
  countAll: $('count-all'),
  countFav: $('count-fav'),
  btnSort: $('btn-sort'),
  btnPlayAll: $('btn-play-all'),
  importProgress: $('import-progress'),
  importProgressText: $('import-progress-text'),
  importProgressBar: $('import-progress-bar'),
  trackList: $('track-list'),
  btnNewPlaylist: $('btn-new-playlist'),
  playlistList: $('playlist-list'),
  btnQueueClearModal: $('btn-queue-clear-modal'),
  queueListModal: $('queue-list-modal'),
  miniPlayer: $('mini-player'),
  miniProgressFill: $('mini-progress-fill'),
  btnMiniOpen: $('btn-mini-open'),
  miniIndicator: $('mini-indicator'),
  miniTitle: $('mini-title'),
  miniArtist: $('mini-artist'),
  btnMiniPlay: $('btn-mini-play'),
  btnMiniNext: $('btn-mini-next'),
  dialogTrack: $('dialog-track'),
  trackOpsTitle: $('track-ops-title'),
  opsPlayNext: $('ops-play-next'),
  opsAddQueue: $('ops-add-queue'),
  opsAddPlaylist: $('ops-add-playlist'),
  opsToggleFav: $('ops-toggle-fav'),
  opsDelete: $('ops-delete'),
  formEditTrack: $('form-edit-track'),
  editTitle: $('edit-title'),
  editArtist: $('edit-artist'),
  editAlbum: $('edit-album'),
  dialogPlaylistForm: $('dialog-playlist-form'),
  playlistFormTitle: $('playlist-form-title'),
  formPlaylist: $('form-playlist'),
  playlistNameInput: $('playlist-name-input'),
  dialogAddToPl: $('dialog-add-to-playlist'),
  addToPlTrackName: $('add-to-pl-track-name'),
  addToPlList: $('add-to-pl-list'),
  btnQuickNewPl: $('btn-quick-new-pl'),
  dialogSleep: $('dialog-sleep'),
  sleepStatusText: $('sleep-status-text'),
  dialogQueue: $('dialog-queue'),
  dialogInfo: $('dialog-info'),
  infoSwStatus: $('info-sw-status'),
  infoTrackCount: $('info-track-count'),
  infoStorageUsed: $('info-storage-used'),
  infoPersistStatus: $('info-persist-status'),
  btnInfoDemo: $('btn-info-demo'),
  btnClearLibrary: $('btn-clear-library'),
  toastHost: $('toast-host'),
};

const prefersReducedMotion =
  typeof window !== 'undefined' &&
  window.matchMedia &&
  window.matchMedia('(prefers-reduced-motion: reduce)').matches;

function toast(message, durationMs = 2400) {
  const item = document.createElement('div');
  item.className = 'toast';
  item.textContent = `▶ ${message}`;
  dom.toastHost.append(item);
  setTimeout(() => item.remove(), durationMs);
}

function applyTheme(themeId, persist = true) {
  const id = THEME_PALETTES[themeId] ? themeId : 'anime';
  state.theme = id;
  document.documentElement.dataset.theme = id;
  const palette = THEME_PALETTES[id];
  dom.btnTheme.textContent = `[${palette.label}]`;
  if (dom.themeColorMeta) {
    dom.themeColorMeta.setAttribute('content', palette.bg);
  }
  player.setTheme(id);
  if (persist) {
    setState('theme', id).catch(() => {});
  }
}

function cycleTheme() {
  const idx = THEME_ORDER.indexOf(state.theme);
  const next = THEME_ORDER[(idx + 1) % THEME_ORDER.length];
  applyTheme(next, true);
  toast(`Theme: ${THEME_PALETTES[next].label}`);
}

function updateNetworkStatus() {
  const online = navigator.onLine;
  if (!online) {
    dom.netStatus.textContent = state.swStatus === 'CACHED' ? '[OFFLINE OK]' : '[OFFLINE]';
    dom.netStatus.classList.add('is-offline');
    dom.netStatus.classList.remove('is-cached');
  } else if (state.swStatus === 'CACHED') {
    dom.netStatus.textContent = '[CACHE OK]';
    dom.netStatus.classList.add('is-cached');
    dom.netStatus.classList.remove('is-offline');
  } else {
    dom.netStatus.textContent = '[ONLINE]';
    dom.netStatus.classList.remove('is-offline', 'is-cached');
  }
}

function syncTracksMap() {
  state.tracksById.clear();
  for (const t of state.tracks) {
    state.tracksById.set(t.id, t);
  }
  player.setTracks(state.tracks);
}

function getActivePlaylist() {
  if (!state.activePlaylistId || state.activePlaylistId === '__all__') return null;
  if (state.activePlaylistId === '__favs__') {
    return { id: '__favs__', name: '♥ FAVORITES', smart: true };
  }
  if (state.activePlaylistId === '__recent__') {
    return { id: '__recent__', name: 'RECENTLY PLAYED', smart: true };
  }
  return state.playlists.find((p) => p.id === state.activePlaylistId) || null;
}

function getTracksForPlaylistId(plId) {
  if (!plId || plId === '__all__') return [...state.tracks];
  if (plId === '__favs__') return state.tracks.filter((t) => t.favorite);
  if (plId === '__recent__') {
    return state.tracks
      .filter((t) => t.lastPlayedAt > 0)
      .sort((a, b) => (b.lastPlayedAt || 0) - (a.lastPlayedAt || 0));
  }
  const pl = state.playlists.find((p) => p.id === plId);
  if (!pl) return [];
  return (pl.trackIds || [])
    .map((id) => state.tracksById.get(id))
    .filter(Boolean);
}

function getVisibleTracks() {
  let list = getTracksForPlaylistId(state.activePlaylistId);

  if (state.filterFavOnly && state.activePlaylistId !== '__favs__') {
    list = list.filter((t) => t.favorite);
  }

  const q = state.searchQuery.trim().toLowerCase();
  if (q) {
    list = list.filter((t) =>
      `${t.title} ${t.artist} ${t.album} ${t.fileName}`.toLowerCase().includes(q)
    );
  }

  const sortMode = SORT_OPTIONS[state.sortIndex].id;
  if (state.activePlaylistId === '__recent__' && sortMode === 'recent') {
    return list;
  }

  // Keep user playlist order when viewing a custom playlist with default sort
  const isCustomPlaylist =
    state.activePlaylistId &&
    !['__all__', '__favs__', '__recent__'].includes(state.activePlaylistId);

  if (sortMode === 'title') {
    list.sort((a, b) => a.title.localeCompare(b.title));
  } else if (sortMode === 'artist') {
    list.sort(
      (a, b) =>
        (a.artist || '').localeCompare(b.artist || '') ||
        (a.trackNumber || 999) - (b.trackNumber || 999) ||
        a.title.localeCompare(b.title)
    );
  } else if (!isCustomPlaylist) {
    list.sort((a, b) => (b.addedAt || 0) - (a.addedAt || 0));
  }
  return list;
}

function getAvailableVisualModes(track) {
  const hasAsciiCover = Boolean(track && track.asciiCover);
  return hasAsciiCover ? ['anime', 'tape', 'art'] : ['anime', 'tape'];
}

function renderAsciiScreen() {
  const track = player.getCurrentTrack();
  const modes = getAvailableVisualModes(track);
  const activeMode = modes.includes(state.visualMode) ? state.visualMode : 'anime';

  dom.btnArtToggle.hidden = false;
  if (activeMode === 'art' && track && track.asciiCover) {
    dom.asciiArt.textContent = track.asciiCover;
    dom.asciiArt.classList.add('is-cover');
    dom.btnArtToggle.textContent = '[ART]';
  } else if (activeMode === 'tape') {
    dom.asciiArt.textContent = getCassetteFrame(state.reelStep, player.isPlaying);
    dom.asciiArt.classList.remove('is-cover');
    dom.btnArtToggle.textContent = '[TAPE]';
  } else {
    dom.asciiArt.textContent = getAnimeDeckFrame(state.reelStep, player.isPlaying);
    dom.asciiArt.classList.remove('is-cover');
    dom.btnArtToggle.textContent = '[ANIME]';
  }

  const vu = getAsciiSpectrumParts(state.reelStep, player.isPlaying);
  if (dom.vuLeft && dom.vuRight) {
    dom.vuLeft.textContent = vu.left;
    dom.vuRight.textContent = vu.right;
  } else if (dom.asciiVu) {
    dom.asciiVu.textContent = `${vu.left} ${vu.right}`;
  }
}

function syncReelAnimation() {
  const shouldAnimate =
    player.isPlaying && !document.hidden && !prefersReducedMotion;
  if (shouldAnimate && !state.reelTimer) {
    state.reelTimer = setInterval(() => {
      state.reelStep = (state.reelStep + 1) % 4;
      renderAsciiScreen();
    }, 280);
  } else if (!shouldAnimate && state.reelTimer) {
    clearInterval(state.reelTimer);
    state.reelTimer = null;
  }
}

function renderDeck() {
  const track = player.getCurrentTrack();
  const playing = player.isPlaying;

  dom.playLed.classList.toggle('is-playing', playing);
  dom.deckStateText.textContent = track ? (playing ? '再生中' : '一時停止') : '待機中';

  if (track) {
    dom.deckTitle.textContent = track.title;
    dom.deckSubtitle.textContent = `${track.artist || 'Unknown'} · ${track.album || 'Local'}`;
    dom.deckTelemetry.textContent = formatTelemetry(track, player.playbackRate);
    dom.btnDeckFav.disabled = false;
    dom.btnDeckFav.textContent = track.favorite ? '[♥]' : '[♡]';
    dom.btnDeckFav.classList.toggle('is-fav', Boolean(track.favorite));
    dom.btnDeckFav.setAttribute('aria-pressed', String(Boolean(track.favorite)));
    dom.btnDeckAddlist.disabled = false;
    dom.scrubRange.disabled = false;
  } else {
    dom.deckTitle.textContent = 'No tape loaded';
    dom.deckSubtitle.textContent = 'Tap [+ADD] in Tracks to load MP3s';
    dom.deckTelemetry.textContent = '[OFFLINE | LOCAL STORAGE]';
    dom.btnDeckFav.disabled = true;
    dom.btnDeckFav.textContent = '[♡]';
    dom.btnDeckFav.classList.remove('is-fav');
    dom.btnDeckFav.setAttribute('aria-pressed', 'false');
    dom.btnDeckAddlist.disabled = true;
    dom.scrubRange.disabled = true;
  }

  dom.btnPlay.textContent = playing ? '[ ▮▮ PAUSE ]' : '[ ▶ PLAY ]';
  dom.btnPlay.setAttribute('aria-label', playing ? 'Pause' : 'Play');

  const speedLabel = `${player.playbackRate % 1 === 0 ? player.playbackRate.toFixed(1) : player.playbackRate}x`;
  dom.btnSpeed.textContent = `[${speedLabel}]`;

  // Mini player
  if (track && state.activeTab !== 'deck') {
    dom.miniPlayer.hidden = false;
  } else {
    dom.miniPlayer.hidden = true;
  }
  if (track) {
    dom.miniTitle.textContent = track.title;
    dom.miniArtist.textContent = track.artist || 'Local Library';
    dom.miniIndicator.textContent = playing ? '▸' : '▮';
    dom.btnMiniPlay.textContent = playing ? '[▮▮]' : '[▶]';
  }

  renderAsciiScreen();
  syncReelAnimation();
  renderTime();
}

function renderTime() {
  const cur = state.currentTime;
  const dur = state.currentDuration;
  dom.timeElapsed.textContent = formatTime(cur);
  if (state.showRemainingTime && dur > 0) {
    dom.btnTimeMode.textContent = `-${formatTime(Math.max(0, dur - cur))}`;
  } else {
    dom.btnTimeMode.textContent = formatTime(dur);
  }
  dom.scrubBarText.textContent = renderScrubLine(cur, dur, 22);
  const pct = dur > 0 ? Math.max(0, Math.min(100, (cur / dur) * 100)) : 0;
  if (dom.miniProgressFill) {
    dom.miniProgressFill.style.width = `${pct.toFixed(1)}%`;
  }
  if (!state.isScrubbing) {
    const val = dur > 0 ? Math.round((cur / dur) * 1000) : 0;
    dom.scrubRange.value = String(Math.max(0, Math.min(1000, val)));
  }
}

function renderQueueControls() {
  const snap = player.getQueueSnapshot();
  dom.queueCount.textContent = String(snap.order.length);

  dom.btnShuffle.classList.toggle('is-active', snap.shuffle);
  dom.btnShuffle.setAttribute('aria-pressed', String(snap.shuffle));
  dom.btnShuffle.textContent = snap.shuffle ? '[SHF*]' : '[SHF]';

  dom.btnRepeat.classList.toggle('is-active', snap.repeatMode !== 'off');
  dom.btnRepeat.textContent =
    snap.repeatMode === 'one' ? '[RPT1]' : snap.repeatMode === 'all' ? '[RPTA]' : '[RPT]';
  dom.btnRepeat.setAttribute('aria-label', `Repeat mode: ${snap.repeatMode}`);

  const opts = {
    queueOrder: snap.order,
    tracksById: state.tracksById,
    currentTrackId: snap.currentTrackId,
    isPlaying: player.isPlaying,
    onJump: (id) => {
      player.loadTrack(id, { autoplay: true });
      closeDialog(dom.dialogQueue);
    },
    onRemove: (id) => {
      player.removeFromQueue(id);
      toast('Removed from queue');
    },
  };
  renderQueueList({ container: dom.queueListModal, ...opts });
}

function renderLibrary() {
  const favCount = state.tracks.filter((t) => t.favorite).length;
  dom.countAll.textContent = String(state.tracks.length);
  dom.countFav.textContent = String(favCount);

  dom.btnFilterAll.classList.toggle('is-active', !state.filterFavOnly);
  dom.btnFilterFav.classList.toggle('is-active', state.filterFavOnly);
  dom.btnSort.textContent = `[SORT:${SORT_OPTIONS[state.sortIndex].label}]`;

  const activePl = getActivePlaylist();
  if (activePl) {
    dom.activeListBanner.hidden = false;
    dom.activeListName.textContent = activePl.name;
  } else {
    dom.activeListBanner.hidden = true;
  }

  const visible = getVisibleTracks();
  const isFiltering = Boolean(state.searchQuery.trim() || state.filterFavOnly);

  renderTrackList({
    container: dom.trackList,
    tracks: visible,
    currentTrackId: player.currentTrackId,
    isPlaying: player.isPlaying,
    isFiltering,
    activePlaylistName: activePl ? activePl.name : null,
    onSelectTrack: (trackId) => {
      const ids = visible.map((t) => t.id);
      player.playQueue(ids.length ? ids : state.tracks.map((t) => t.id), trackId);
    },
    onTrackOptions: openTrackOptions,
    onImportClick: () => openDialog(dom.dialogImport),
    onDemoClick: handleLoadDemo,
  });

  renderPlaylistList({
    container: dom.playlistList,
    tracks: state.tracks,
    playlists: state.playlists,
    onOpenPlaylist: (plId) => {
      state.activePlaylistId = plId === '__all__' ? null : plId;
      state.filterFavOnly = false;
      switchTab('tracks');
      renderLibrary();
    },
    onPlayPlaylist: (plId) => {
      const list = getTracksForPlaylistId(plId);
      if (list.length === 0) return;
      player.playQueue(list.map((t) => t.id), list[0].id);
      switchTab('deck');
      toast('Playing playlist');
    },
    onRenamePlaylist: (plId) => openPlaylistForm(plId),
    onDeletePlaylist: handleDeletePlaylist,
  });
}

function switchTab(tab) {
  state.activeTab = tab;
  document.querySelectorAll('.tab-btn').forEach((btn) => {
    const active = btn.dataset.tab === tab;
    btn.classList.toggle('is-active', active);
    if (active) btn.setAttribute('aria-current', 'page');
    else btn.removeAttribute('aria-current');
  });

  dom.panelDeck.classList.toggle('is-active', tab === 'deck');
  dom.panelTracks.classList.toggle('is-active', tab === 'tracks');
  dom.panelLists.classList.toggle('is-active', tab === 'lists');

  const track = player.getCurrentTrack();
  dom.miniPlayer.hidden = !(track && tab !== 'deck');
}

function openDialog(dialog) {
  if (dialog && typeof dialog.showModal === 'function' && !dialog.open) {
    dialog.showModal();
  }
}

function closeDialog(dialog) {
  if (dialog && dialog.open) {
    dialog.close();
  }
}

function updateSleepUi() {
  const snap = player.getSleepSnapshot();
  if (snap.mode === 'off') {
    dom.sleepBadge.hidden = true;
    dom.btnSleep.classList.remove('is-active');
    dom.btnSleep.textContent = '[ZZZ]';
    dom.sleepStatusText.textContent = 'Stops playback automatically.';
    if (state.sleepDisplayTimer) {
      clearInterval(state.sleepDisplayTimer);
      state.sleepDisplayTimer = null;
    }
    return;
  }

  dom.btnSleep.classList.add('is-active');
  dom.sleepBadge.hidden = false;

  if (snap.mode === 'track') {
    dom.sleepBadge.textContent = '[ZZZ:END]';
    dom.btnSleep.textContent = '[Z:TRK]';
    dom.sleepStatusText.textContent = 'Active: stops at the end of this track.';
    if (state.sleepDisplayTimer) {
      clearInterval(state.sleepDisplayTimer);
      state.sleepDisplayTimer = null;
    }
    return;
  }

  const mins = Math.max(1, Math.ceil(snap.remainingMs / 60000));
  dom.sleepBadge.textContent = `[ZZZ:${mins}m]`;
  dom.btnSleep.textContent = `[Z:${mins}m]`;
  dom.sleepStatusText.textContent = `Active: pausing in ~${mins} min.`;

  if (!state.sleepDisplayTimer) {
    state.sleepDisplayTimer = setInterval(updateSleepUi, 15000);
  }
}

async function handleImport(fileList) {
  if (!fileList || fileList.length === 0) return;
  dom.importProgress.hidden = false;
  dom.importProgressText.textContent = 'Scanning files...';
  dom.importProgressBar.textContent = formatProgressLine(0, 1);

  const result = await importFiles(fileList, state.tracks, ({ current, total, fileName }) => {
    const shortName = fileName.length > 22 ? fileName.slice(0, 20) + '..' : fileName;
    dom.importProgressText.textContent = `${current}/${total}: ${shortName}`;
    dom.importProgressBar.textContent = formatProgressLine(current, total);
  });

  dom.importProgress.hidden = true;
  dom.inputFiles.value = '';
  dom.inputFolder.value = '';

  if (result.imported.length > 0) {
    state.tracks.push(...result.imported);
    syncTracksMap();
    if (!player.currentTrackId) {
      await player.playQueue(state.tracks.map((t) => t.id), result.imported[0].id);
      player.pause();
    }
    renderLibrary();
    renderDeck();
    renderQueueControls();
  }

  const parts = [];
  if (result.imported.length) parts.push(`Imported ${result.imported.length}`);
  if (result.skipped) parts.push(`skipped ${result.skipped} dup`);
  if (result.failed) parts.push(`${result.failed} failed`);
  toast(parts.length ? parts.join(' · ') : 'No audio files found');
}

async function handleLinkFolder() {
  closeDialog(dom.dialogImport);
  dom.importProgress.hidden = false;
  dom.importProgressText.textContent = 'Opening folder...';
  dom.importProgressBar.textContent = formatProgressLine(0, 1);

  try {
    const result = await linkLocalFolder(state.tracks, ({ current, total, fileName }) => {
      const shortName = fileName.length > 22 ? fileName.slice(0, 20) + '..' : fileName;
      dom.importProgressText.textContent = `${current}/${total}: ${shortName}`;
      dom.importProgressBar.textContent = formatProgressLine(current, total);
    });
    dom.importProgress.hidden = true;

    if (result.imported.length > 0) {
      state.tracks.push(...result.imported);
      syncTracksMap();
      if (!player.currentTrackId) {
        await player.playQueue(state.tracks.map((t) => t.id), result.imported[0].id);
        player.pause();
      }
      renderLibrary();
      renderDeck();
      renderQueueControls();
    }

    const parts = [];
    if (result.imported.length) parts.push(`Linked ${result.imported.length}`);
    if (result.skipped) parts.push(`skipped ${result.skipped} dup`);
    if (result.failed) parts.push(`${result.failed} failed`);
    toast(parts.length ? `${parts.join(' · ')} from ${result.folderName}` : `No new audio in ${result.folderName}`);
  } catch (err) {
    dom.importProgress.hidden = true;
    if (err && err.name === 'AbortError') return;
    toast((err && err.message) || 'Could not link folder');
  }
}

async function handleRescanLinked() {
  closeDialog(dom.dialogInfo);
  dom.importProgress.hidden = false;
  dom.importProgressText.textContent = 'Rescanning linked...';
  dom.importProgressBar.textContent = formatProgressLine(0, 1);

  const result = await rescanLinkedFolders(state.tracks, ({ current, total, fileName }) => {
    const shortName = fileName.length > 22 ? fileName.slice(0, 20) + '..' : fileName;
    dom.importProgressText.textContent = `${current}/${total}: ${shortName}`;
    dom.importProgressBar.textContent = formatProgressLine(current, total);
  });
  dom.importProgress.hidden = true;

  if (result.imported.length > 0) {
    state.tracks.push(...result.imported);
    syncTracksMap();
    if (!player.currentTrackId) {
      await player.playQueue(state.tracks.map((t) => t.id), result.imported[0].id);
      player.pause();
    }
    renderLibrary();
    renderDeck();
    renderQueueControls();
    toast(`Added ${result.imported.length} new linked track${result.imported.length === 1 ? '' : 's'}`);
  } else {
    toast(result.scannedDirs ? 'Linked folders up to date' : 'Grant folder permission to rescan');
  }
}

async function handleSyncMusicFolder({ silent = false } = {}) {
  if (!silent) {
    closeDialog(dom.dialogImport);
    dom.importProgress.hidden = false;
    dom.importProgressText.textContent = 'Checking music/...';
    dom.importProgressBar.textContent = formatProgressLine(0, 1);
  }

  const result = await syncMusicFolder(state.tracks, silent ? null : ({ current, total, fileName }) => {
    const shortName = fileName.length > 22 ? fileName.slice(0, 20) + '..' : fileName;
    dom.importProgressText.textContent = `${current}/${total}: ${shortName}`;
    dom.importProgressBar.textContent = formatProgressLine(current, total);
  });

  if (!silent) dom.importProgress.hidden = true;

  if (result.removedIds.length > 0) {
    const rmSet = new Set(result.removedIds);
    state.tracks = state.tracks.filter((t) => !rmSet.has(t.id));
    result.removedIds.forEach((id) => player.evictTrack(id));
  }
  if (result.added.length > 0) {
    state.tracks.push(...result.added);
  }

  if (result.added.length > 0 || result.removedIds.length > 0) {
    syncTracksMap();
    if (!player.currentTrackId && state.tracks.length > 0) {
      await player.playQueue(state.tracks.map((t) => t.id), state.tracks[0].id);
      player.pause();
    }
    renderLibrary();
    renderDeck();
    renderQueueControls();
  }

  if (!silent) {
    if (!result.ok) {
      toast('Could not read music/ folder');
    } else if (result.added.length > 0 || result.removedIds.length > 0) {
      const parts = [];
      if (result.added.length) parts.push(`Synced ${result.added.length}`);
      if (result.removedIds.length) parts.push(`removed ${result.removedIds.length}`);
      toast(parts.join(' · '));
    } else {
      toast(result.totalFound ? 'music/ folder up to date' : 'Drop audio files into music/');
    }
  }
}

async function handleLoadDemo() {
  const existing = state.tracks.find((t) => t.fileName === 'px-88-pocket-groove.wav');
  if (existing) {
    await player.playQueue(state.tracks.map((t) => t.id), existing.id);
    closeDialog(dom.dialogImport);
    closeDialog(dom.dialogInfo);
    switchTab('deck');
    toast('Loaded demo track');
    return;
  }
  const meta = await importDemoTrack();
  state.tracks.push(meta);
  syncTracksMap();
  renderLibrary();
  await player.playQueue(state.tracks.map((t) => t.id), meta.id);
  closeDialog(dom.dialogImport);
  closeDialog(dom.dialogInfo);
  switchTab('deck');
  toast('Loaded 8-bit demo track');
}

function openTrackOptions(trackId) {
  const track = state.tracksById.get(trackId);
  if (!track) return;
  state.editingTrackId = trackId;
  dom.trackOpsTitle.textContent = `${track.title} — ${track.artist}`;
  dom.opsToggleFav.textContent = track.favorite ? '[♥ UNFAVORITE]' : '[♡ FAVORITE]';
  dom.editTitle.value = track.title || '';
  dom.editArtist.value = track.artist || '';
  dom.editAlbum.value = track.album || '';
  openDialog(dom.dialogTrack);
}

async function toggleFavorite(trackId) {
  const track = state.tracksById.get(trackId);
  if (!track) return;
  track.favorite = !track.favorite;
  await updateTrackMeta(track);
  renderLibrary();
  renderDeck();
  toast(track.favorite ? 'Added to Favorites' : 'Removed from Favorites');
}

function openPlaylistForm(playlistId = null) {
  state.editingPlaylistId = playlistId;
  if (playlistId) {
    const pl = state.playlists.find((p) => p.id === playlistId);
    dom.playlistFormTitle.textContent = 'RENAME PLAYLIST';
    dom.playlistNameInput.value = pl ? pl.name : '';
  } else {
    dom.playlistFormTitle.textContent = 'NEW PLAYLIST';
    dom.playlistNameInput.value = '';
  }
  openDialog(dom.dialogPlaylistForm);
  setTimeout(() => dom.playlistNameInput.focus(), 40);
}

async function handleDeletePlaylist(plId) {
  const pl = state.playlists.find((p) => p.id === plId);
  if (!pl) return;
  if (!window.confirm(`Delete playlist "${pl.name}"? (Your MP3 files stay in the library.)`)) {
    return;
  }
  await deletePlaylist(plId);
  state.playlists = state.playlists.filter((p) => p.id !== plId);
  if (state.activePlaylistId === plId) state.activePlaylistId = null;
  renderLibrary();
  toast(`Deleted "${pl.name}"`);
}

function openAddToPlaylistDialog(trackId) {
  const track = state.tracksById.get(trackId);
  if (!track) return;
  state.addingTrackToPlId = trackId;
  dom.addToPlTrackName.textContent = `Add "${track.title}" to:`;
  dom.addToPlList.replaceChildren();

  if (state.playlists.length === 0) {
    const hint = document.createElement('p');
    hint.className = 'dialog-hint';
    hint.textContent = 'No playlists yet. Tap + NEW LIST below.';
    dom.addToPlList.append(hint);
  } else {
    for (const pl of state.playlists) {
      const hasIt = (pl.trackIds || []).includes(trackId);
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = hasIt ? 'px-btn is-active' : 'px-btn';
      btn.textContent = `${hasIt ? '✓ ' : '+ '}${pl.name} (${(pl.trackIds || []).length})`;
      btn.addEventListener('click', async () => {
        if (hasIt) {
          pl.trackIds = pl.trackIds.filter((id) => id !== trackId);
          await savePlaylist(pl);
          toast(`Removed from ${pl.name}`);
        } else {
          pl.trackIds = [...(pl.trackIds || []), trackId];
          await savePlaylist(pl);
          toast(`Added to ${pl.name}`);
        }
        renderLibrary();
        openAddToPlaylistDialog(trackId);
      });
      dom.addToPlList.append(btn);
    }
  }
  openDialog(dom.dialogAddToPl);
}

async function refreshInfoModal() {
  dom.infoSwStatus.textContent = state.swStatus;
  dom.infoTrackCount.textContent = String(state.tracks.length);
  const dirs = await getAllDirHandles().catch(() => []);
  dom.btnRescanLinked.hidden = !isFolderLinkSupported() || dirs.length === 0;
  const est = await getStorageEstimate();
  if (est.quota > 0) {
    dom.infoStorageUsed.textContent = `${formatBytes(est.usage)} / ${formatBytes(est.quota)}`;
  } else {
    const totalBytes = state.tracks.reduce((sum, t) => sum + (t.size || 0), 0);
    dom.infoStorageUsed.textContent = formatBytes(totalBytes);
  }
  dom.infoPersistStatus.textContent = est.persisted ? 'LOCKED ON' : 'STANDARD';
}

function bindDialogBackdropDismiss() {
  document.querySelectorAll('dialog.px-dialog').forEach((dialog) => {
    dialog.addEventListener('click', (e) => {
      if (e.target === dialog) closeDialog(dialog);
    });
    dialog.querySelectorAll('[data-close]').forEach((btn) => {
      btn.addEventListener('click', () => closeDialog(dialog));
    });
  });
}

function bindEvents() {
  bindDialogBackdropDismiss();

  // Header
  dom.btnTheme.addEventListener('click', cycleTheme);
  dom.btnInfo.addEventListener('click', async () => {
    await refreshInfoModal();
    openDialog(dom.dialogInfo);
  });
  dom.btnInstall.addEventListener('click', async () => {
    if (!state.deferredInstallPrompt) return;
    state.deferredInstallPrompt.prompt();
    const res = await state.deferredInstallPrompt.userChoice;
    if (res && res.outcome === 'accepted') {
      dom.btnInstall.hidden = true;
      toast('Installed to home screen');
    }
    state.deferredInstallPrompt = null;
  });

  // Bottom tabs
  document.querySelectorAll('.tab-btn').forEach((btn) => {
    btn.addEventListener('click', () => switchTab(btn.dataset.tab));
  });

  // Deck controls
  dom.btnPlay.addEventListener('click', () => player.togglePlay());
  dom.btnPrev.addEventListener('click', () => player.prev());
  dom.btnNext.addEventListener('click', () => player.next(true));
  dom.btnShuffle.addEventListener('click', () => {
    const on = player.toggleShuffle();
    toast(on ? 'Shuffle ON' : 'Shuffle OFF');
  });
  dom.btnRepeat.addEventListener('click', () => {
    const mode = player.cycleRepeat();
    toast(`Repeat: ${mode.toUpperCase()}`);
  });
  dom.btnDeckFav.addEventListener('click', () => {
    if (player.currentTrackId) toggleFavorite(player.currentTrackId);
  });
  dom.btnDeckAddlist.addEventListener('click', () => {
    if (player.currentTrackId) openAddToPlaylistDialog(player.currentTrackId);
  });
  dom.btnArtToggle.addEventListener('click', () => {
    const modes = getAvailableVisualModes(player.getCurrentTrack());
    const idx = modes.indexOf(state.visualMode);
    state.visualMode = modes[(idx + 1) % modes.length];
    setState('visualMode', state.visualMode).catch(() => {});
    renderAsciiScreen();
    toast(`Display: ${state.visualMode.toUpperCase()}`);
  });
  dom.btnTimeMode.addEventListener('click', () => {
    state.showRemainingTime = !state.showRemainingTime;
    renderTime();
  });
  dom.btnSpeed.addEventListener('click', () => {
    const curIdx = SPEED_OPTIONS.indexOf(player.playbackRate);
    const next = SPEED_OPTIONS[(curIdx + 1) % SPEED_OPTIONS.length];
    player.setPlaybackRate(next);
    toast(`Speed: ${next}x`);
  });
  dom.btnSleep.addEventListener('click', () => {
    updateSleepUi();
    openDialog(dom.dialogSleep);
  });
  dom.btnQueueOpen.addEventListener('click', () => {
    renderQueueControls();
    openDialog(dom.dialogQueue);
  });

  // Scrubbing
  dom.scrubRange.addEventListener('input', () => {
    state.isScrubbing = true;
    const ratio = Number(dom.scrubRange.value) / 1000;
    const preview = ratio * state.currentDuration;
    state.currentTime = preview;
    dom.timeElapsed.textContent = formatTime(preview);
    dom.scrubBarText.textContent = renderScrubLine(preview, state.currentDuration, 22);
  });
  dom.scrubRange.addEventListener('change', () => {
    const ratio = Number(dom.scrubRange.value) / 1000;
    const target = ratio * state.currentDuration;
    state.isScrubbing = false;
    player.seekTo(target);
  });

  // Mini player
  dom.btnMiniOpen.addEventListener('click', () => switchTab('deck'));
  dom.btnMiniPlay.addEventListener('click', () => player.togglePlay());
  dom.btnMiniNext.addEventListener('click', () => player.next(true));

  // Library import bottom sheet
  dom.btnAddOpen.addEventListener('click', () => openDialog(dom.dialogImport));
  dom.btnLinkFolder.addEventListener('click', handleLinkFolder);
  if (!isFolderLinkSupported()) {
    dom.btnLinkFolder.hidden = true;
  }
  dom.btnImportFiles.addEventListener('click', () => {
    closeDialog(dom.dialogImport);
    dom.inputFiles.click();
  });
  dom.btnImportFolder.addEventListener('click', () => {
    closeDialog(dom.dialogImport);
    dom.inputFolder.click();
  });
  dom.btnSyncMusic.addEventListener('click', () => handleSyncMusicFolder({ silent: false }));
  dom.btnRescanLinked.addEventListener('click', handleRescanLinked);
  dom.btnImportDemo.addEventListener('click', handleLoadDemo);
  dom.inputFiles.addEventListener('change', (e) => handleImport(e.target.files));
  dom.inputFolder.addEventListener('change', (e) => handleImport(e.target.files));

  // Hide folder button if browser doesn't support webkitdirectory
  if (!('webkitdirectory' in dom.inputFolder)) {
    dom.btnImportFolder.hidden = true;
  }

  // Search, filter, sort
  dom.searchInput.addEventListener('input', () => {
    state.searchQuery = dom.searchInput.value;
    renderLibrary();
  });
  dom.btnFilterAll.addEventListener('click', () => {
    state.filterFavOnly = false;
    renderLibrary();
  });
  dom.btnFilterFav.addEventListener('click', () => {
    state.filterFavOnly = true;
    renderLibrary();
  });
  dom.btnSort.addEventListener('click', () => {
    state.sortIndex = (state.sortIndex + 1) % SORT_OPTIONS.length;
    setState('sortBy', SORT_OPTIONS[state.sortIndex].id).catch(() => {});
    renderLibrary();
  });
  dom.btnPlayAll.addEventListener('click', () => {
    const visible = getVisibleTracks();
    if (visible.length === 0) return;
    player.playQueue(visible.map((t) => t.id), visible[0].id);
    switchTab('deck');
  });

  // Active playlist banner
  dom.btnBannerShuffle.addEventListener('click', () => {
    const visible = getVisibleTracks();
    if (visible.length === 0) return;
    if (!player.queue.shuffle) player.toggleShuffle();
    const randomStart = visible[Math.floor(Math.random() * visible.length)].id;
    player.playQueue(visible.map((t) => t.id), randomStart);
    switchTab('deck');
  });
  dom.btnBannerClear.addEventListener('click', () => {
    state.activePlaylistId = null;
    renderLibrary();
  });

  // Playlists
  dom.btnNewPlaylist.addEventListener('click', () => openPlaylistForm(null));
  dom.btnQuickNewPl.addEventListener('click', () => {
    closeDialog(dom.dialogAddToPl);
    openPlaylistForm(null);
  });
  dom.formPlaylist.addEventListener('submit', async (e) => {
    e.preventDefault();
    const name = dom.playlistNameInput.value.trim();
    if (!name) return;

    if (state.editingPlaylistId) {
      const pl = state.playlists.find((p) => p.id === state.editingPlaylistId);
      if (pl) {
        pl.name = name;
        await savePlaylist(pl);
        toast(`Renamed to "${name}"`);
      }
    } else {
      const pl = {
        id: `pl-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        name,
        trackIds: state.addingTrackToPlId ? [state.addingTrackToPlId] : [],
        createdAt: Date.now(),
      };
      await savePlaylist(pl);
      state.playlists.push(pl);
      state.addingTrackToPlId = null;
      toast(`Created "${name}"`);
    }
    closeDialog(dom.dialogPlaylistForm);
    renderLibrary();
  });

  // Track options dialog
  dom.opsPlayNext.addEventListener('click', () => {
    if (!state.editingTrackId) return;
    player.playNext(state.editingTrackId);
    closeDialog(dom.dialogTrack);
    toast('Queued next');
  });
  dom.opsAddQueue.addEventListener('click', () => {
    if (!state.editingTrackId) return;
    player.addToQueue(state.editingTrackId);
    closeDialog(dom.dialogTrack);
    toast('Added to queue');
  });
  dom.opsAddPlaylist.addEventListener('click', () => {
    const id = state.editingTrackId;
    closeDialog(dom.dialogTrack);
    if (id) openAddToPlaylistDialog(id);
  });
  dom.opsToggleFav.addEventListener('click', async () => {
    if (!state.editingTrackId) return;
    await toggleFavorite(state.editingTrackId);
    const t = state.tracksById.get(state.editingTrackId);
    if (t) dom.opsToggleFav.textContent = t.favorite ? '[♥ UNFAVORITE]' : '[♡ FAVORITE]';
  });
  dom.formEditTrack.addEventListener('submit', async (e) => {
    e.preventDefault();
    const track = state.tracksById.get(state.editingTrackId);
    if (!track) return;
    track.title = dom.editTitle.value.trim() || track.title;
    track.artist = dom.editArtist.value.trim() || 'Unknown Artist';
    track.album = dom.editAlbum.value.trim() || 'Local Library';
    await updateTrackMeta(track);
    player.setTracks(state.tracks);
    if (player.currentTrackId === track.id) {
      player._updateMediaSessionMetadata(track);
    }
    closeDialog(dom.dialogTrack);
    renderLibrary();
    renderDeck();
    renderQueueControls();
    toast('Tags saved');
  });
  dom.opsDelete.addEventListener('click', async () => {
    const id = state.editingTrackId;
    const track = state.tracksById.get(id);
    if (!track) return;
    if (!window.confirm(`Remove "${track.title}" from offline storage?`)) return;
    await deleteTrack(id);
    state.tracks = state.tracks.filter((t) => t.id !== id);
    state.playlists.forEach((pl) => {
      if (Array.isArray(pl.trackIds)) {
        pl.trackIds = pl.trackIds.filter((tid) => tid !== id);
      }
    });
    player.evictTrack(id);
    syncTracksMap();
    closeDialog(dom.dialogTrack);
    renderLibrary();
    renderDeck();
    renderQueueControls();
    toast('Track deleted');
  });

  // Queue clear button
  dom.btnQueueClearModal.addEventListener('click', () => {
    player.clearUpcoming();
    toast('Cleared up next');
  });

  // Sleep timer options
  dom.dialogSleep.querySelectorAll('[data-sleep]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const mode = btn.dataset.sleep;
      player.setSleepTimer(mode);
      closeDialog(dom.dialogSleep);
      toast(
        mode === 'off'
          ? 'Sleep timer off'
          : mode === 'track'
          ? 'Stops after this track'
          : `Sleep timer: ${mode}m`
      );
    });
  });

  // Info modal actions
  dom.btnInfoDemo.addEventListener('click', handleLoadDemo);
  dom.btnClearLibrary.addEventListener('click', async () => {
    if (!window.confirm('Delete ALL stored tracks, playlists, and settings from this browser?')) {
      return;
    }
    await clearAllData();
    state.tracks = [];
    state.playlists = [];
    state.activePlaylistId = null;
    player.pause();
    player.audio.removeAttribute('src');
    player.audio.load();
    player.currentTrackId = null;
    player.queue = { order: [], originalOrder: [], shuffle: false };
    syncTracksMap();
    applyTheme('anime', false);
    closeDialog(dom.dialogInfo);
    renderLibrary();
    renderDeck();
    renderQueueControls();
    toast('All local data cleared');
  });

  // Player engine events
  player.addEventListener('trackchange', () => {
    const track = player.getCurrentTrack();
    state.currentTime = player.pendingSeekTime || 0;
    state.currentDuration = track ? track.duration || 0 : 0;
    renderDeck();
    renderLibrary();
    renderQueueControls();
  });

  player.addEventListener('statechange', () => {
    renderDeck();
    renderLibrary();
    renderQueueControls();
  });

  player.addEventListener('timeupdate', (e) => {
    if (state.isScrubbing) return;
    state.currentTime = e.detail.currentTime || 0;
    state.currentDuration = e.detail.duration || state.currentDuration || 0;
    renderTime();
  });

  player.addEventListener('queuechange', () => {
    renderQueueControls();
  });

  player.addEventListener('sleepchange', () => {
    updateSleepUi();
  });

  player.addEventListener('sleepfired', () => {
    toast('Sleep timer paused playback');
  });

  player.addEventListener('trackplayed', async (e) => {
    const track = state.tracksById.get(e.detail.trackId);
    if (!track) return;
    track.playCount = (track.playCount || 0) + 1;
    track.lastPlayedAt = Date.now();
    await updateTrackMeta(track).catch(() => {});
  });

  player.addEventListener('error', (e) => {
    toast(e.detail.message || 'Playback error');
  });

  // Lifecycle: pause visual cassette timer when screen hidden (audio stays alive!)
  document.addEventListener('visibilitychange', () => {
    syncReelAnimation();
  });

  window.addEventListener('online', updateNetworkStatus);
  window.addEventListener('offline', updateNetworkStatus);

  window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault();
    state.deferredInstallPrompt = e;
    dom.btnInstall.hidden = false;
  });

  window.addEventListener('appinstalled', () => {
    dom.btnInstall.hidden = true;
    state.deferredInstallPrompt = null;
    toast('PX//DECK installed');
  });

  // Desktop keyboard shortcuts
  window.addEventListener('keydown', (e) => {
    const tag = (document.activeElement && document.activeElement.tagName) || '';
    const typing = tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT';
    if (typing) return;
    if (document.querySelector('dialog[open]')) return;

    if (e.code === 'Space') {
      e.preventDefault();
      player.togglePlay();
    } else if (e.key === 'ArrowRight') {
      e.preventDefault();
      player.seekBy(5);
    } else if (e.key === 'ArrowLeft') {
      e.preventDefault();
      player.seekBy(-5);
    } else if (e.key === 'n' || e.key === 'N') {
      player.next(true);
    } else if (e.key === 'p' || e.key === 'P') {
      player.prev();
    } else if (e.key === 's' || e.key === 'S') {
      const on = player.toggleShuffle();
      toast(on ? 'Shuffle ON' : 'Shuffle OFF');
    } else if (e.key === 'r' || e.key === 'R') {
      const mode = player.cycleRepeat();
      toast(`Repeat: ${mode.toUpperCase()}`);
    } else if (e.key === 't' || e.key === 'T') {
      cycleTheme();
    } else if (e.key === '/') {
      e.preventDefault();
      switchTab('tracks');
      dom.searchInput.focus();
    }
  });
}

async function registerServiceWorker() {
  if (!('serviceWorker' in navigator)) {
    state.swStatus = 'UNSUPPORTED';
    updateNetworkStatus();
    return;
  }
  try {
    const reg = await navigator.serviceWorker.register('./sw.js', {
      scope: './',
      updateViaCache: 'none',
    });
    reg.update().catch(() => {});
    if (reg.active || navigator.serviceWorker.controller) {
      state.swStatus = 'CACHED';
    } else {
      state.swStatus = 'INSTALLING';
      reg.addEventListener('updatefound', () => {
        const sw = reg.installing;
        if (!sw) return;
        sw.addEventListener('statechange', () => {
          if (sw.state === 'activated' || sw.state === 'installed') {
            state.swStatus = 'CACHED';
            updateNetworkStatus();
          }
        });
      });
    }
    navigator.serviceWorker.ready.then(() => {
      state.swStatus = 'CACHED';
      updateNetworkStatus();
    });
  } catch {
    state.swStatus = 'NO SW';
  }
  updateNetworkStatus();
}

async function boot() {
  switchTab('deck');
  bindEvents();

  const [savedTheme, animeStyleApplied, savedVisualMode, savedSort, savedPlayback, tracks, playlists] =
    await Promise.all([
      getState('theme', 'anime').catch(() => 'anime'),
      getState('animeStyleApplied', false).catch(() => false),
      getState('visualMode', 'anime').catch(() => 'anime'),
      getState('sortBy', 'recent').catch(() => 'recent'),
      getState('playback', null).catch(() => null),
      getAllTracks().catch(() => []),
      getAllPlaylists().catch(() => []),
    ]);

  if (['anime', 'tape', 'art'].includes(savedVisualMode)) {
    state.visualMode = savedVisualMode;
  }

  if (!animeStyleApplied) {
    applyTheme('anime', true);
    setState('animeStyleApplied', true).catch(() => {});
  } else {
    applyTheme(savedTheme || 'anime', false);
  }

  const sortIdx = SORT_OPTIONS.findIndex((o) => o.id === savedSort);
  if (sortIdx >= 0) state.sortIndex = sortIdx;

  state.tracks = tracks;
  state.playlists = playlists;
  syncTracksMap();

  if (savedPlayback) {
    player.restoreState(savedPlayback);
  }

  renderLibrary();
  renderDeck();
  renderQueueControls();
  updateSleepUi();
  registerServiceWorker();
  handleSyncMusicFolder({ silent: true }).catch(() => {});
}

boot();
