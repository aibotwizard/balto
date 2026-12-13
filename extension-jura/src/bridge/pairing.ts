// The connection code's secret (JA-02.2). The bridge keeps only its SHA-256 hash, in memory: a
// restarted bridge prints a new code, and the old one is good no more. A random secret of 256 bits
// needs no key to be hashed safely.
import { createHash, timingSafeEqual } from 'node:crypto';

const digest = (secret: string): Buffer => createHash('sha256').update(secret, 'utf8').digest();

export function createPairing(random: () => string) {
  let hash: Buffer | null = null;
  return {
    /** A new secret. The one before it is good no more. */
    mint(): string {
      const secret = random();
      hash = digest(secret);
      return secret;
    },
    allowed(secret: string): boolean {
      return hash !== null && timingSafeEqual(digest(secret), hash);
    },
  };
}

export type Pairing = ReturnType<typeof createPairing>;
