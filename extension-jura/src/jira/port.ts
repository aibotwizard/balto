// The one place a request to Jira is made (JR-1). Every request passes the guard first (JR-2). It
// goes from the service worker with your browser session, or, when you chose it in Settings, from a
// script in an open tab of your Jira (JA-13).
import { refusal, type JiraRequest } from './guard';

/** Jira's answer: its status and body. `html`: Jira answered a page, not JSON, as it does for a sign-in. */
export type JiraAnswer = { ok: true; status: number; json: unknown; html: boolean } | { ok: false; error: 'refused_by_guard' | 'unreachable' | 'no_jira_tab'; say: string };
export type JiraCall = (request: JiraRequest, any?: boolean) => Promise<JiraAnswer>;

/** What the port needs of Chrome to send through a tab. */
export type TabApi = {
  query(q: { url: string }): Promise<{ id?: number }[]>;
  executeScript(injection: { target: { tabId: number }; func: (url: string, init: RequestInit) => Promise<{ status: number; text: string }>; args: [string, RequestInit] }): Promise<{ result?: { status: number; text: string } }[]>;
};

const TIMEOUT_MS = 30_000;

/** The address of a request: the base, its context path, the path, the query. */
export function urlOf(base: string, request: JiraRequest): string {
  const query = new URLSearchParams(request.query ?? {}).toString();
  return `${base}${request.path}${query ? `?${query}` : ''}`;
}

/** Runs in the Jira tab: the request from the page's own origin, with its session. */
async function inTab(url: string, init: RequestInit): Promise<{ status: number; text: string }> {
  const response = await fetch(url, init);
  return { status: response.status, text: response.status === 204 ? '' : await response.text() };
}

function read(status: number, text: string): JiraAnswer {
  const trimmed = text.trim();
  if (!trimmed) return { ok: true, status, json: null, html: false };
  try {
    return { ok: true, status, json: JSON.parse(trimmed), html: false };
  } catch {
    return { ok: true, status, json: null, html: trimmed.startsWith('<') };
  }
}

export function createPort(o: { base: string; fetch: typeof fetch; viaTab?: boolean; tabs?: TabApi }): JiraCall {
  const base = o.base.replace(/\/+$/, '');
  const origin = new URL(base).origin;
  return async (request, any = false) => {
    const why = refusal(request, any);
    if (why) return { ok: false, error: 'refused_by_guard', say: why };
    const url = urlOf(base, request);
    // The address can only be the Jira you set: nothing in a path can take it elsewhere.
    if (new URL(url).origin !== origin || !url.startsWith(`${base}/rest/`)) return { ok: false, error: 'refused_by_guard', say: 'The request would leave your Jira.' };
    const headers: Record<string, string> = { Accept: 'application/json' };
    if (request.body !== undefined) headers['Content-Type'] = 'application/json';
    if (request.method !== 'GET') headers['X-Atlassian-Token'] = 'no-check';
    const init: RequestInit = { method: request.method, headers, credentials: 'include', cache: 'no-store', redirect: 'manual', ...(request.body !== undefined ? { body: JSON.stringify(request.body) } : {}) };
    if (o.viaTab && o.tabs) {
      const tabs = await o.tabs.query({ url: `${origin}/*` }).catch(() => []);
      const tab = tabs.find((t) => t.id !== undefined);
      if (tab?.id === undefined) return { ok: false, error: 'no_jira_tab', say: 'No tab of your Jira is open, and Jura sends requests through one. Open Jira in a tab.' };
      try {
        const [first] = await o.tabs.executeScript({ target: { tabId: tab.id }, func: inTab, args: [url, { ...init, credentials: 'same-origin' }] });
        if (!first?.result) return { ok: false, error: 'unreachable', say: 'The Jira tab did not answer.' };
        return read(first.result.status, first.result.text);
      } catch {
        return { ok: false, error: 'unreachable', say: 'The Jira tab could not send the request.' };
      }
    }
    let response: Response;
    try {
      response = await o.fetch(url, { ...init, signal: AbortSignal.timeout(TIMEOUT_MS) });
    } catch {
      return { ok: false, error: 'unreachable', say: 'Jira does not answer.' };
    }
    // A redirect is Jira sending you to its sign-in page.
    if (response.type === 'opaqueredirect' || (response.status >= 300 && response.status < 400)) return { ok: true, status: 401, json: null, html: true };
    return read(response.status, response.status === 204 ? '' : await response.text().catch(() => ''));
  };
}
