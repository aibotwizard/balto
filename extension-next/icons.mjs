// Balto's mark as PNG files, drawn here so the build needs no image tool: a rounded square in the
// primary colour with the brand dot (UX foundations). Node's zlib writes the PNG.
import { deflateSync } from 'node:zlib';

const crcTable = Array.from({ length: 256 }, (_, n) => {
  let c = n;
  for (let k = 0; k < 8; k += 1) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});
const crc = (buf) => {
  let c = 0xffffffff;
  for (const b of buf) c = crcTable[(c ^ b) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
};
const chunk = (type, data) => {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length);
  const body = Buffer.concat([Buffer.from(type), data]);
  const sum = Buffer.alloc(4);
  sum.writeUInt32BE(crc(body));
  return Buffer.concat([len, body, sum]);
};

function png(size, rows) {
  const header = Buffer.alloc(13);
  header.writeUInt32BE(size, 0);
  header.writeUInt32BE(size, 4);
  header[8] = 8;
  header[9] = 6;
  return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk('IHDR', header), chunk('IDAT', deflateSync(Buffer.concat(rows))), chunk('IEND', Buffer.alloc(0))]);
}

/** The pulse of the alert icon: how bright each frame glows. */
export const ALERT_FRAMES = [0.35, 0.65, 1, 0.65];

/**
 * The alert icon: the mark in red with a red glow around it, for a watched MR that is due soon or
 * late. `frame` picks the brightness, so the service worker can pulse it.
 */
export function alertPng(size, frame) {
  const t = ALERT_FRAMES[frame % ALERT_FRAMES.length];
  const glow = Math.max(2, size * 0.16);
  const inner = size - 2 * glow * 0.75;
  const offset = (size - inner) / 2;
  const radius = inner * 0.3;
  const dark = [0xb4, 0x23, 0x18];
  const bright = [0xf0, 0x44, 0x38];
  const body = dark.map((c, i) => Math.round(c + (bright[i] - c) * t));
  const rows = [];
  for (let y = 0; y < size; y += 1) {
    const row = [0];
    for (let x = 0; x < size; x += 1) {
      const px = x + 0.5 - offset;
      const py = y + 0.5 - offset;
      const dx = Math.max(radius - px, 0, px - (inner - radius));
      const dy = Math.max(radius - py, 0, py - (inner - radius));
      const distance = Math.hypot(dx, dy) - radius;
      const inDot = Math.hypot(x + 0.5 - size / 2, y + 0.5 - size / 2) <= inner * 0.2;
      if (distance <= 0) {
        const [r, g, b] = inDot ? [255, 255, 255] : body;
        row.push(r, g, b, 255);
      } else {
        const alpha = Math.round(255 * t * Math.max(0, 1 - distance / glow) ** 2);
        row.push(bright[0], bright[1], bright[2], alpha);
      }
    }
    rows.push(Buffer.from(row));
  }
  return png(size, rows);
}

export function markPng(size) {
  const primary = [0x4f, 0x46, 0xe5];
  const brand = [0xf2, 0xa5, 0x3a];
  const radius = size * 0.28;
  const dot = size * 0.22;
  const rows = [];
  for (let y = 0; y < size; y += 1) {
    const row = [0];
    for (let x = 0; x < size; x += 1) {
      const px = x + 0.5;
      const py = y + 0.5;
      const dx = Math.max(radius - px, 0, px - (size - radius));
      const dy = Math.max(radius - py, 0, py - (size - radius));
      const inside = Math.hypot(dx, dy) <= radius;
      const inDot = Math.hypot(px - size / 2, py - size / 2) <= dot;
      const [r, g, b] = inDot ? brand : primary;
      row.push(r, g, b, inside ? 255 : 0);
    }
    rows.push(Buffer.from(row));
  }
  return png(size, rows);
}
