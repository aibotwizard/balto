// How requests reach GitLab from VS Code (vscode.md, section 5; UC-36). The extension host runs in
// the workspace. A workspace that reaches GitLab without a sign-in sends no cookie, no token and no
// CSRF token. On GitLab.com, or a GitLab that asks for a sign-in, the member's access token is sent
// as GitLab's PRIVATE-TOKEN header, and only to the address it was given for (UC-36 A5, rule 20).
// Reads and writes go the same way. Every request passed the guard before it came here
// (src/gitlab/api.ts).
import { fromResponse } from '../engine/http';
import type { GitLabHttp } from '../gitlab/port';

const TIMEOUT_MS = 20_000;

export function createDirectHttp(options: { base: string; fetch: typeof fetch; token?: () => Promise<string | null> }): GitLabHttp {
  const { base } = options;
  const headers = async (json: boolean): Promise<Record<string, string>> => {
    const token = (await options.token?.()) ?? null;
    return { Accept: 'application/json', ...(json ? { 'Content-Type': 'application/json' } : {}), ...(token ? { 'PRIVATE-TOKEN': token } : {}) };
  };
  return {
    async get(path) {
      return fromResponse(await options.fetch(`${base}${path}`, { credentials: 'omit', headers: await headers(false), cache: 'no-store', signal: AbortSignal.timeout(TIMEOUT_MS) }));
    },
    async send(method, path, body) {
      return fromResponse(await options.fetch(`${base}${path}`, { method, credentials: 'omit', headers: await headers(true), body: JSON.stringify(body), signal: AbortSignal.timeout(TIMEOUT_MS) }));
    },
  };
}
