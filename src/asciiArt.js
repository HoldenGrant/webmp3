/**
 * ASCII pixel art renderers, formatters, cover mosaic converter,
 * and default lock-screen artwork generator.
 */

const REEL_SPOKES = ['|', '/', '-', '\\'];
const BLOCK_RAMP = [' ', '░', '▒', '▓', '█'];

export function formatTime(seconds) {
  if (!Number.isFinite(seconds) || seconds < 0) return '00:00';
  const total = Math.floor(seconds);
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  const mm = String(m).padStart(2, '0');
  const ss = String(s).padStart(2, '0');
  if (h > 0) return `${h}:${mm}:${ss}`;
  return `${mm}:${ss}`;
}

export function formatBytes(bytes) {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 KB';
  if (bytes < 1024 * 1024) {
    return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  }
  if (bytes < 1024 * 1024 * 1024) {
    return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  }
  return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} GB`;
}

export function renderProgressBar(current, duration, width = 20) {
  const safeWidth = Math.max(4, Math.floor(width));
  if (!Number.isFinite(duration) || duration <= 0 || !Number.isFinite(current)) {
    return '░'.repeat(safeWidth);
  }
  const ratio = Math.max(0, Math.min(1, current / duration));
  const filled = Math.round(ratio * safeWidth);
  if (filled <= 0) return '░'.repeat(safeWidth);
  if (filled >= safeWidth) return '█'.repeat(safeWidth);
  return '█'.repeat(filled) + '░'.repeat(safeWidth - filled);
}

/**
 * Renders a playhead-marked ASCII scrub line:
 * e.g. `████████▸░░░░░░░░░░░░░`
 */
export function renderScrubLine(current, duration, width = 22) {
  const safeWidth = Math.max(4, Math.floor(width));
  if (!Number.isFinite(duration) || duration <= 0 || !Number.isFinite(current) || current <= 0) {
    return '░'.repeat(safeWidth);
  }
  const ratio = Math.max(0, Math.min(1, current / duration));
  const filled = Math.round(ratio * safeWidth);
  if (filled <= 0) return '░'.repeat(safeWidth);
  if (filled >= safeWidth) return '█'.repeat(safeWidth - 1) + '▸';
  return '█'.repeat(filled - 1) + '▸' + '░'.repeat(safeWidth - filled);
}

const VU_LEVELS_L = [7, 10, 8, 11];
const VU_LEVELS_R = [9, 6, 11, 8];

function renderVuChannel(level, width = 12) {
  const clamped = Math.max(0, Math.min(width, Math.round(level)));
  if (clamped <= 0) return '░'.repeat(width);
  const solid = Math.max(0, clamped - 2);
  const fade =
    clamped >= 2 ? '▓▒' : clamped === 1 ? '▓' : '';
  const tail = Math.max(0, width - solid - fade.length);
  return '█'.repeat(solid) + fade + '░'.repeat(tail);
}

/**
 * Fixed-width dual-channel ASCII block VU meter parts (zero AudioContext).
 */
export function getAsciiSpectrumParts(step = 0, playing = false) {
  if (!playing) {
    return {
      left: `L [${'░'.repeat(12)}]`,
      right: `R [${'░'.repeat(12)}]`,
    };
  }
  const idx = Math.abs(Math.floor(step)) % 4;
  return {
    left: `L [${renderVuChannel(VU_LEVELS_L[idx], 12)}]`,
    right: `R [${renderVuChannel(VU_LEVELS_R[idx], 12)}]`,
  };
}

/**
 * Fixed-width dual-channel ASCII block VU meter (zero AudioContext).
 */
export function getAsciiSpectrum(step = 0, playing = false) {
  const { left, right } = getAsciiSpectrumParts(step, playing);
  return `${left} ${right}`;
}

/**
 * Returns a fixed-width 9-line ASCII twin-reel cassette frame.
 * Every line is exactly 28 characters wide so layout never jitters.
 */
export function getCassetteFrame(step = 0, playing = false) {
  const idx = playing ? Math.abs(Math.floor(step)) % 4 : 0;
  const spL = REEL_SPOKES[idx];
  const spR = REEL_SPOKES[(idx + 2) % 4];
  const status = playing ? '▶ PLAY' : '■ STOP';
  const pulse = playing ? (idx % 2 === 0 ? '▸▸' : '▪▪') : '··';

  return [
    '┌──────────────────────────┐',
    `│ PX//DECK  C-90   ${status}  │`,
    '│ ╔══════════════════════╗ │',
    `│ ║  ( ${spL} ) ══${pulse}══ ( ${spR} )  ║ │`,
    '│ ║  `───´        `───´  ║ │',
    '│ ╚══════════════════════╝ │',
    '│   ┌──────────────────┐   │',
    '│   │ ○    ▓▓▓▓▓▓    ○ │   │',
    '└───┴──────────────────┴───┘',
  ].join('\n');
}

/**
 * Fixed-width 9-line x 28-col retro 90s anime headphones listener scene.
 * Uses strictly 1-column-safe ASCII/symbols so frame edges stay aligned on every OS.
 */
