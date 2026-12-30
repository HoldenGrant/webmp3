# PX//DECK — Offline ASCII Pixel MP3 Player

A zero-dependency, mobile-first Progressive Web App (PWA) for playing local MP3/M4A/WAV/OGG/FLAC files completely offline, with screen-off playback and lock-screen controls.

## Features

- **100% Offline**: App shell is cached via Service Worker; imported audio files, cover art, playlists, and playback position are stored locally on your device.
- **3 Ways to Add Music (No Server Upload)**:
  1. **Zero-Copy Link Folder (Desktop Chrome / Edge / Brave):** Tap `TRACKS → + ADD → + LINK FOLDER (NO COPY)`. Reads MP3s straight from your folder on disk without duplicating audio bytes into browser storage. Use `? → RESCAN LINKED FOLDERS` after adding new songs.
  2. **Copy-Import (iOS / Android / Any Browser):** Tap `TRACKS → + ADD → + PICK MP3 / AUDIO FILES` (or `+ PICK MUSIC FOLDER`). Saves a local copy in IndexedDB so phones can reopen and play offline with the screen off.
  3. **Auto-Loading `music/` Folder:** Drop audio files directly into the project's `music/` folder. On the local dev server they appear automatically on reload (or via `TRACKS → + ADD → ↻ SYNC music/ FOLDER`) and cache offline in Cache Storage. Before deploying to a static host that disables directory listing (GitHub Pages, Cloudflare Pages, Netlify), run:
     ```sh
     node scripts/scan-music.mjs
     ```
- **Screen-Off Playback**: Uses native HTML5 `<audio>` + Media Session API (no `AudioContext.createMediaElementSource()` graph that iOS suspends when locked), with pre-cached next-track Object URLs for smooth background track transitions.
- **ASCII Pixel Pocket Deck UI**: Twin-reel animated cassette display (pauses when screen is hidden), optional ASCII-mosaic album art from embedded ID3 `APIC` tags, stepped ASCII progress scrubber, 3 switchable palettes (`AMBER`, `LCD`, `P31`), playlists, queue, tag editor, sleep timer, playback speed (`0.75x–2.0x`), and an offline 8-bit demo track.

## Run Locally

Serve this folder over HTTP (`localhost` counts as a secure context for Service Workers):

```sh
python3 -m http.server 8765
```

Then open `http://127.0.0.1:8765`.

## Install on Phone (iOS / Android)

Mobile browsers require **HTTPS** (or `localhost`) to install PWAs and register Service Workers. Host this static folder anywhere (e.g., GitHub Pages, Cloudflare Pages, Netlify, or Tailscale Serve):

- **iPhone / iPad (Safari):** Open the URL → tap **Share** → **Add to Home Screen**.
- **Android (Chrome):** Open the URL → tap **GET** in the header (or menu → **Install app**).
