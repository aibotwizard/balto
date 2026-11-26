// A member's picture, made small in the browser before it is sent: 128 by 128, cropped to
// fill the square, WebP (PNG where the browser cannot write WebP, JPEG as the last resort),
// at most 64 KB once decoded (AvatarInput in api/openapi.yaml). Nothing is loaded through a
// URL, so the page's Content-Security-Policy needs no exception for blob: or data:.

export const AVATAR_SIZE = 128;
export const AVATAR_MAX_BYTES = 64 * 1024;
export const AVATAR_ACCEPT = 'image/png,image/jpeg,image/webp';

export type AvatarMime = 'image/png' | 'image/jpeg' | 'image/webp';
export type AvatarUpload = { mime: AvatarMime; data: string };

const ACCEPTED: readonly string[] = ['image/png', 'image/jpeg', 'image/webp'];

export class AvatarError extends Error {}

/** Whether the chosen file is a type Balto takes. */
export function isAcceptedType(type: string): boolean {
  return ACCEPTED.includes(type);
}

/** The part of the source that fills a square: the middle of the longer side. */
export function coverCrop(width: number, height: number): { sx: number; sy: number; side: number } {
  const side = Math.min(width, height);
  return { sx: Math.floor((width - side) / 2), sy: Math.floor((height - side) / 2), side };
}

/** Base64 of the bytes, in pieces so a large array does not overflow the call stack. */
export function bytesToBase64(bytes: Uint8Array): string {
  let binary = '';
  const piece = 0x8000;
  for (let i = 0; i < bytes.length; i += piece) binary += String.fromCharCode(...bytes.subarray(i, i + piece));
  return btoa(binary);
}

type Encoded = { mime: string; bytes: Uint8Array };
/** Encodes the square in a type at a quality; null when the browser cannot. The browser may answer with another type. */
export type Encoder = (mime: AvatarMime, quality: number) => Promise<Encoded | null>;

const QUALITIES = [0.92, 0.85, 0.75, 0.65, 0.55, 0.45, 0.35, 0.25];

/**
 * Tries WebP from high quality down, then PNG, then JPEG from high quality down, and keeps the
 * first that fits in 64 KB and is really of the type asked for.
 */
export async function encodeUnderLimit(encode: Encoder, maxBytes = AVATAR_MAX_BYTES): Promise<AvatarUpload> {
  const attempts: [AvatarMime, number][] = [
    ...QUALITIES.map((q): [AvatarMime, number] => ['image/webp', q]),
    ['image/png', 1],
    ...QUALITIES.map((q): [AvatarMime, number] => ['image/jpeg', q]),
  ];
  for (const [mime, quality] of attempts) {
    const encoded = await encode(mime, quality);
    if (!encoded || encoded.mime !== mime) continue; // a browser that cannot write WebP answers with PNG
    if (encoded.bytes.length <= maxBytes) return { mime, data: bytesToBase64(encoded.bytes) };
  }
  throw new AvatarError('This picture cannot be made small enough. Choose another one.');
}

/** Reads the file, crops and resizes it onto a 128 by 128 canvas, and encodes it to fit. */
export async function prepareAvatar(file: File): Promise<{ upload: AvatarUpload; canvas: HTMLCanvasElement }> {
  if (!isAcceptedType(file.type)) throw new AvatarError('Choose a PNG, JPEG or WebP picture.');
  let bitmap: ImageBitmap;
  try {
    bitmap = await createImageBitmap(file);
  } catch {
    throw new AvatarError('This file cannot be read as a picture. Choose another one.');
  }
  const canvas = document.createElement('canvas');
  canvas.width = AVATAR_SIZE;
  canvas.height = AVATAR_SIZE;
  const context = canvas.getContext('2d');
  if (!context) throw new AvatarError('This browser cannot resize pictures.');
  const { sx, sy, side } = coverCrop(bitmap.width, bitmap.height);
  context.imageSmoothingQuality = 'high';
  context.drawImage(bitmap, sx, sy, side, side, 0, 0, AVATAR_SIZE, AVATAR_SIZE);
  bitmap.close();
  const upload = await encodeUnderLimit(
    (mime, quality) =>
      new Promise((resolve) => {
        canvas.toBlob(
          (blob) => {
            if (!blob) resolve(null);
            else void blob.arrayBuffer().then((buffer) => resolve({ mime: blob.type, bytes: new Uint8Array(buffer) }), () => resolve(null));
          },
          mime,
          quality,
        );
      }),
  );
  return { upload, canvas };
}