export function getAnimeDeckFrame(step = 0, playing = false) {
  const idx = playing ? Math.abs(Math.floor(step)) % 4 : 0;
  const nL = playing ? (idx % 2 === 0 ? '♪' : '♫') : ' ';
  const nR = playing ? (idx % 2 === 0 ? '♫' : '♪') : ' ';
  const stL = playing ? (idx % 2 === 0 ? '*' : '+') : '.';
  const stR = playing ? (idx % 2 === 0 ? '+' : '*') : '.';
  const waveL = playing ? (idx % 2 === 0 ? '((' : ' (') : '  ';
  const waveR = playing ? (idx % 2 === 0 ? '))' : ') ') : '  ';
  const eyes = !playing ? ' -  - ' : idx === 3 ? ' ^  ^ ' : ' o  o ';
  const mouth = !playing ? '  __  ' : idx % 2 === 0 ? ' \\__/ ' : '  <>  ';
  const badge = playing ? 'ON-AIR' : 'STDBY ';

  return [
    '┌──────────────────────────┐',
    `│ ${stL}  ${nL}   [ ${badge} ]   ${nR}  ${stR} │`,
    '│        ┌────────┐        │',
    `│    ${waveL} ┌┴────────┴┐ ${waveR}    │`,
    `│    ${waveL} ││ ${eyes} ││ ${waveR}    │`,
    `│    ${waveL} ││ ${mouth} ││ ${waveR}    │`,
    '│       └┬────────┬┘       │',
    `│ ${stR}  ${nR}   /──════──\\   ${nL}  ${stL} │`,
    '└──────────────────────────┘',
  ].join('\n');
}

/**
 * Pure function mapping RGBA pixel buffer (width x height) to block ASCII string.
 * Testable directly in Node.
 */
export function pixelsToAscii(rgbaData, width, height) {
  if (!rgbaData || width <= 0 || height <= 0) return '';
  const lines = [];
  for (let y = 0; y < height; y++) {
    let row = '';
    for (let x = 0; x < width; x++) {
      const i = (y * width + x) * 4;
      const a = rgbaData[i + 3] ?? 255;
      if (a < 32) {
        row += ' ';
        continue;
      }
      const r = rgbaData[i];
      const g = rgbaData[i + 1];
      const b = rgbaData[i + 2];
      const lum = (0.299 * r + 0.587 * g + 0.114 * b) / 255;
      const idx = Math.min(
        BLOCK_RAMP.length - 1,
        Math.max(0, Math.floor(lum * BLOCK_RAMP.length))
      );
      row += BLOCK_RAMP[idx];
    }
    lines.push(row);
  }
  return lines.join('\n');
}

/**
 * Converts an image Blob (album cover art) into a crisp monochrome ASCII block mosaic.
 * Returns null safely if image decoding fails.
 */
export async function imageBlobToAscii(blob, cols = 28, rows = 9) {
  if (!blob || typeof document === 'undefined') return null;
  let bitmap = null;
  let imgUrl = null;
  try {
    const canvas = document.createElement('canvas');
    canvas.width = cols;
    canvas.height = rows;
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    if (!ctx) return null;

    if (typeof createImageBitmap === 'function') {
      bitmap = await createImageBitmap(blob);
      drawCoverCrop(ctx, bitmap, bitmap.width, bitmap.height, cols, rows);
    } else {
      imgUrl = URL.createObjectURL(blob);
      const img = await loadImage(imgUrl);
      drawCoverCrop(ctx, img, img.naturalWidth, img.naturalHeight, cols, rows);
    }

    const imgData = ctx.getImageData(0, 0, cols, rows);
    return pixelsToAscii(imgData.data, cols, rows);
  } catch {
    return null;
  } finally {
    if (bitmap && typeof bitmap.close === 'function') bitmap.close();
    if (imgUrl) URL.revokeObjectURL(imgUrl);
  }
}

function loadImage(url) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('Image decode failed'));
    img.src = url;
  });
}

function drawCoverCrop(ctx, source, sw, sh, dw, dh) {
  // Correct for typical monospace character cell aspect ratio (~1:2)
  const targetRatio = (dw * 1) / (dh * 2);
  const srcRatio = sw / sh;
  let sx = 0;
  let sy = 0;
  let cropW = sw;
  let cropH = sh;

  if (srcRatio > targetRatio) {
    cropW = sh * targetRatio;
    sx = (sw - cropW) / 2;
  } else {
    cropH = sw / targetRatio;
    sy = (sh - cropH) / 2;
  }

  ctx.drawImage(source, sx, sy, cropW, cropH, 0, 0, dw, dh);
}

/**
 * Generates a crisp 512x512 pixel-art cassette artwork PNG data URL
 * for MediaSession lock-screen display when a track has no embedded cover.
 */
