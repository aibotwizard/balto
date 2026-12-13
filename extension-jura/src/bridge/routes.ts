// What the bridge answers (architecture, section 4). It knows nothing of sockets: server.ts hands it a
// request and writes its answer, and the tests call it directly.
// Before any /v1 route, three checks (JA-02.3): the request names this computer, it does not come
// from a web page, and it carries the connection code. /mcp has its own: this computer, no Origin at
// all (Claude Code sends none; a browser always does on a POST), and the token of a running turn.
import { BRIDGE, BRIDGE_VERSION, type CallResult, type Hello, type Refusal } from '../shared/protocol';
import type { Calls } from './calls';
import type { Sessions } from './conversation';
import { handleMcp, type McpResponse } from './mcp';

export type BridgeRequest = {
  method: string;
  path: string;
  query: Record<string, string>;
  /** Header names in lower case, as Node gives them. */
  headers: Record<string, string | undefined>;
  body: string;
};
export type BridgeResponse = McpResponse;

const WAIT_MS = 15_000;
const LOOPBACK = new Set(['127.0.0.1', 'localhost', '[::1]']);
const refuse = (status: number, error: Refusal): BridgeResponse => ({ status, body: { error } });

const isLoopback = (host: string | undefined): boolean => !!host && LOOPBACK.has(host.replace(/:\d+$/, '').toLowerCase());
const bearer = (headers: BridgeRequest['headers']): string | undefined => /^Bearer (\S+)$/.exec(headers.authorization ?? '')?.[1];

function said(body: string): Record<string, unknown> {
  try {
    const json: unknown = JSON.parse(body);
    return typeof json === 'object' && json !== null && !Array.isArray(json) ? (json as Record<string, unknown>) : {};
  } catch {
    return {};
  }
}

/** A result as the browser may send it, or null when it is not one. */
export function resultOf(raw: unknown): CallResult | null {
  if (typeof raw !== 'object' || raw === null) return null;
  const r = raw as Record<string, unknown>;
  const note = typeof r.note === 'string' ? r.note.slice(0, 200) : '';
  if (r.ok === true) return { ok: true, value: r.value ?? null, note };
  if (r.ok === false && typeof r.error === 'string' && /^[a-z_]{1,40}$/.test(r.error) && typeof r.say === 'string') return { ok: false, error: r.error, say: r.say.slice(0, 4000), note };
  return null;
}

export function createRoutes(o: { sessions: Sessions; calls: Calls; allowed(secret: string): boolean; name(): string; waitMs?: number }): (request: BridgeRequest) => Promise<BridgeResponse> {
  const waitMs = o.waitMs ?? WAIT_MS;
  const { sessions, calls } = o;
  return async (request) => {
    if (!isLoopback(request.headers.host) || request.method === 'OPTIONS') return refuse(403, 'not_from_jura');

    if (request.path === '/mcp') {
      if (request.headers.origin !== undefined) return refuse(403, 'not_from_jura');
      if (request.method !== 'POST') return { status: 405, body: { error: 'not_found' } };
      const conversation = sessions.byToken(bearer(request.headers) ?? '');
      if (!conversation) return refuse(401, 'code_invalid');
      return handleMcp(conversation, request.body);
    }

    // JA-02.3: a page of the web says where it comes from; the extension comes from an extension.
    const origin = request.headers.origin;
    if (origin !== undefined && !origin.startsWith('chrome-extension://')) return refuse(403, 'not_from_jura');
    const secret = bearer(request.headers);
    if (!secret || !o.allowed(secret)) return refuse(401, 'code_invalid');

    const body = request.method === 'POST' ? said(request.body) : {};
    const session = typeof body.session === 'string' ? body.session : '';
    const gone = () => refuse(404, 'no_conversation');
    switch (`${request.method} ${request.path}`) {
      case 'GET /v1/hello':
        return { status: 200, body: { bridge: BRIDGE, version: BRIDGE_VERSION, name: o.name(), sessions: sessions.list() } satisfies Hello };
      case 'GET /v1/sessions':
        return { status: 200, body: { sessions: sessions.list() } };
      case 'GET /v1/events': {
        const from = Number(request.query.from ?? 0);
        const events = await sessions.since(request.query.session ?? '', Number.isInteger(from) && from >= 0 ? from : 0, request.query.wait === '1' ? waitMs : 0);
        return events ? { status: 200, body: events } : gone();
      }
      case 'GET /v1/calls': {
        const version = Number(request.query.version ?? 0);
        return { status: 200, body: await calls.poll(Number.isInteger(version) ? version : 0, request.query.wait === '1') };
      }
      case 'POST /v1/result': {
        const result = resultOf(body.result);
        if (typeof body.id !== 'string' || !result) return refuse(400, 'empty');
        return { status: 200, body: { ok: calls.answer(body.id, result) } };
      }
      case 'POST /v1/new': {
        const added = sessions.add();
        return added === null ? refuse(409, 'too_many') : { status: 200, body: { session: added, sessions: sessions.list() } };
      }
      case 'POST /v1/prompt': {
        const conversation = sessions.get(session);
        if (!conversation) return gone();
        const offer = Array.isArray(body.offer) ? body.offer.filter((t): t is string => typeof t === 'string') : [];
        const taken = conversation.prompt(typeof body.text === 'string' ? body.text : '', offer);
        if (taken === 'ok') return { status: 202, body: { next: conversation.state().next, sessions: sessions.list() } };
        return refuse(taken === 'busy' ? 409 : taken === 'too_long' ? 413 : 400, taken);
      }
      case 'POST /v1/stop': {
        const conversation = sessions.get(session);
        if (!conversation) return gone();
        conversation.stop();
        return { status: 200, body: { sessions: sessions.list() } };
      }
      case 'POST /v1/close':
        return sessions.close(session) ? { status: 200, body: { sessions: sessions.list() } } : gone();
      default:
        return refuse(404, 'not_found');
    }
  };
}
