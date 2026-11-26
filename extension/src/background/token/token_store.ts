// The token store (C3, AGENTS.md rule 20). Only background/ imports it. The token lives in the
// extension's local storage, closed to content scripts, and never leaves this module except in
// the Authorization header built by the API client.
//
// Balto is self-hosted (ROADMAP R13): each token belongs to one Balto server, so tokens are kept
// by server address, next to the address this browser currently talks to. Without an address
// there are no credentials, and the background calls nothing.
import type { StorageArea } from '../../chrome.js';

const SERVER = 'balto.server';
const TOKENS = 'balto.tokens';
const TOKEN_SHAPE = /^balto_[A-Za-z0-9_-]{16,200}$/;

/** What every call to Balto's API needs: where Balto is, and the member's token there. */
export type Credentials = { server: string; token: string };

export interface TokenStore {
  /** Closes the storage to content scripts. Called before anything is stored. */
  lockDown(): Promise<void>;
  /** The current server and its token, or null while either is missing. */
  get(): Promise<Credentials | null>;
  /** The current server's address, with or without a token. */
  server(): Promise<string | null>;
  /** Makes `server` the current server and keeps `token` for it. */
  set(server: string, token: string): Promise<void>;
  /** Forgets the current server's token. The address stays, so the popup can offer it again. */
  clear(): Promise<void>;
}

/** Whether a pasted text looks like a Balto token: it starts with `balto_` (UC-23 rules). */
export function looksLikeToken(text: string): boolean {
  return TOKEN_SHAPE.test(text.trim());
}

export function createTokenStore(area: StorageArea): TokenStore {
  let locked = false;
  const lockDown = async () => {
    if (locked) return;
    await area.setAccessLevel({ accessLevel: 'TRUSTED_CONTEXTS' });
    locked = true;
  };
  const read = async () => {
    await lockDown();
    const stored = await area.get([SERVER, TOKENS]);
    const server = typeof stored[SERVER] === 'string' && stored[SERVER] !== '' ? stored[SERVER] : null;
    const tokens = stored[TOKENS] && typeof stored[TOKENS] === 'object' ? (stored[TOKENS] as Record<string, unknown>) : {};
    return { server, tokens };
  };
  return {
    lockDown,
    async get() {
      const { server, tokens } = await read();
      const token = server ? tokens[server] : undefined;
      return server && typeof token === 'string' && token !== '' ? { server, token } : null;
    },
    async server() {
      return (await read()).server;
    },
    async set(server, token) {
      const { tokens } = await read();
      await area.set({ [SERVER]: server, [TOKENS]: { ...tokens, [server]: token.trim() } });
    },
    async clear() {
      const { server, tokens } = await read();
      if (!server) return;
      const { [server]: _gone, ...rest } = tokens;
      void _gone;
      await area.set({ [TOKENS]: rest });
    },
  };
}
