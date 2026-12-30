import { getAudioBlob, getCoverBlob, getFileHandle, setState } from './db.js';
import { getBundledAudioBlob } from './musicFolder.js';
import {
  createQueueState,
  toggleShuffle as toggleQueueShuffle,
  cycleRepeat as cycleQueueRepeat,
  getNextTrackId,
  getPrevTrackId,
  insertPlayNext as queueInsertPlayNext,
  appendToQueue as queueAppend,
  removeFromQueue as queueRemove,
  clearUpcoming as queueClearUpcoming,
} from './queue.js';
import { generateDefaultArtworkDataUrl, THEME_PALETTES } from './asciiArt.js';

const MAX_CACHED_URLS = 5;

/**
 * Screen-off-safe HTML5 <audio> player engine.
 *
 * IMPORTANT: Deliberately does NOT attach AudioContext.createMediaElementSource()
 * to the <audio> element, because mobile browsers (especially iOS Safari) silence
 * or suspend Web Audio graphs when the screen turns off.
 */
export class DeckPlayer extends EventTarget {
  constructor() {
    super();
    this.audio = new Audio();
    this.audio.preload = 'auto';
    this.audio.playsInline = true;
    this.audio.setAttribute('playsinline', '');
    this.audio.preservesPitch = true;
    if ('webkitPreservesPitch' in this.audio) {
      this.audio.webkitPreservesPitch = true;
    }

    this.tracksById = new Map();
    this.urlCache = new Map(); // trackId -> objectUrl (LRU ordered)
    this.coverUrlCache = new Map(); // trackId -> cover objectUrl
    this.defaultArtDataUrl = '';
    this.themeId = 'amber';

    this.queue = createQueueState([], null, false);
    this.repeatMode = 'off'; // 'off' | 'all' | 'one'
    this.currentTrackId = null;
    this.isPlaying = false;
    this.playbackRate = 1;
    this.lastPersistAt = 0;
    this.pendingSeekTime = null;
    this.loadToken = 0;

    // Sleep timer state
    this.sleepMode = 'off'; // 'off' | '15' | '30' | '60' | 'track'
    this.sleepEndAt = 0;
    this.sleepTimeout = null;

    this._bindAudioEvents();
    this._bindMediaSession();
    this._bindLifecycleEvents();
  }

  _emit(type, detail = {}) {
    this.dispatchEvent(new CustomEvent(type, { detail }));
  }

  setTracks(tracks) {
    this.tracksById.clear();
    for (const t of tracks || []) {
      this.tracksById.set(t.id, t);
    }
    // Prune deleted tracks from queue
    const validOrder = this.queue.order.filter((id) => this.tracksById.has(id));
    const validOrig = this.queue.originalOrder.filter((id) => this.tracksById.has(id));
    if (validOrder.length !== this.queue.order.length || validOrig.length !== this.queue.originalOrder.length) {
      this.queue = {
        ...this.queue,
        order: validOrder,
        originalOrder: validOrig,
      };
      this._emit('queuechange', this.getQueueSnapshot());
    }
  }

  setTheme(themeId) {
    this.themeId = THEME_PALETTES[themeId] ? themeId : 'amber';
    this.defaultArtDataUrl = '';
    if (this.currentTrackId) {
      const track = this.tracksById.get(this.currentTrackId);
      if (track && !track.hasCover) {
        this._updateMediaSessionMetadata(track);
      }
    }
  }

  getCurrentTrack() {
    return this.currentTrackId ? this.tracksById.get(this.currentTrackId) || null : null;
  }

  getQueueSnapshot() {
    return {
      order: [...this.queue.order],
      originalOrder: [...this.queue.originalOrder],
      shuffle: this.queue.shuffle,
      repeatMode: this.repeatMode,
      currentTrackId: this.currentTrackId,
    };
  }