export function generateDefaultArtworkDataUrl(title = 'PX//DECK', artist = 'LOCAL TAPE', palette = {}) {
  if (typeof document === 'undefined') return '';
  const bg = palette.bg || '#13110E';
  const screen = palette.screen || '#1B1712';
  const primary = palette.primary || '#F5B841';
  const muted = palette.muted || '#9E7B3B';
  const bright = palette.bright || '#FFE5A0';
  const accent = palette.accent || '#E86A33';

  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 512;
  const ctx = canvas.getContext('2d');
  if (!ctx) return '';

  ctx.imageSmoothingEnabled = false;

  // Background
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, 512, 512);

  // Outer pixel frame
  ctx.fillStyle = muted;
  ctx.fillRect(24, 24, 464, 464);
  ctx.fillStyle = screen;
  ctx.fillRect(32, 32, 448, 448);

  // Header brand
  ctx.fillStyle = primary;
  ctx.font = 'bold 28px monospace';
  ctx.textAlign = 'center';
  ctx.fillText('PX//DECK  HI-BIAS C-90', 256, 86);

  // Cassette body
  ctx.fillStyle = primary;
  ctx.fillRect(64, 128, 384, 232);
  ctx.fillStyle = bright;
  ctx.fillRect(72, 136, 368, 8);
  ctx.fillStyle = screen;
  ctx.fillRect(76, 148, 360, 196);

  // Label strip
  ctx.fillStyle = primary;
  ctx.fillRect(92, 164, 328, 38);
  ctx.fillStyle = accent;
  ctx.fillRect(100, 172, 56, 22);

  // Reel window
  ctx.fillStyle = '#252019';
  ctx.fillRect(92, 214, 328, 82);
  // Left reel
  ctx.fillStyle = primary;
  ctx.fillRect(128, 226, 58, 58);
  ctx.fillStyle = screen;
  ctx.fillRect(140, 238, 34, 34);
  ctx.fillStyle = bright;
  ctx.fillRect(152, 250, 10, 10);
  // Right reel
  ctx.fillStyle = primary;
  ctx.fillRect(326, 226, 58, 58);
  ctx.fillStyle = screen;
  ctx.fillRect(338, 238, 34, 34);
  ctx.fillStyle = bright;
  ctx.fillRect(350, 250, 10, 10);
  // Tape bridge
  ctx.fillStyle = muted;
  ctx.fillRect(190, 250, 132, 10);

  // Bottom trapezoid cutout
  ctx.fillStyle = primary;
  ctx.fillRect(112, 310, 288, 34);
  ctx.fillStyle = screen;
  ctx.fillRect(152, 320, 24, 16);
  ctx.fillRect(216, 320, 80, 16);
  ctx.fillRect(336, 320, 24, 16);

  // Track title & artist text
  const safeTitle = String(title || 'Untitled').slice(0, 24);
  const safeArtist = String(artist || 'Local Library').slice(0, 28);
  ctx.fillStyle = bright;
  ctx.font = 'bold 26px monospace';
  ctx.fillText(safeTitle, 256, 418);
  ctx.fillStyle = muted;
  ctx.font = '20px monospace';
  ctx.fillText(safeArtist, 256, 452);

  return canvas.toDataURL('image/png');
}

export const THEME_PALETTES = {
  anime: {
    id: 'anime',
    label: 'ANIME',
    bg: '#120D22',
    screen: '#1A1331',
    surface: '#231942',
    primary: '#FF77B7',
    secondary: '#5CE1E6',
    muted: '#9A7FB8',
    bright: '#FFF0F8',
    accent: '#FFD166',
  },
  magi: {
    id: 'magi',
    label: 'MAGI',
    bg: '#120707',
    screen: '#1A0B0B',
    surface: '#261010',
    primary: '#FF6B35',
    secondary: '#4DEEEA',
    muted: '#A65C4B',
    bright: '#FFE8C2',
    accent: '#FFD23F',
  },
  amber: {
    id: 'amber',
    label: 'AMBER',
    bg: '#13110E',
    screen: '#1B1712',
    surface: '#252019',
    primary: '#F5B841',
    secondary: '#FFD573',
    muted: '#9E7B3B',
    bright: '#FFE5A0',
    accent: '#E86A33',
  },
  phosphor: {
    id: 'phosphor',
    label: 'P31',
    bg: '#0B120E',
    screen: '#101A14',
    surface: '#18281E',
    primary: '#66E896',
    secondary: '#7EF9FF',
    muted: '#388557',
    bright: '#C2FFD7',
    accent: '#F28B50',
  },
  mono: {
    id: 'mono',
    label: 'MONO',
    bg: '#090909',
    screen: '#101010',
    surface: '#1A1A1A',
    primary: '#E6E6E6',
    secondary: '#BDBDBD',
    muted: '#8A8A8A',
    bright: '#FFFFFF',
    accent: '#FF5F56',
  },
  lcd: {
    id: 'lcd',
    label: 'LCD',
    bg: '#8C9B78',
    screen: '#9BAC84',
    surface: '#82936D',
    primary: '#182313',
    secondary: '#2B3F22',
    muted: '#3A4B30',
    bright: '#0D150A',
    accent: '#5C2B1E',
  },
};

export const THEME_ORDER = ['anime', 'magi', 'amber', 'phosphor', 'mono', 'lcd'];
