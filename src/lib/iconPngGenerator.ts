import zlib from 'node:zlib';
import { crc32 } from './zipBuilder';

function makeChunk(type: string, data: Buffer): Buffer {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length, 0);
  const typeBuf = Buffer.from(type, 'ascii');
  const crcBuf = Buffer.alloc(4);
  crcBuf.writeUInt32BE(crc32(Buffer.concat([typeBuf, data])), 0);
  return Buffer.concat([len, typeBuf, data, crcBuf]);
}

export function renderExtensionIconPng(size: number): Buffer {
  const raw = Buffer.alloc(size * (1 + size * 4));
  const radius = size * 0.22;
  const pad = size * 0.06;

  const insideRoundedRect = (x: number, y: number): boolean => {
    const left = pad;
    const right = size - pad;
    const top = pad;
    const bottom = size - pad;
    if (x < left || x > right || y < top || y > bottom) return false;
    const cx = Math.min(Math.max(x, left + radius), right - radius);
    const cy = Math.min(Math.max(y, top + radius), bottom - radius);
    const dx = x - cx;
    const dy = y - cy;
    return dx * dx + dy * dy <= radius * radius;
  };

  const distToSegment = (
    px: number,
    py: number,
    x1: number,
    y1: number,
    x2: number,
    y2: number
  ): number => {
    const vx = x2 - x1;
    const vy = y2 - y1;
    const wx = px - x1;
    const wy = py - y1;
    const c1 = vx * wx + vy * wy;
    if (c1 <= 0) return Math.hypot(px - x1, py - y1);
    const c2 = vx * vx + vy * vy;
    if (c2 <= c1) return Math.hypot(px - x2, py - y2);
    const b = c1 / c2;
    return Math.hypot(px - (x1 + b * vx), py - (y1 + b * vy));
  };

  // Crisp translation emblem: dual overlapping glyph strokes ("文" & "A")
  const stroke = Math.max(1.15, size * 0.068);

  const isGlyphPixel = (u: number, v: number): boolean => {
    const s = size;
    // Top-left "文" style motif
    const strokes: Array<[number, number, number, number]> = [
      [0.33 * s, 0.23 * s, 0.35 * s, 0.29 * s],
      [0.20 * s, 0.33 * s, 0.48 * s, 0.33 * s],
      [0.42 * s, 0.33 * s, 0.23 * s, 0.56 * s],
      [0.27 * s, 0.37 * s, 0.46 * s, 0.54 * s],
      // Bottom-right "A" motif
      [0.68 * s, 0.43 * s, 0.55 * s, 0.77 * s],
      [0.68 * s, 0.43 * s, 0.81 * s, 0.77 * s],
      [0.60 * s, 0.65 * s, 0.76 * s, 0.65 * s],
    ];
    for (const [x1, y1, x2, y2] of strokes) {
      if (distToSegment(u, v, x1, y1, x2, y2) <= stroke * 0.55) {
        return true;
      }
    }
    return false;
  };

  for (let y = 0; y < size; y++) {
    const rowStart = y * (1 + size * 4);
    raw[rowStart] = 0; // filter type None
    for (let x = 0; x < size; x++) {
      const px = rowStart + 1 + x * 4;
      // 2x2 supersampling for crisp anti-aliased edges
      let bgHits = 0;
      let fgHits = 0;
      for (const ox of [0.25, 0.75]) {
        for (const oy of [0.25, 0.75]) {
          const sx = x + ox;
          const sy = y + oy;
          if (insideRoundedRect(sx, sy)) {
            bgHits++;
            if (isGlyphPixel(sx, sy)) {
              fgHits++;
            }
          }
        }
      }
      if (bgHits === 0) {
        raw[px] = 0;
        raw[px + 1] = 0;
        raw[px + 2] = 0;
        raw[px + 3] = 0;
      } else {
        const t = (x + y) / (2 * size);
        // Browser Cobalt (#1D4ED8 -> #2563EB)
        const bgR = Math.round(29 + t * 14);
        const bgG = Math.round(78 + t * 28);
        const bgB = Math.round(216 + t * 24);
        const fgMix = fgHits / 4;
        raw[px] = Math.round(bgR * (1 - fgMix) + 255 * fgMix);
        raw[px + 1] = Math.round(bgG * (1 - fgMix) + 255 * fgMix);
        raw[px + 2] = Math.round(bgB * (1 - fgMix) + 255 * fgMix);
        raw[px + 3] = Math.round((bgHits / 4) * 255);
      }
    }
  }

  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0);
  ihdr.writeUInt32BE(size, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // RGBA
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;

  const idat = zlib.deflateSync(raw);
  const sig = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);

  return Buffer.concat([
    sig,
    makeChunk('IHDR', ihdr),
    makeChunk('IDAT', idat),
    makeChunk('IEND', Buffer.alloc(0)),
  ]);
}
