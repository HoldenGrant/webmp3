Drop your MP3 / M4A / WAV / OGG / FLAC files into this folder!

- On the local dev server (python3 -m http.server), PX//DECK automatically detects
  any audio files placed in this folder on reload or when tapping:
  TRACKS -> + ADD -> SYNC music/ FOLDER

- Before deploying to a static host that disables directory listing
  (GitHub Pages, Cloudflare Pages, Netlify, etc.), run:
    node scripts/scan-music.mjs
  to update music/manifest.json with all tracks in this folder.