  getSleepSnapshot() {
    if (this.sleepMode === 'off') return { mode: 'off', remainingMs: 0 };
    if (this.sleepMode === 'track') return { mode: 'track', remainingMs: 0 };
    const remainingMs = Math.max(0, this.sleepEndAt - Date.now());
    return { mode: this.sleepMode, remainingMs };
  }

  _bindAudioEvents() {
    this.audio.addEventListener('play', () => {
      this.isPlaying = true;
      this._setMediaPlaybackState('playing');
      this._emit('statechange', { isPlaying: true });
      this._updatePositionState();
    });

    this.audio.addEventListener('pause', () => {
      this.isPlaying = false;
      this._setMediaPlaybackState('paused');
      this._emit('statechange', { isPlaying: false });
      this.persistState(true);
    });

    this.audio.addEventListener('loadedmetadata', () => {
      if (this.pendingSeekTime !== null && Number.isFinite(this.audio.duration)) {
        const clamped = Math.max(0, Math.min(this.audio.duration, this.pendingSeekTime));
        this.audio.currentTime = clamped;
        this.pendingSeekTime = null;
      }
      this.audio.playbackRate = this.playbackRate;
      this._emit('timeupdate', {
        currentTime: this.audio.currentTime || 0,
        duration: this._getEffectiveDuration(),
      });
      this._updatePositionState();
    });

    this.audio.addEventListener('timeupdate', () => {
      this._emit('timeupdate', {
        currentTime: this.audio.currentTime || 0,
        duration: this._getEffectiveDuration(),
      });
      this._updatePositionState();
      this.persistState(false);
    });

    this.audio.addEventListener('ended', () => {
      this._handleEnded();
    });

    this.audio.addEventListener('error', () => {
      const track = this.getCurrentTrack();
      this._emit('error', {
        message: track
          ? `Could not decode "${track.title}".`
          : 'Audio playback error.',
      });
      this.isPlaying = false;
      this._emit('statechange', { isPlaying: false });
    });
  }

  _bindMediaSession() {
    if (!('mediaSession' in navigator)) return;
    const ms = navigator.mediaSession;
    const safeHandle = (action, handler) => {
      try {
        ms.setActionHandler(action, handler);
      } catch {
        // Some browsers do not support every action handler
      }
    };

    safeHandle('play', () => this.play());
    safeHandle('pause', () => this.pause());
    safeHandle('previoustrack', () => this.prev());
    safeHandle('nexttrack', () => this.next(true));
    safeHandle('seekbackward', (details) => {
      const offset = details && details.seekOffset ? details.seekOffset : 10;
      this.seekBy(-offset);
    });
    safeHandle('seekforward', (details) => {
      const offset = details && details.seekOffset ? details.seekOffset : 10;
      this.seekBy(offset);
    });
    safeHandle('seekto', (details) => {
      if (details && Number.isFinite(details.seekTime)) {
        this.seekTo(details.seekTime);
      }
    });
    safeHandle('stop', () => {
      this.pause();
      this.seekTo(0);
    });
  }

  _bindLifecycleEvents() {
    window.addEventListener('pagehide', () => {
      this.persistState(true);
    });
  }

  _getEffectiveDuration() {
    if (Number.isFinite(this.audio.duration) && this.audio.duration > 0) {
      return this.audio.duration;
    }
    const track = this.getCurrentTrack();
    return track && Number.isFinite(track.duration) ? track.duration : 0;
  }

  _setMediaPlaybackState(state) {
    if ('mediaSession' in navigator) {
      try {
        navigator.mediaSession.playbackState = state;
      } catch {
        // ignore
      }
    }
  }

  _updatePositionState() {
    if (!('mediaSession' in navigator) || typeof navigator.mediaSession.setPositionState !== 'function') {
      return;
    }
    const duration = this._getEffectiveDuration();
    const position = this.audio.currentTime || 0;
    if (Number.isFinite(duration) && duration > 0 && position >= 0 && position <= duration) {
      try {
        navigator.mediaSession.setPositionState({
          duration,
          playbackRate: this.playbackRate || 1,
          position,
        });
      } catch {
        // Ignore transient invalid state errors
      }
    }
  }

