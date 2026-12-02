// How requests reach GitLab from VS Code (vscode.md, section 5; UC-36). The extension host runs in
// the workspace, which reaches GitLab without a sign-in. So a request carries no cookie, no token
// and no CSRF token, and reads and writes go the same way. Every request passed the guard before
// it came here (src/gitlab/api.ts).
import { fromResponse } from '../engine/http';
import type { GitLabHttp } from '../gitlab/port';

const TIMEOUT_MS = 20_000;

export function createDirectHttp(options: { base: string; fetch: typeof fetch }): GitLabHttp {
  const { base } = options;
  return {
    async get(path) {
      return fromResponse(await options.fetch(`${base}${path}`, { credentials: 'omit', headers: { Accept: 'application/json' }, cache: 'no-store', signal: AbortSignal.timeout(TIMEOUT_MS) }));
    },
    async send(method, path, body) {
      return fromResponse(await options.fetch(`${base}${path}`, { method, credentials: 'omit', headers: { Accept: 'application/json', 'Content-Type': 'application/json' }, body: JSON.stringify(body), signal: AbortSignal.timeout(TIMEOUT_MS) }));
    },
  };
}
