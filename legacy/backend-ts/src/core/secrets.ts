// Secrets are stored as hashes only (constitution article 15).
import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto';

/** HMAC-SHA-256 with the installation's pepper. The inputs are random, so no slow hash is needed. */
export function hashSecret(pepper: string, kind: string, value: string): string {
  return createHmac('sha256', pepper).update(`${kind}:${value}`).digest('hex');
}

export function sameHash(a: string, b: string): boolean {
  const x = Buffer.from(a);
  const y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
}

export function randomToken(bytes = 32): string {
  return randomBytes(bytes).toString('base64url');
}

export function randomId(): string {
  return randomBytes(12).toString('hex');
}

export const API_TOKEN_PREFIX = 'balto_';
