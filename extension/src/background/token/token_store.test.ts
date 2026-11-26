import { describe, expect, it } from 'vitest';
import { fakeArea } from '../../../test/fake_chrome.js';
import { createTokenStore, looksLikeToken } from './token_store.js';

const TOKEN = 'balto_0123456789abcdefghij';
const BALTO = 'https://balto.company.internal';

describe('T0.21 AC2: the token store', () => {
  it('UC-23 step 3: keeps the token in the extension\'s own storage', async () => {
    const area = fakeArea();
    const store = createTokenStore(area);
    await store.set(BALTO, TOKEN);
    expect(await store.get()).toEqual({ server: BALTO, token: TOKEN });
  });

  it('UC-23 step 3: closes the storage to content scripts before the token is stored', async () => {
    const area = fakeArea();
    await createTokenStore(area).set(BALTO, TOKEN);
    expect(area.log[0]).toBe('access TRUSTED_CONTEXTS');
    expect(() => area.readFromContentScript('balto.tokens')).toThrow();
  });

  it('Disconnect clears the token and keeps the address', async () => {
    const store = createTokenStore(fakeArea());
    await store.set(BALTO, TOKEN);
    await store.clear();
    expect(await store.get()).toBeNull();
    expect(await store.server()).toBe(BALTO);
  });

  it('ROADMAP R13: without a server there are no credentials', async () => {
    const store = createTokenStore(fakeArea());
    expect(await store.get()).toBeNull();
    expect(await store.server()).toBeNull();
    await store.clear();
    expect(await store.get()).toBeNull();
  });

  it('ROADMAP R13: keeps one token per server, and uses the current server\'s', async () => {
    const area = fakeArea();
    const store = createTokenStore(area);
    const other = 'balto_otherotherotherother';
    await store.set(BALTO, TOKEN);
    await store.set('https://balto.other.test', other);
    expect(await store.get()).toEqual({ server: 'https://balto.other.test', token: other });
    await store.set(BALTO, TOKEN);
    expect(await store.get()).toEqual({ server: BALTO, token: TOKEN });
    expect(area.data.get('balto.tokens')).toEqual({ [BALTO]: TOKEN, 'https://balto.other.test': other });
  });

  it('UC-23 rules: a token starts with balto_', () => {
    expect(looksLikeToken(TOKEN)).toBe(true);
    expect(looksLikeToken(` ${TOKEN} `)).toBe(true);
    expect(looksLikeToken('ghp_0123456789abcdefghij')).toBe(false);
    expect(looksLikeToken('balto_short')).toBe(false);
  });
});
