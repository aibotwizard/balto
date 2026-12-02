// The connection code's secret (claude-tab.md, section 5). Balto in VS Code keeps its hash and the
// port, never the secret itself (rule 15): the member sees a code once, when it is copied, and a
// new code replaces the old one. A random secret of 256 bits needs no key to be hashed safely.
import { createHash, timingSafeEqual } from 'node:crypto';
import type { FileStore } from '../file_store';

type Kept = { hash: string; port: number };

const digest = (secret: string): Buffer => createHash('sha256').update(secret, 'utf8').digest();

export function createPairing(o: { store: Pick<FileStore, 'get' | 'set'>; random(): string }) {
  const read = async (): Promise<Kept | null> => {
    const kept = (await o.store.get('bridge')).bridge as Partial<Kept> | null | undefined;
    return kept && typeof kept.hash === 'string' && /^[0-9a-f]{64}$/.test(kept.hash) && typeof kept.port === 'number' ? { hash: kept.hash, port: kept.port } : null;
  };
  return {
    /** A new secret for the bridge on this port. The one before it is good no more. */
    async mint(port: number): Promise<string> {
      const secret = o.random();
      await o.store.set({ bridge: { hash: digest(secret).toString('hex'), port } satisfies Kept });
      return secret;
    },
    async allowed(secret: string): Promise<boolean> {
      const kept = await read();
      return kept !== null && timingSafeEqual(digest(secret), Buffer.from(kept.hash, 'hex'));
    },
    /** Whether Claude Code is shared with Chrome, and on which port it was. */
    async kept(): Promise<{ port: number } | null> {
      const kept = await read();
      return kept ? { port: kept.port } : null;
    },
    async forget(): Promise<void> {
      await o.store.set({ bridge: null });
    },
  };
}

export type Pairing = ReturnType<typeof createPairing>;
