import { describe, expect, it } from 'vitest';
import { fakeArea } from '../../../test/fake_chrome.js';
import { createTokenStore, looksLikeToken } from './token_store.js';

const TOKEN = 'balto_0123456789abcdefghij';

describe('T0.21 AC2: the token store', () => {
  it('UC-23 step 3: keeps the token in the extension\'s own storage', async () => {
    const area = fakeArea();
    const store = createTokenStore(area);
    await store.set(TOKEN);
    expect(await store.get()).toBe(TOKEN);
  });

  it('UC-23 step 3: closes the storage to content scripts before the token is stored', async () => {
    const area = fakeArea();
    await createTokenStore(area).set(TOKEN);
    expect(area.log[0]).toBe('access TRUSTED_CONTEXTS');
    expect(() => area.readFromContentScript('balto.token')).toThrow();
  });

  it('Disconnect clears the token', async () => {
    const store = createTokenStore(fakeArea());
    await store.set(TOKEN);
    await store.clear();
    expect(await store.get()).toBeNull();
  });

  it('UC-23 rules: a token starts with balto_', () => {
    expect(looksLikeToken(TOKEN)).toBe(true);
    expect(looksLikeToken(` ${TOKEN} `)).toBe(true);
    expect(looksLikeToken('ghp_0123456789abcdefghij')).toBe(false);
    expect(looksLikeToken('balto_short')).toBe(false);
  });
});