  async _getCoverArtworkUrl(track) {
    if (!track) return '';
    if (track.hasCover) {
      if (this.coverUrlCache.has(track.id)) {
        return this.coverUrlCache.get(track.id);
      }
      const coverBlob = await getCoverBlob(track.id);
      if (coverBlob) {
        const url = URL.createObjectURL(coverBlob);
        this.coverUrlCache.set(track.id, url);
        return url;
      }
    }
    const palette = THEME_PALETTES[this.themeId] || THEME_PALETTES.amber;
    this.defaultArtDataUrl = generateDefaultArtworkDataUrl(track.title, track.artist, palette);
    return this.defaultArtDataUrl;
  }

  async _updateMediaSessionMetadata(track) {
    if (!('mediaSession' in navigator) || typeof MediaMetadata === 'undefined' || !track) return;
    try {
      const artUrl = await this._getCoverArtworkUrl(track);
      const artwork = artUrl
        ? [{ src: artUrl, sizes: '512x512', type: track.hasCover ? 'image/jpeg' : 'image/png' }]
        : [];
      navigator.mediaSession.metadata = new MediaMetadata({
        title: track.title || 'Untitled Track',
        artist: track.artist || 'Unknown Artist',
        album: track.album || 'Local Library',
        artwork,
      });
    } catch {
      // ignore metadata errors
    }
  }

  _touchUrlCache(trackId, url) {
    if (this.urlCache.has(trackId)) {
      this.urlCache.delete(trackId);
    }
    this.urlCache.set(trackId, url);
    while (this.urlCache.size > MAX_CACHED_URLS) {
      const oldestKey = this.urlCache.keys().next().value;
      if (oldestKey === this.currentTrackId) {
        // Keep current track pinned
        const val = this.urlCache.get(oldestKey);
        this.urlCache.delete(oldestKey);
        this.urlCache.set(oldestKey, val);
        if (this.urlCache.size <= MAX_CACHED_URLS) break;
        const secondOldest = this.urlCache.keys().next().value;
        if (secondOldest === this.currentTrackId) break;
        URL.revokeObjectURL(this.urlCache.get(secondOldest));
        this.urlCache.delete(secondOldest);
      } else {
        URL.revokeObjectURL(this.urlCache.get(oldestKey));
        this.urlCache.delete(oldestKey);
      }
    }
  }

  async _ensureAudioUrl(trackId, { allowPermissionPrompt = false } = {}) {
    if (!trackId) return null;
    if (this.urlCache.has(trackId)) {
      const existing = this.urlCache.get(trackId);
      this._touchUrlCache(trackId, existing);
      return existing;
    }

    const track = this.tracksById.get(trackId);
    let blob = null;

    if (track && track.source === 'linked') {
      const rec = await getFileHandle(trackId);
      if (!rec || !rec.handle) return null;
      let perm = await rec.handle.queryPermission({ mode: 'read' });
      if (perm !== 'granted') {
        if (!allowPermissionPrompt || typeof rec.handle.requestPermission !== 'function') {
          return null;
        }
        perm = await rec.handle.requestPermission({ mode: 'read' });
      }
      if (perm !== 'granted') {
        this._emit('error', { message: 'Tap Play to re-grant folder access.' });
        return null;
      }
      blob = await rec.handle.getFile();
    } else if (track && track.source === 'bundled' && track.url) {
      try {
        blob = await getBundledAudioBlob(track.url);
      } catch {
        return null;
      }
    } else {
      blob = await getAudioBlob(trackId);
    }

    if (!blob) return null;
    const url = URL.createObjectURL(blob);
    this._touchUrlCache(trackId, url);
    return url;
  }

