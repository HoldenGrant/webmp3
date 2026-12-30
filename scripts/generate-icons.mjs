import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';

const OUT_DIR = path.resolve(import.meta.dirname, '..', 'icons');
fs.mkdirSync(OUT_DIR, { recursive: true });

// CRC32 table for PNG chunks
const crcTable = new Uint32Array(256);
for (let i = 0; i < 256; i++) {
  let c = i;
  for (let k = 0; k < 8; k++) {
    c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  }
  crcTable[i] = c >>> 0;
}

function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    c = crcTable[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  }
  return (c ^ 0xffffffff) >>> 0;
}

function makeChunk(type, data) {
  const typeBuf = Buffer.from(type, 'ascii');
  const lenBuf = Buffer.alloc(4);
  lenBuf.writeUInt32BE(data.length, 0);
  const crcInput = Buffer.concat([typeBuf, data]);
  const crcBuf = Buffer.alloc(4);
  crcBuf.writeUInt32BE(crc32(crcInput), 0);
  return Buffer.concat([lenBuf, typeBuf, data, crcBuf]);
}

function encodePng(width, height, rgba) {
  const signature = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);

  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // color type RGBA
  ihdr[10] = 0; // compression
  ihdr[11] = 0; // filter
  ihdr[12] = 0; // interlace

  const stride = width * 4;
  const raw = Buffer.alloc((stride + 1) * height);
  for (let y = 0; y < height; y++) {
    const rowStart = y * (stride + 1);
    raw[rowStart] = 0; // filter none
    rgba.copy(raw, rowStart + 1, y * stride, (y + 1) * stride);
  }

  const compressed = zlib.deflateSync(raw, { level: 9 });
  return Buffer.concat([
    signature,
    makeChunk('IHDR', ihdr),
    makeChunk('IDAT', compressed),
    makeChunk('IEND', Buffer.alloc(0)),
  ]);
}

// Palette: Warm AMBER Pocket OLED
const PALETTE = {
  '.': [0x13, 0x11, 0x0e, 0xff], // chassis background
  'B': [0x1b, 0x17, 0x12, 0xff], // screen interior
  'S': [0x25, 0x20, 0x19, 0xff], // surface / bezel shadow
  'A': [0xf5, 0xb8, 0x41, 0xff], // primary amber
  'H': [0xff, 0xe5, 0xa0, 0xff], // highlight bright amber
  'M': [0x9e, 0x7b, 0x3b, 0xff], // muted amber
  'R': [0xe8, 0x6a, 0x33, 0xff], // accent orange-red LED
};

// 32x32 pixel-art cassette tape icon
const CASSETTE_32 = [
  '................................',
  '................................',
  '................................',
  '................................',
  '................................',
  '...AAAAAAAAAAAAAAAAAAAAAAAAAA...',
  '..AHHHHHHHHHHHHHHHHHHHHHHHHHHA..',
  '..AMBBBBBBBBBBBBBBBBBBBBBBBBMA..',
  '..AMBMMMMMMMMMMMMMMMMMMMMMMBMA..',
  '..AMBMAARRRRAAAAAAAAAAAAAAABMA..',
  '..AMBMAARRRRAAAAAAAAAAAAAAABMA..',
  '..AMBMHHHHHHHHHHHHHHHHHHHHHBMA..',
  '..AMBMBBBBBBBBBBBBBBBBBBBBBBMA..',
  '..AMBMBSSSSSSSSSSSSSSSSSSSSBMA..',
  '..AMBMBSSAAAAASSSSAAAAASSSSBMA..',
  '..AMBMBSSAMHMASSSSAMMHMASSSBMA..',
  '..AMBMBSSAHBHAAMMMAMHBHAASBBMA..',
  '..AMBMBSSAMHMASSSSAMMHMASSSBMA..',
  '..AMBMBSSAAAAASSSSAAAAASSSSBMA..',
  '..AMBMBSSSSSSSSSSSSSSSSSSSSBMA..',
  '..AMBMBBBBBBBBBBBBBBBBBBBBBBMA..',
  '..AMBMAAAAAAAAAAAAAAAAAAAAABMA..',
  '..AMBMASSSSBMSSSSSSBMSSSSBMBMA..',
  '..AMBMAASBSMBBBBBBBBMSBSAAABMA..',
  '..AMBMAAAAAAAAAAAAAAAAAAAAABMA..',
  '..AMBBBBBBBBBBBBBBBBBBBBBBBBMA..',
  '..AMMMMMMMMMMMMMMMMMMMMMMMMMMA..',
  '...AAAAAAAAAAAAAAAAAAAAAAAAAA...',
  '................................',
  '................................',
  '................................',
  '................................',
];

