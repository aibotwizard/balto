import { describe, expect, it, vi } from 'vitest';
import { fakeChrome } from '../../test/fake_chrome';
import { createHttp } from './http';

describe('How requests reach GitLab (decision N2)', () => {
  it('reads with the session cookie; with a token, with the token only', async () => {
    const fetch = vi.fn(async () => new Response('{}', { status: 200 }));
    await createHttp({ chrome: fakeChrome(), base: 'https://g.test', token: null, fetch: fetch as unknown as typeof globalThis.fetch }).get('/api/v4/user');
    expect(fetch).toHaveBeenLastCalledWith('https://g.test/api/v4/user', expect.objectContaining({ credentials: 'include' }));
    await createHttp({ chrome: fakeChrome(), base: 'https://g.test', token: 'glpat-x', fetch: fetch as unknown as typeof globalThis.fetch }).get('/api/v4/user');
    expect(fetch).toHaveBeenLastCalledWith('https://g.test/api/v4/user', expect.objectContaining({ credentials: 'omit', headers: expect.objectContaining({ 'PRIVATE-TOKEN': 'glpat-x' }) }));
  });

  it('writes without a token go through a GitLab tab', async () => {
    const chrome = fakeChrome();
    chrome.tabsOpen.push({ id: 7, url: 'https://g.test/a/b/-/merge_requests/1' });
    chrome.tabAnswer = async () => ({ status: 200, headers: {}, body: { ok: 1 } });
    const fetch = vi.fn();
    const answer = await createHttp({ chrome, base: 'https://g.test', token: null, fetch: fetch as unknown as typeof globalThis.fetch }).send('PUT', '/api/v4/projects/1/merge_requests/1', { reviewer_ids: [1] });
    expect(answer.status).toBe(200);
    expect(fetch).not.toHaveBeenCalled();
    expect(chrome.messagesToTabs).toEqual([{ tabId: 7, message: { type: 'balto:gitlab-write', method: 'PUT', path: '/api/v4/projects/1/merge_requests/1', body: { reviewer_ids: [1] } } }]);
  });
});
