// @vitest-environment jsdom
import { describe, expect, it, vi } from 'vitest';
import { runWrite } from './bridge';

describe('The write bridge (decision N2)', () => {
  it('sends an allowed write with the page\'s CSRF token and the session', async () => {
    document.head.innerHTML = '<meta name="csrf-token" content="t0k">';
    const fetch = vi.fn(async () => new Response(JSON.stringify({ iid: 1 }), { status: 200 }));
    const answer = await runWrite({ type: 'balto:gitlab-write', method: 'PUT', path: '/api/v4/projects/a%2Fb/merge_requests/1', body: { reviewer_ids: [3] } }, 'https://gitlab.company.test', document, fetch as unknown as typeof globalThis.fetch);
    expect(answer).toMatchObject({ status: 200, body: { iid: 1 } });
    expect(fetch).toHaveBeenCalledWith('https://gitlab.company.test/api/v4/projects/a%2Fb/merge_requests/1', expect.objectContaining({ method: 'PUT', credentials: 'same-origin', headers: expect.objectContaining({ 'X-CSRF-Token': 't0k' }) }));
  });

  it('rule 1: refuses anything the guard does not allow, without sending it', async () => {
    const fetch = vi.fn();
    const answer = await runWrite({ type: 'balto:gitlab-write', method: 'POST', path: '/api/v4/projects/1/merge_requests/1/approve', body: {} }, 'https://gitlab.company.test', document, fetch as unknown as typeof globalThis.fetch);
    expect(answer).toMatchObject({ error: expect.stringContaining('Balto does not POST') });
    expect(fetch).not.toHaveBeenCalled();
  });
});