// Validate matrix rows
for (let y = 0; y < CASSETTE_32.length; y++) {
  if (CASSETTE_32[y].length !== 32) {
    throw new Error(`Row ${y} length is ${CASSETTE_32[y].length}, expected 32`);
  }
}

function renderSprite(size, sprite, paddingRatio = 0) {
  const rgba = Buffer.alloc(size * size * 4);
  const bg = PALETTE['.'];
  for (let i = 0; i < size * size; i++) {
    const o = i * 4;
    rgba[o] = bg[0];
    rgba[o + 1] = bg[1];
    rgba[o + 2] = bg[2];
    rgba[o + 3] = bg[3];
  }

  const grid = sprite.length;
  const pad = Math.round(size * paddingRatio);
  const drawable = size - pad * 2;
  const scale = drawable / grid;

  for (let sy = 0; sy < grid; sy++) {
    const row = sprite[sy];
    for (let sx = 0; sx < grid; sx++) {
      const ch = row[sx];
      const color = PALETTE[ch] || bg;
      const x0 = Math.floor(pad + sx * scale);
      const x1 = Math.floor(pad + (sx + 1) * scale);
      const y0 = Math.floor(pad + sy * scale);
      const y1 = Math.floor(pad + (sy + 1) * scale);
      for (let py = y0; py < y1 && py < size; py++) {
        for (let px = x0; px < x1 && px < size; px++) {
          const o = (py * size + px) * 4;
          rgba[o] = color[0];
          rgba[o + 1] = color[1];
          rgba[o + 2] = color[2];
          rgba[o + 3] = color[3];
        }
      }
    }
  }

  // Add subtle corner screw pixels for the non-maskable icons
  if (paddingRatio === 0) {
    const drawPx = (gx, gy, color) => {
      const x0 = Math.floor((gx * size) / 32);
      const x1 = Math.floor(((gx + 1) * size) / 32);
      const y0 = Math.floor((gy * size) / 32);
      const y1 = Math.floor(((gy + 1) * size) / 32);
      for (let py = y0; py < y1 && py < size; py++) {
        for (let px = x0; px < x1 && px < size; px++) {
          const o = (py * size + px) * 4;
          rgba[o] = color[0];
          rgba[o + 1] = color[1];
          rgba[o + 2] = color[2];
          rgba[o + 3] = color[3];
        }
      }
    };
    const border = PALETTE['M'];
    drawPx(1, 1, border);
    drawPx(2, 1, border);
    drawPx(1, 2, border);
    drawPx(30, 1, border);
    drawPx(29, 1, border);
    drawPx(30, 2, border);
    drawPx(1, 30, border);
    drawPx(2, 30, border);
    drawPx(1, 29, border);
    drawPx(30, 30, border);
    drawPx(29, 30, border);
    drawPx(30, 29, border);
  }

  return encodePng(size, size, rgba);
}

fs.writeFileSync(path.join(OUT_DIR, 'icon-192.png'), renderSprite(192, CASSETTE_32, 0));
fs.writeFileSync(path.join(OUT_DIR, 'icon-512.png'), renderSprite(512, CASSETTE_32, 0));
// Maskable icon with 18% safe padding around cassette so adaptive circle/squircle masks never clip
fs.writeFileSync(path.join(OUT_DIR, 'icon-maskable-512.png'), renderSprite(512, CASSETTE_32, 0.16));

console.log('Generated icons in', OUT_DIR);
