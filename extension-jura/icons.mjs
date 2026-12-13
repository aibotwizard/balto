// Jura's mark as PNG files, drawn here so the build needs no image tool: a rounded square in
// deep blue with two white peaks. Node's zlib writes the PNG.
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

/** Height of the ridge at x (0..1), or null where there is no mountain. */
function ridge(x) {
  // A peak: its top at `apex`, its foot at the base line 0.74 at `left` and `right`.
  const peak = (apex, top, left, right) => (x < left || x > right ? null : top + (0.74 - top) * (x <= apex ? (apex - x) / (apex - left) : (x - apex) / (right - apex)));
  const a = peak(0.38, 0.28, 0.12, 0.64);
  const b = peak(0.66, 0.42, 0.42, 0.9);
  if (a === null && b === null) return null;
  return Math.min(a ?? 1, b ?? 1);
}

export function markPng(size) {
  const body = [0x2a, 0x44, 0xd8];
  const radius = size * 0.24;
  const rows = [];
  for (let y = 0; y < size; y += 1) {
    const row = [0];
    for (let x = 0; x < size; x += 1) {
      const px = x + 0.5;
      const py = y + 0.5;
      const dx = Math.max(radius - px, 0, px - (size - radius));
      const dy = Math.max(radius - py, 0, py - (size - radius));
      const inside = Math.hypot(dx, dy) <= radius;
      const top = ridge(px / size);
      const mountain = top !== null && py / size >= top && py / size <= 0.74;
      const [r, g, b] = mountain ? [255, 255, 255] : body;
      row.push(r, g, b, inside ? 255 : 0);
    }
    rows.push(Buffer.from(row));
  }
  return png(size, rows);
}