  /**
   * Pre-fetches the next (and previous) track blobs into Object URLs
   * so that on the `ended` event we can swap `audio.src` and call `audio.play()`
   * synchronously in the same tick (critical for iOS Safari screen-off playback).
   */
  _prefetchNeighbors() {
    const nextId = getNextTrackId(this.queue, this.currentTrackId, this.repeatMode, false);
    const prevInfo = getPrevTrackId(this.queue, this.currentTrackId, this.repeatMode, 0);
    if (nextId && nextId !== this.currentTrackId && !this.urlCache.has(nextId)) {
      this._ensureAudioUrl(nextId, { allowPermissionPrompt: false }).catch(() => {});
    }
    if (
      prevInfo.action === 'play' &&
      prevInfo.trackId &&
      prevInfo.trackId !== this.currentTrackId &&
      !this.urlCache.has(prevInfo.trackId)
    ) {
      this._ensureAudioUrl(prevInfo.trackId, { allowPermissionPrompt: false }).catch(() => {});
    }
  }

  _handleEnded() {
    // Honor "end of current track" sleep timer
    if (this.sleepMode === 'track') {
      this.setSleepTimer('off');
      this.isPlaying = false;
      this.audio.currentTime = 0;
      this._emit('statechange', { isPlaying: false });
      this._emit('sleepfired', {});
      this.persistState(true);
      return;
    }

    const nextId = getNextTrackId(this.queue, this.currentTrackId, this.repeatMode, false);
    if (!nextId) {
      this.isPlaying = false;
      this._setMediaPlaybackState('none');
      this._emit('statechange', { isPlaying: false });
      this.persistState(true);
      return;
    }

    // Repeat single track synchronously
    if (nextId === this.currentTrackId) {
      this.audio.currentTime = 0;
      this.audio.play().catch(() => {});
      return;
    }

    // SYNCHRONOUS swap when URL is pre-cached to keep mobile background session alive
    const preCachedUrl = this.urlCache.get(nextId);
    const nextTrack = this.tracksById.get(nextId);
    if (preCachedUrl && nextTrack) {
      this.currentTrackId = nextId;
      this.pendingSeekTime = null;
      this.audio.src = preCachedUrl;
      this.audio.playbackRate = this.playbackRate;
      const playPromise = this.audio.play();
      if (playPromise && typeof playPromise.catch === 'function') {
        playPromise.catch(() => {
          this.isPlaying = false;
          this._emit('statechange', { isPlaying: false });
        });
      }
      this._touchUrlCache(nextId, preCachedUrl);
      this._updateMediaSessionMetadata(nextTrack);
      this._emit('trackchange', { track: nextTrack });
      this._emit('queuechange', this.getQueueSnapshot());
      this._emit('trackplayed', { trackId: nextId });
      this._prefetchNeighbors();
      this.persistState(true);
      return;
    }

    // Fallback async load if somehow not cached
    this.loadTrack(nextId, { autoplay: true });
  }

  async playQueue(trackIds, startId = null) {
    this.queue = createQueueState(trackIds, startId, this.queue.shuffle);
    const targetId = startId || this.queue.order[0];
    this._emit('queuechange', this.getQueueSnapshot());
    if (targetId) {
      await this.loadTrack(targetId, { autoplay: true });
    }
  }

  async loadTrack(trackId, { autoplay = false, startTime = 0 } = {}) {
    const track = this.tracksById.get(trackId);
    if (!track) return false;

    const myToken = ++this.loadToken;
    this.currentTrackId = trackId;
    this.pendingSeekTime = startTime > 0 ? startTime : null;

    if (!this.queue.order.includes(trackId)) {
      this.queue = queueAppend(this.queue, trackId);
      this._emit('queuechange', this.getQueueSnapshot());
    }

    this._emit('trackchange', { track });

    const url = await this._ensureAudioUrl(trackId, { allowPermissionPrompt: autoplay });
    if (myToken !== this.loadToken) return false;
    if (!url) {
      this._emit('error', { message: `Audio data missing for "${track.title}".` });
      return false;
    }

    this.audio.src = url;
    this.audio.playbackRate = this.playbackRate;
    this._updateMediaSessionMetadata(track);
    this._prefetchNeighbors();

    if (autoplay) {
      try {
        await this.audio.play();
        this._emit('trackplayed', { trackId });
      } catch {
        this.isPlaying = false;
        this._emit('statechange', { isPlaying: false });
      }
    } else {
      this._emit('timeupdate', {
        currentTime: startTime || 0,
        duration: track.duration || 0,
      });
    }

    this.persistState(true);
    return true;
  }

