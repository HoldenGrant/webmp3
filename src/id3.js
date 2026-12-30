/**
 * Pure-JS ID3v2.2 / v2.3 / v2.4 & ID3v1 binary metadata parser.
 * Zero DOM dependencies so it runs identically in browsers and Node.js tests.
 */

const latin1Decoder = new TextDecoder('iso-8859-1');
const utf8Decoder = new TextDecoder('utf-8');
const utf16leDecoder = new TextDecoder('utf-16le');
const utf16beDecoder = new TextDecoder('utf-16be');

export function decodeSynchsafe(bytes, offset) {
  return (
    ((bytes[offset] & 0x7f) << 21) |
    ((bytes[offset + 1] & 0x7f) << 14) |
    ((bytes[offset + 2] & 0x7f) << 7) |
    (bytes[offset + 3] & 0x7f)
  );
}

function readUInt32BE(bytes, offset) {
  return (
    ((bytes[offset] << 24) >>> 0) +
    ((bytes[offset + 1] << 16) >>> 0) +
    ((bytes[offset + 2] << 8) >>> 0) +
    (bytes[offset + 3] >>> 0)
  );
}

function readUInt24BE(bytes, offset) {
  return (bytes[offset] << 16) | (bytes[offset + 1] << 8) | bytes[offset + 2];
}

function stripNulls(str) {
  return str.replace(/\0+/g, '').trim();
}

function decodeEncodedText(bytes, encoding) {
  if (!bytes || bytes.length === 0) return '';
  if (encoding === 0) {
    return stripNulls(latin1Decoder.decode(bytes));
  }
  if (encoding === 1 || encoding === 2) {
    // UTF-16 with optional BOM (encoding 1) or UTF-16BE without BOM (encoding 2)
    if (bytes.length >= 2 && bytes[0] === 0xff && bytes[1] === 0xfe) {
      return stripNulls(utf16leDecoder.decode(bytes.subarray(2)));
    }
    if (bytes.length >= 2 && bytes[0] === 0xfe && bytes[1] === 0xff) {
      return stripNulls(utf16beDecoder.decode(bytes.subarray(2)));
    }
    if (encoding === 2) {
      return stripNulls(utf16beDecoder.decode(bytes));
    }
    return stripNulls(utf16leDecoder.decode(bytes));
  }
  if (encoding === 3) {
    return stripNulls(utf8Decoder.decode(bytes));
  }
  return stripNulls(latin1Decoder.decode(bytes));
}

function findTerminator(bytes, start, doubleByte) {
  if (doubleByte) {
    for (let i = start; i + 1 < bytes.length; i += 2) {
      if (bytes[i] === 0 && bytes[i + 1] === 0) return i;
    }
    return bytes.length;
  }
  for (let i = start; i < bytes.length; i++) {
    if (bytes[i] === 0) return i;
  }
  return bytes.length;
}

function unsynchronize(bytes) {
  const out = [];
  for (let i = 0; i < bytes.length; i++) {
    out.push(bytes[i]);
    if (bytes[i] === 0xff && i + 1 < bytes.length && bytes[i + 1] === 0x00) {
      i++; // skip inserted 0x00
    }
  }
  return new Uint8Array(out);
}

function parseTrackNumber(raw) {
  if (!raw) return null;
  const match = String(raw).trim().match(/^(\d+)/);
  if (!match) return null;
  const n = Number.parseInt(match[1], 10);
  return Number.isFinite(n) && n > 0 ? n : null;
}

function normalizeImageMime(rawMime, imgBytes) {
  const clean = (rawMime || '').trim().toLowerCase();
  if (clean === 'jpg' || clean === 'image/jpg') return 'image/jpeg';
  if (clean === 'png') return 'image/png';
  if (clean === 'webp') return 'image/webp';
  if (clean === 'gif') return 'image/gif';
  if (clean.startsWith('image/')) return clean;

  // Sniff magic bytes
  if (imgBytes && imgBytes.length >= 4) {
    if (imgBytes[0] === 0xff && imgBytes[1] === 0xd8) return 'image/jpeg';
    if (
      imgBytes[0] === 0x89 &&
      imgBytes[1] === 0x50 &&
      imgBytes[2] === 0x4e &&
      imgBytes[3] === 0x47
    ) {
      return 'image/png';
    }
    if (
      imgBytes[0] === 0x47 &&
      imgBytes[1] === 0x49 &&
      imgBytes[2] === 0x46
    ) {
      return 'image/gif';
    }
    if (
      imgBytes.length >= 12 &&
      imgBytes[0] === 0x52 &&
      imgBytes[1] === 0x49 &&
      imgBytes[2] === 0x46 &&
      imgBytes[3] === 0x46 &&
      imgBytes[8] === 0x57 &&
      imgBytes[9] === 0x45 &&
      imgBytes[10] === 0x42 &&
      imgBytes[11] === 0x50
    ) {
      return 'image/webp';
    }
  }
  return 'image/jpeg';
}

