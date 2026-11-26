import { describe, expect, it } from 'vitest';
import { AVATAR_MAX_BYTES, bytesToBase64, coverCrop, encodeUnderLimit, isAcceptedType, type Encoder } from './avatar_image';

describe('the picture, made small in the browser', () => {
  it('takes PNG, JPEG and WebP only', () => {
    expect(['image/png', 'image/jpeg', 'image/webp'].every(isAcceptedType)).toBe(true);
    expect(isAcceptedType('image/gif')).toBe(false);
    expect(isAcceptedType('image/svg+xml')).toBe(false);
  });

  it('crops the middle of the longer side to a square', () => {
    expect(coverCrop(400, 200)).toEqual({ sx: 100, sy: 0, side: 200 });
    expect(coverCrop(300, 500)).toEqual({ sx: 0, sy: 100, side: 300 });
    expect(coverCrop(128, 128)).toEqual({ sx: 0, sy: 0, side: 128 });
  });

  it('writes base64, also for more bytes than one call can take', () => {
    expect(bytesToBase64(new Uint8Array([0x89, 0x50, 0x4e, 0x47]))).toBe('iVBORw==');
    const many = new Uint8Array(100_000).fill(65);
    expect(atob(bytesToBase64(many))).toHaveLength(100_000);
  });

  it('lowers the WebP quality until the picture fits in 64 KB', async () => {
    const asked: string[] = [];
    const encode: Encoder = async (mime, quality) => {
      asked.push(`${mime} ${quality}`);
      return { mime, bytes: new Uint8Array(quality > 0.7 ? AVATAR_MAX_BYTES + 1 : 1000) };
    };
    const upload = await encodeUnderLimit(encode);
    expect(upload.mime).toBe('image/webp');
    expect(atob(upload.data)).toHaveLength(1000);
    expect(asked).toEqual(['image/webp 0.92', 'image/webp 0.85', 'image/webp 0.75', 'image/webp 0.65']);
  });

  it('falls back to PNG where the browser cannot write WebP', async () => {
    const encode: Encoder = async (mime) => ({ mime: mime === 'image/webp' ? 'image/png' : mime, bytes: new Uint8Array(5000) });
    expect((await encodeUnderLimit(encode)).mime).toBe('image/png');
  });

  it('falls back to JPEG when neither WebP nor PNG fits, and gives up in words', async () => {
    const jpeg: Encoder = async (mime) => ({ mime: mime === 'image/webp' ? 'image/png' : mime, bytes: new Uint8Array(mime === 'image/jpeg' ? 2000 : AVATAR_MAX_BYTES * 2) });
    expect((await encodeUnderLimit(jpeg)).mime).toBe('image/jpeg');
    const never: Encoder = async (mime) => ({ mime, bytes: new Uint8Array(AVATAR_MAX_BYTES + 1) });
    await expect(encodeUnderLimit(never)).rejects.toThrow('This picture cannot be made small enough. Choose another one.');
  });
});