  async play() {
    if (!this.currentTrackId) {
      if (this.queue.order.length > 0) {
        return this.loadTrack(this.queue.order[0], { autoplay: true });
      }
      return false;
    }
    if (!this.audio.src) {
      return this.loadTrack(this.currentTrackId, { autoplay: true, startTime: this.pendingSeekTime || 0 });
    }
    try {
      await this.audio.play();
      return true;
    } catch {
      this._emit('error', { message: 'Tap Play again to start audio.' });
      return false;
    }
  }

  pause() {
    this.audio.pause();
  }

  togglePlay() {
    if (this.isPlaying) {
      this.pause();
    } else {
      this.play();
    }
  }

  async next(manual = true) {
    const nextId = getNextTrackId(this.queue, this.currentTrackId, this.repeatMode, manual);
    if (!nextId) return;
    if (nextId === this.currentTrackId) {
      this.seekTo(0);
      if (!this.isPlaying) await this.play();
      return;
    }
    await this.loadTrack(nextId, { autoplay: true });
  }

  async prev() {
    const res = getPrevTrackId(
      this.queue,
      this.currentTrackId,
      this.repeatMode,
      this.audio.currentTime || 0
    );
    if (res.action === 'restart') {
      this.seekTo(0);
      return;
    }
    if (res.action === 'play' && res.trackId) {
      await this.loadTrack(res.trackId, { autoplay: this.isPlaying });
    }
  }

  seekTo(seconds) {
    const dur = this._getEffectiveDuration();
    const clamped = Math.max(0, dur > 0 ? Math.min(dur, seconds) : seconds);
    if (this.audio.readyState >= 1) {
      this.audio.currentTime = clamped;
    } else {
      this.pendingSeekTime = clamped;
    }
    this._emit('timeupdate', { currentTime: clamped, duration: dur });
    this._updatePositionState();
    this.persistState(true);
  }

  seekBy(deltaSeconds) {
    this.seekTo((this.audio.currentTime || 0) + deltaSeconds);
  }

  setPlaybackRate(rate) {
    const safeRate = Number(rate) || 1;
    this.playbackRate = safeRate;
    this.audio.playbackRate = safeRate;
    this._emit('statechange', { isPlaying: this.isPlaying, playbackRate: safeRate });
    this._updatePositionState();
    this.persistState(true);
  }

  toggleShuffle() {
    this.queue = toggleQueueShuffle(this.queue, this.currentTrackId);
    this._prefetchNeighbors();
    this._emit('queuechange', this.getQueueSnapshot());
    this.persistState(true);
    return this.queue.shuffle;
  }

  cycleRepeat() {
    this.repeatMode = cycleQueueRepeat(this.repeatMode);
    this._prefetchNeighbors();
    this._emit('queuechange', this.getQueueSnapshot());
    this.persistState(true);
    return this.repeatMode;
  }

  playNext(trackId) {
    this.queue = queueInsertPlayNext(this.queue, this.currentTrackId, trackId);
    this._prefetchNeighbors();
    this._emit('queuechange', this.getQueueSnapshot());
    this.persistState(true);
  }

  addToQueue(trackId) {
    this.queue = queueAppend(this.queue, trackId);
    this._prefetchNeighbors();
    this._emit('queuechange', this.getQueueSnapshot());
    this.persistState(true);
  }

  removeFromQueue(trackId) {
    if (trackId === this.currentTrackId) return;
    this.queue = queueRemove(this.queue, trackId);
    this._prefetchNeighbors();
    this._emit('queuechange', this.getQueueSnapshot());
    this.persistState(true);
  }

