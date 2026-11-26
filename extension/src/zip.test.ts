import { inflateRawSync } from 'node:zlib';
import { describe, expect, it } from 'vitest';
// @ts-expect-error a build script in plain JavaScript, with no types of its own
import { zipOf } from '../zip.mjs';

type Entry = { name: string; data: Buffer };

/** Reads an archive back the way an unzip program does: from the directory at its end. */
function unzip(archive: Buffer): Entry[] {
  const end = archive.lastIndexOf(Buffer.from([0x50, 0x4b, 0x05, 0x06]));
  expect(end).toBeGreaterThanOrEqual(0);
  const count = archive.readUInt16LE(end + 10);
  let at = archive.readUInt32LE(end + 16);
  const entries: Entry[] = [];
  for (let i = 0; i < count; i += 1) {
    expect(archive.readUInt32LE(at)).toBe(0x02014b50);
    const method = archive.readUInt16LE(at + 10);
    const packed = archive.readUInt32LE(at + 20);
    const size = archive.readUInt32LE(at + 24);
    const nameLength = archive.readUInt16LE(at + 28);
    const local = archive.readUInt32LE(at + 42);
    const name = archive.subarray(at + 46, at + 46 + nameLength).toString('utf8');
    expect(archive.readUInt32LE(local)).toBe(0x04034b50);
    const start = local + 30 + archive.readUInt16LE(local + 26) + archive.readUInt16LE(local + 28);
    const raw = archive.subarray(start, start + packed);
    const data = method === 8 ? inflateRawSync(raw) : Buffer.from(raw);
    expect(data.length).toBe(size);
    entries.push({ name, data });
    at += 46 + nameLength + archive.readUInt16LE(at + 30) + archive.readUInt16LE(at + 32);
  }
  return entries;
}

describe('UC-23 A6: the archive of the extension that Balto\'s page serves', () => {
  const files = [
    { name: 'manifest.json', data: Buffer.from('{"manifest_version":3}') },
    { name: 'background/index.js', data: Buffer.from('export const a = 1;\n'.repeat(200)) },
    { name: 'popup/empty.css', data: Buffer.alloc(0) },
  ];

  it('holds every file under its path, with its content unchanged', () => {
    const read = unzip(zipOf(files) as Buffer);
    expect(read.map((e) => e.name)).toEqual(['manifest.json', 'background/index.js', 'popup/empty.css']);
    for (const [i, entry] of read.entries()) expect(entry.data.equals(files[i]!.data)).toBe(true);
  });

  it('is the same archive for the same files, so a build without changes changes nothing', () => {
    expect((zipOf(files) as Buffer).equals(zipOf(files) as Buffer)).toBe(true);
  });

  it('is smaller than what it holds when the content repeats', () => {
    expect((zipOf(files) as Buffer).length).toBeLessThan(files[1]!.data.length);
  });
});
