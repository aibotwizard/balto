// The write bridge (decision N2, specification risk S1). Without an access token, a change to GitLab
// is sent from a GitLab tab, with the session and the page's own CSRF token, as GitLab's page does.
// It runs only what the guard allows, and answers only the extension's service worker.
import { allowedWrite } from '../gitlab/guard';
import type { BridgeAnswer, BridgeRequest } from '../engine/http';

export async function runWrite(request: BridgeRequest, base: string, page: Document = document, doFetch: typeof fetch = fetch): Promise<BridgeAnswer> {
  const verdict = allowedWrite(request.method, request.path, request.body);
  if (!verdict.ok) return { error: verdict.reason };
  const csrf = page.querySelector('meta[name="csrf-token"]')?.getAttribute('content') ?? '';
  const response = await doFetch(`${base}${request.path}`, {
    method: request.method,
    credentials: 'same-origin',
    headers: { 'Content-Type': 'application/json', Accept: 'application/json', 'X-CSRF-Token': csrf, 'X-Requested-With': 'XMLHttpRequest' },
    body: JSON.stringify(request.body),
  });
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
  return { status: response.status, headers, body };
}