function parseApic(payload, isV22) {
  if (payload.length < 4) return null;
  const encoding = payload[0];
  let cursor = 1;
  let mime = '';

  if (isV22) {
    if (cursor + 3 > payload.length) return null;
    mime = latin1Decoder.decode(payload.subarray(cursor, cursor + 3));
    cursor += 3;
  } else {
    const mimeEnd = findTerminator(payload, cursor, false);
    mime = latin1Decoder.decode(payload.subarray(cursor, mimeEnd));
    cursor = mimeEnd + 1;
  }

  if (cursor >= payload.length) return null;
  // skip picture type byte
  cursor += 1;

  // skip description string (terminated per text encoding)
  const doubleByte = encoding === 1 || encoding === 2;
  const descEnd = findTerminator(payload, cursor, doubleByte);
  cursor = descEnd + (doubleByte ? 2 : 1);

  if (cursor >= payload.length) return null;
  const imageBytes = payload.slice(cursor);
  if (imageBytes.length < 16) return null;

  return {
    mime: normalizeImageMime(mime, imageBytes),
    bytes: imageBytes,
  };
}

function parseId3v2(bytes) {
  if (bytes.length < 10) return null;
  if (bytes[0] !== 0x49 || bytes[1] !== 0x44 || bytes[2] !== 0x33) return null; // 'ID3'

  const majorVersion = bytes[3];
  if (majorVersion < 2 || majorVersion > 4) return null;
  const flags = bytes[5];
  const unsyncAll = (flags & 0x80) !== 0;
  const hasExtendedHeader = (flags & 0x40) !== 0;
  const tagSize = decodeSynchsafe(bytes, 6);
  const tagEnd = Math.min(bytes.length, 10 + tagSize);

  let body = bytes.subarray(10, tagEnd);
  // For ID3v2.2 and v2.3, unsynchronization flag applies to the whole tag body
  if (unsyncAll && majorVersion <= 3) {
    body = unsynchronize(body);
  }

  let offset = 0;
  if (hasExtendedHeader && majorVersion >= 3 && body.length >= 4) {
    if (majorVersion === 4) {
      const extSize = decodeSynchsafe(body, 0);
      offset += Math.max(4, extSize);
    } else {
      const extSize = readUInt32BE(body, 0);
      offset += 4 + extSize;
    }
  }

  const result = {
    title: '',
    artist: '',
    album: '',
    trackNumber: null,
    cover: null,
    tagSize: 10 + tagSize,
    version: `2.${majorVersion}`,
  };

  const isV22 = majorVersion === 2;
  const headerSize = isV22 ? 6 : 10;

  while (offset + headerSize <= body.length) {
    if (body[offset] === 0) break; // padding

    let frameId;
    let frameSize;
    let frameFlags2 = 0;

    if (isV22) {
      frameId = latin1Decoder.decode(body.subarray(offset, offset + 3));
      frameSize = readUInt24BE(body, offset + 3);
    } else {
      frameId = latin1Decoder.decode(body.subarray(offset, offset + 4));
      frameSize =
        majorVersion === 4
          ? decodeSynchsafe(body, offset + 4)
          : readUInt32BE(body, offset + 4);
      frameFlags2 = body[offset + 9];
    }

    if (!/^[A-Z0-9]{3,4}$/.test(frameId) || frameSize <= 0) break;
    const frameStart = offset + headerSize;
    const frameEnd = frameStart + frameSize;
    if (frameEnd > body.length) break;

    let payload = body.subarray(frameStart, frameEnd);

    // Handle ID3v2.4 per-frame flags (unsync / data length indicator)
    if (majorVersion === 4 && frameFlags2 !== 0) {
      if ((frameFlags2 & 0x01) !== 0 && payload.length >= 4) {
        payload = payload.subarray(4);
      }
      if ((frameFlags2 & 0x02) !== 0) {
        payload = unsynchronize(payload);
      }
    }

    if (frameId === 'TIT2' || frameId === 'TT2') {
      if (!result.title && payload.length >= 1) {
        result.title = decodeEncodedText(payload.subarray(1), payload[0]);
      }
    } else if (frameId === 'TPE1' || frameId === 'TP1') {
      if (!result.artist && payload.length >= 1) {
        result.artist = decodeEncodedText(payload.subarray(1), payload[0]);
      }
    } else if (frameId === 'TALB' || frameId === 'TAL') {
      if (!result.album && payload.length >= 1) {
        result.album = decodeEncodedText(payload.subarray(1), payload[0]);
      }
    } else if (frameId === 'TRCK' || frameId === 'TRK') {
      if (result.trackNumber === null && payload.length >= 1) {
        result.trackNumber = parseTrackNumber(
          decodeEncodedText(payload.subarray(1), payload[0])
        );
      }
    } else if (frameId === 'APIC' || frameId === 'PIC') {
      if (!result.cover) {
        const parsedCover = parseApic(payload, isV22);
        if (parsedCover) result.cover = parsedCover;
      }
    }

    offset = frameEnd;
  }

  return result;
}

