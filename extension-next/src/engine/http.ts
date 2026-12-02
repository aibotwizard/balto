// How requests reach GitLab (decision N2, specification risks S1 and S2).
// Reads go from the service worker with the member's session cookie, or with their access token
// when they gave one. Writes with a token go from the service worker; without one they go through
// a GitLab tab, where the content script adds the page's CSRF token (content/bridge.ts).
import type { GitLabHttp, HttpAnswer } from '../gitlab/port';
import type { ChromeApi } from './chrome';

export type BridgeRequest = { type: 'balto:gitlab-write'; method: 'POST' | 'PUT'; path: string; body: Record<string, unknown> };
export type BridgeAnswer = { status: number; headers: Record<string, string>; body: unknown } | { error: string };

export function answerOf(status: number, headers: Record<string, string>, body: unknown): HttpAnswer {
  return { status, header: (name) => headers[name.toLowerCase()] ?? null, json: async () => body };
}

export async function fromResponse(response: Response): Promise<HttpAnswer> {
  const headers: Record<string, string> = {};
  response.headers.forEach((value, key) => {
    headers[key.toLowerCase()] = value;
  });
  let body: unknown = null;
  try {
    body = await response.json();
  } catch {
    body = null;
  }
  return answerOf(response.status, headers, body);
}

export function createHttp(options: { chrome: ChromeApi; base: string; token: string | null; fetch: typeof fetch }): GitLabHttp {
  const { chrome, base, token } = options;
  const headers = (json: boolean): Record<string, string> => ({ Accept: 'application/json', ...(json ? { 'Content-Type': 'application/json' } : {}), ...(token ? { 'PRIVATE-TOKEN': token } : {}) });
  return {
    async get(path) {
      const response = await options.fetch(`${base}${path}`, { credentials: token ? 'omit' : 'include', headers: headers(false), cache: 'no-store' });
      return fromResponse(response);
    },
    async send(method, path, body) {
      if (token) {
        const response = await options.fetch(`${base}${path}`, { method, credentials: 'omit', headers: headers(true), body: JSON.stringify(body) });
        return fromResponse(response);
      }
      const request: BridgeRequest = { type: 'balto:gitlab-write', method, path, body };
      const through = async (tabId: number): Promise<HttpAnswer | null> => {
        try {
          const answer = (await chrome.tabs.sendMessage(tabId, request)) as BridgeAnswer | undefined;
          if (answer && 'status' in answer) return answerOf(answer.status, answer.headers, answer.body);
          if (answer && 'error' in answer) throw { kind: 'not_allowed', detail: answer.error };
        } catch (error) {
          if (typeof error === 'object' && error !== null && 'kind' in error) throw error;
          // That tab has no Balto content script yet.
        }
        return null;
      };
      for (const tab of await chrome.tabs.query({ url: `${base}/*` })) {
        const answer = tab.id === undefined ? null : await through(tab.id);
        if (answer) return answer;
      }
      // No GitLab tab: open one in the background for this write, and close it afterwards.
      const opened = await chrome.tabs.create({ url: `${base}/`, active: false });
      try {
        for (let i = 0; i < 40 && opened.id !== undefined; i += 1) {
          await new Promise((resolve) => setTimeout(resolve, 250));
          const answer = await through(opened.id);
          if (answer) return answer;
        }
      } finally {
        if (opened.id !== undefined) await chrome.tabs.remove?.(opened.id).catch(() => undefined);
      }
      throw { kind: 'needs_gitlab_tab' };
    },
  };
}
