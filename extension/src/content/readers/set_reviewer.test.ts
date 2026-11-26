import { describe, expect, it } from 'vitest';
import { setReviewerInGitLab, type PageFetch } from './set_reviewer.js';

const BASE = 'https://gitlab.company.test/gitlab';
const MR = `${BASE}/api/v4/projects/payments%2Fapi/merge_requests/12`;
const target = { base: BASE, projectPath: 'payments/api', iid: 12, username: 'ana' };

function gitlab(over: { users?: unknown; reviewers?: { id: number; username: string }[]; put?: number } = {}) {
  const calls: { url: string; method: string; headers: Record<string, string>; body: string | undefined; credentials: string }[] = [];
  const fetch: PageFetch = async (url, init) => {
    calls.push({ url, method: init.method, headers: init.headers, body: init.body, credentials: init.credentials });
    const answer = (status: number, body: unknown) => ({ status, json: async () => body });
    if (init.method === 'PUT') return answer(over.put ?? 200, {});
    if (url === `${BASE}/api/v4/users?username=ana`) return answer(200, over.users ?? [{ id: 5, username: 'ana' }]);
    if (url === MR) return answer(200, { reviewers: over.reviewers ?? [{ id: 9, username: 'ben' }] });
    return answer(404, {});
  };
  return { fetch, calls, writes: () => calls.filter((c) => c.method !== 'GET') };
}

describe('T1.14: the extension\'s one change to GitLab', () => {
  it('UC-25 step 7: the named reviewer is added to the reviewers GitLab shows, with the member\'s session and the page\'s CSRF token', async () => {
    const { fetch, calls, writes } = gitlab();
    expect(await setReviewerInGitLab(fetch, 'tok-123', target)).toBe(true);
    expect(writes()).toEqual([{ url: MR, method: 'PUT', headers: { Accept: 'application/json', 'Content-Type': 'application/json', 'X-CSRF-Token': 'tok-123' }, body: JSON.stringify({ reviewer_ids: [9, 5] }), credentials: 'same-origin' }]);
    // The member's session and no token of Balto's: nothing but GitLab's own headers.
    expect(calls.every((c) => !('Authorization' in c.headers) && c.url.startsWith(`${BASE}/api/v4/`))).toBe(true);
  });

  it('UC-25 step 7: someone GitLab already shows is not set again', async () => {
    const { fetch, writes } = gitlab({ reviewers: [{ id: 5, username: 'Ana' }] });
    expect(await setReviewerInGitLab(fetch, 'tok-123', target)).toBe(true);
    expect(writes()).toEqual([]);
  });

  it('UC-25 E5: it fails, and writes nothing, without the CSRF token or when GitLab does not know the person', async () => {
    const none = gitlab();
    expect(await setReviewerInGitLab(none.fetch, null, target)).toBe(false);
    expect(none.calls).toEqual([]);
    const unknown = gitlab({ users: [] });
    expect(await setReviewerInGitLab(unknown.fetch, 'tok-123', target)).toBe(false);
    const other = gitlab({ users: [{ id: 7, username: 'ana-maria' }] });
    expect(await setReviewerInGitLab(other.fetch, 'tok-123', target)).toBe(false);
    expect([...unknown.writes(), ...other.writes()]).toEqual([]);
  });

  it('UC-25 E5: it fails when GitLab refuses the change or cannot be reached', async () => {
    expect(await setReviewerInGitLab(gitlab({ put: 403 }).fetch, 'tok-123', target)).toBe(false);
    expect(await setReviewerInGitLab(async () => Promise.reject(new Error('offline')), 'tok-123', target)).toBe(false);
  });

  it('constitution, rule 1: the only write is the reviewer field of the MR itself', async () => {
    const { fetch, writes } = gitlab();
    await setReviewerInGitLab(fetch, 'tok-123', target);
    for (const write of writes()) {
      expect(write.url).toBe(MR);
      expect(Object.keys(JSON.parse(write.body ?? '{}') as object)).toEqual(['reviewer_ids']);
      expect(write.url).not.toMatch(/approve|merge$|notes|discussions/);
    }
  });
});