  clearUpcoming() {
    this.queue = queueClearUpcoming(this.queue, this.currentTrackId);
    this._prefetchNeighbors();
    this._emit('queuechange', this.getQueueSnapshot());
    this.persistState(true);
  }

  setSleepTimer(mode) {
    if (this.sleepTimeout) {
      clearTimeout(this.sleepTimeout);
      this.sleepTimeout = null;
    }
    this.sleepMode = mode || 'off';
    this.sleepEndAt = 0;

    if (this.sleepMode === '15' || this.sleepMode === '30' || this.sleepMode === '60') {
      const minutes = Number.parseInt(this.sleepMode, 10);
      const ms = minutes * 60 * 1000;
      this.sleepEndAt = Date.now() + ms;
      this.sleepTimeout = setTimeout(() => {
        this.pause();
        this.sleepMode = 'off';
        this.sleepEndAt = 0;
        this.sleepTimeout = null;
        this._emit('sleepchange', this.getSleepSnapshot());
        this._emit('sleepfired', {});
      }, ms);
    }

    this._emit('sleepchange', this.getSleepSnapshot());
  }

  evictTrack(trackId) {
    if (this.urlCache.has(trackId)) {
      URL.revokeObjectURL(this.urlCache.get(trackId));
      this.urlCache.delete(trackId);
    }
    if (this.coverUrlCache.has(trackId)) {
      URL.revokeObjectURL(this.coverUrlCache.get(trackId));
      this.coverUrlCache.delete(trackId);
    }
    if (this.currentTrackId === trackId) {
      const nextId = getNextTrackId(this.queue, trackId, 'off', false);
      this.queue = queueRemove(this.queue, trackId);
      this.tracksById.delete(trackId);
      if (nextId && nextId !== trackId) {
        this.loadTrack(nextId, { autoplay: this.isPlaying });
      } else {
        this.pause();
        this.audio.removeAttribute('src');
        this.audio.load();
        this.currentTrackId = null;
        this._emit('trackchange', { track: null });
        this._emit('timeupdate', { currentTime: 0, duration: 0 });
      }
      this._emit('queuechange', this.getQueueSnapshot());
    } else {
      this.queue = queueRemove(this.queue, trackId);
      this.tracksById.delete(trackId);
      this._emit('queuechange', this.getQueueSnapshot());
    }
    this.persistState(true);
  }

  persistState(force = false) {
    const now = Date.now();
    if (!force && now - this.lastPersistAt < 5000) return;
    this.lastPersistAt = now;
    setState('playback', {
      currentTrackId: this.currentTrackId,
      currentTime: this.audio.currentTime || 0,
      queueOrder: this.queue.order,
      queueOriginalOrder: this.queue.originalOrder,
      shuffle: this.queue.shuffle,
      repeatMode: this.repeatMode,
      playbackRate: this.playbackRate,
    }).catch(() => {});
  }

  restoreState(saved) {
    if (!saved || typeof saved !== 'object') return;
    const validOrder = (saved.queueOrder || []).filter((id) => this.tracksById.has(id));
    const validOrig = (saved.queueOriginalOrder || []).filter((id) => this.tracksById.has(id));
    this.queue = {
      order: validOrder,
      originalOrder: validOrig.length ? validOrig : validOrder,
      shuffle: Boolean(saved.shuffle),
    };
    if (['off', 'all', 'one'].includes(saved.repeatMode)) {
      this.repeatMode = saved.repeatMode;
    }
    if (Number.isFinite(saved.playbackRate) && saved.playbackRate >= 0.5 && saved.playbackRate <= 2.5) {
      this.playbackRate = saved.playbackRate;
    }
    this._emit('queuechange', this.getQueueSnapshot());
    if (saved.currentTrackId && this.tracksById.has(saved.currentTrackId)) {
      this.loadTrack(saved.currentTrackId, {
        autoplay: false,
        startTime: Number.isFinite(saved.currentTime) ? saved.currentTime : 0,
      });
    }
  }
}