function parseId3v1(bytes) {
  if (bytes.length < 128) return null;
  const start = bytes.length - 128;
  if (
    bytes[start] !== 0x54 ||
    bytes[start + 1] !== 0x41 ||
    bytes[start + 2] !== 0x47
  ) {
    return null; // 'TAG'
  }

  const title = stripNulls(latin1Decoder.decode(bytes.subarray(start + 3, start + 33)));
  const artist = stripNulls(latin1Decoder.decode(bytes.subarray(start + 33, start + 63)));
  const album = stripNulls(latin1Decoder.decode(bytes.subarray(start + 63, start + 93)));

  // ID3v1.1 track number lives at byte 126 when byte 125 is 0
  let trackNumber = null;
  if (bytes[start + 125] === 0 && bytes[start + 126] > 0) {
    trackNumber = bytes[start + 126];
  }

  return { title, artist, album, trackNumber };
}

export function getId3v2TotalSize(arrayBuffer) {
  const bytes = new Uint8Array(arrayBuffer);
  if (bytes.length < 10) return 0;
  if (bytes[0] !== 0x49 || bytes[1] !== 0x44 || bytes[2] !== 0x33) return 0;
  const majorVersion = bytes[3];
  if (majorVersion < 2 || majorVersion > 4) return 0;
  return 10 + decodeSynchsafe(bytes, 6);
}

export function parseFileNameMetadata(fileName) {
  const safeName = String(fileName || 'Untitled Track');
  const withoutExt = safeName.replace(/\.[^.]+$/, '').replace(/_/g, ' ').trim();

  // Pattern: "01 - Artist - Title" or "01. Artist - Title"
  let match = withoutExt.match(/^(\d{1,3})\s*[-._]\s*(.+?)\s*-\s*(.+)$/);
  if (match) {
    return {
      trackNumber: Number.parseInt(match[1], 10),
      artist: match[2].trim(),
      title: match[3].trim(),
    };
  }

  // Pattern: "Artist - Title"
  match = withoutExt.match(/^(.+?)\s+-\s+(.+)$/);
  if (match) {
    return {
      trackNumber: null,
      artist: match[1].trim(),
      title: match[2].trim(),
    };
  }

  // Pattern: "01 Title"
  match = withoutExt.match(/^(\d{1,3})\s*[-.]\s*(.+)$/);
  if (match) {
    return {
      trackNumber: Number.parseInt(match[1], 10),
      artist: 'Unknown Artist',
      title: match[2].trim(),
    };
  }

  return {
    trackNumber: null,
    artist: 'Unknown Artist',
    title: withoutExt || 'Untitled Track',
  };
}

/**
 * Parse ID3 metadata from a head ArrayBuffer (and optional trailing 128B buffer for ID3v1).
 */
export function parseId3(headBuffer, fileName = '', tailBuffer = null) {
  const headBytes = headBuffer instanceof Uint8Array ? headBuffer : new Uint8Array(headBuffer || 0);
  const v2 = parseId3v2(headBytes);
  const tailBytes = tailBuffer
    ? tailBuffer instanceof Uint8Array
      ? tailBuffer
      : new Uint8Array(tailBuffer)
    : headBytes;
  const v1 = parseId3v1(tailBytes);
  const fallback = parseFileNameMetadata(fileName);

  return {
    title: (v2 && v2.title) || (v1 && v1.title) || fallback.title || 'Untitled Track',
    artist: (v2 && v2.artist) || (v1 && v1.artist) || fallback.artist || 'Unknown Artist',
    album: (v2 && v2.album) || (v1 && v1.album) || 'Local Library',
    trackNumber:
      (v2 && v2.trackNumber !== null ? v2.trackNumber : null) ??
      (v1 && v1.trackNumber !== null ? v1.trackNumber : null) ??
      fallback.trackNumber,
    cover: (v2 && v2.cover) || null,
  };
}
