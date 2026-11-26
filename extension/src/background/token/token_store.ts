// The token store (C3, AGENTS.md rule 20). Only background/ imports it. The token lives in the
// extension's local storage, closed to content scripts, and never leaves this module except in
// the Authorization header built by the API client.
import type { StorageArea } from '../../chrome.js';

const KEY = 'balto.token';
const TOKEN_SHAPE = /^balto_[A-Za-z0-9_-]{16,200}$/;

export interface TokenStore {
  /** Closes the storage to content scripts. Called before anything is stored. */
  lockDown(): Promise<void>;
  get(): Promise<string | null>;
  set(token: string): Promise<void>;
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
  return {
    lockDown,
    async get() {
      await lockDown();
      const value = (await area.get(KEY))[KEY];
      return typeof value === 'string' && value !== '' ? value : null;
    },
    async set(token) {
      await lockDown();
      await area.set({ [KEY]: token.trim() });
    },
    async clear() {
      await area.remove(KEY);
    },
  };
}
