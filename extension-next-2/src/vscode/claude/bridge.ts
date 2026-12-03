// What the bridge answers to a request (claude-tab.md, sections 4 and 5; UC-37). It knows nothing of
// sockets: server.ts hands it a request and writes its answer, and the tests call it directly.
// Three checks come before anything is done, in this order: the request names this computer, it
// does not come from a web page, and it carries the connection code. They stand before every route.
// The routes: GET hello, sessions, events?session=&from=&wait=1; POST prompt, stop, new, open, close,
// each but `new` with the conversation's id as `session` in its body (UC-37 A8). For a session
// open elsewhere (UC-37 A11): GET transcript?session=, and POST copy with its id as `from`.
import { BRIDGE, BRIDGE_VERSION, type Events, type Hello, type OpenSession, type Project, type Refusal, type Transcript } from '../../claude/protocol';
import type { Sessions } from './conversation';
import type { Elsewhere } from './elsewhere';

export type BridgeRequest = {
  method: string;
  path: string;
  query: Record<string, string>;
  /** Header names in lower case, as Node gives them. */
  headers: Record<string, string | undefined>;
  body: string;
};
export type BridgeResponse = { status: number; body: unknown };

export type BridgeOptions = {
  /** The conversations that were started from Chrome (UC-37 A8). */
  sessions: Sessions;
  /** Whether this is the secret of the connection code in force. */
  allowed(secret: string): Promise<boolean>;
  /** The name of the workspace, for "Connected to …". */
  workspace(): string;
  /** UC-37 A5: shows a conversation in VS Code's own Claude Code, by its session there. False when it is not installed. */
  openInClaude(session: string): Promise<boolean>;
  /** How long a reader is held when there is nothing new. Shorter than a service worker lives. */
  waitMs?: number;
  /** UC-37 A11: the Claude Code sessions open elsewhere. Without it, none is listed. */
  elsewhere?: Elsewhere;
  /** UC-37 A11: the project of the workspace. */
  project?(): Promise<Project | null>;
};

const WAIT_MS = 15_000;
const LOOPBACK = new Set(['127.0.0.1', 'localhost', '[::1]']);
const refuse = (status: number, error: Refusal): BridgeResponse => ({ status, body: { error } });

/** A browser names the site it speaks to. A name that is not this computer is a page that was pointed here. */
function isLoopback(host: string | undefined): boolean {
  if (!host) return false;
  return LOOPBACK.has(host.replace(/:\d+$/, '').toLowerCase());
}

/** What a request says in its body: an object, or nothing that can be used. */
function said(body: string): Record<string, unknown> {
  try {
    const json: unknown = JSON.parse(body);
    return typeof json === 'object' && json !== null && !Array.isArray(json) ? (json as Record<string, unknown>) : {};
  } catch {
    return {};
  }
}

export function createBridge(o: BridgeOptions): (request: BridgeRequest) => Promise<BridgeResponse> {
  const waitMs = o.waitMs ?? WAIT_MS;
  const { sessions } = o;
  const open = async (): Promise<OpenSession[]> => (o.elsewhere ? await o.elsewhere.list().catch(() => []) : []);
  return async (request) => {
    // UC-37 E4. A page of the web says where it comes from on every request that changes something;
    // Balto in Chrome comes from an extension. Nothing here answers a browser's question about other origins.
    const origin = request.headers.origin;
    if (!isLoopback(request.headers.host) || (origin !== undefined && !origin.startsWith('chrome-extension://')) || request.method === 'OPTIONS') return refuse(403, 'not_from_balto');
    // UC-37 E3: no code, a wrong code and a replaced code get the same answer.
    const secret = /^Bearer (\S+)$/.exec(request.headers.authorization ?? '')?.[1];
    if (!secret || !(await o.allowed(secret))) return refuse(401, 'code_invalid');

    const route = `${request.method} ${request.path}`;
    const body = request.method === 'POST' ? said(request.body) : {};
    /** The conversation a request names (UC-37 A8): in the body of a POST, in the address of a GET. Null when there is none of that id. */
    const named = () => sessions.get(typeof body.session === 'string' ? body.session : '');
    const gone = () => refuse(404, 'no_conversation');
    switch (route) {
      case 'GET /v1/hello':
        return { status: 200, body: { bridge: BRIDGE, version: BRIDGE_VERSION, workspace: o.workspace(), project: (await o.project?.().catch(() => null)) ?? null, sessions: sessions.list(), open: await open() } satisfies Hello };
      case 'GET /v1/sessions':
        return { status: 200, body: { sessions: sessions.list(), open: await open() } };
      case 'GET /v1/events': {
        const from = Number(request.query.from ?? 0);
        const events = await sessions.since(request.query.session ?? '', Number.isInteger(from) && from >= 0 ? from : 0, request.query.wait === '1' ? waitMs : 0);
        return events ? { status: 200, body: { ...events, open: await open() } satisfies Events } : gone();
      }
      // UC-37 A11: what a session open elsewhere said lately. Only one that is listed now is read.
      case 'GET /v1/transcript': {
        const read = o.elsewhere ? await o.elsewhere.transcript(request.query.session ?? '').catch(() => null) : null;
        return read ? { status: 200, body: { ...read, sessions: sessions.list(), open: await open() } satisfies Transcript } : gone();
      }
      // UC-37 A11: one more conversation, which continues a session open elsewhere as a copy. The session itself is left as it is.
      case 'POST /v1/copy': {
        const from = o.elsewhere && typeof body.from === 'string' ? await o.elsewhere.find(body.from).catch(() => null) : null;
        if (!from) return gone();
        const session = sessions.add(from);
        if (session === null) return refuse(409, 'too_many');
        return { status: 200, body: { ok: true, session, sessions: sessions.list() } };
      }
      case 'POST /v1/prompt': {
        const conversation = named();
        if (!conversation) return gone();
        const taken = conversation.prompt(typeof body.text === 'string' ? body.text : '');
        if (taken === 'ok') return { status: 202, body: { ok: true, next: conversation.state().next, sessions: sessions.list() } };
        return refuse(taken === 'busy' ? 409 : taken === 'too_long' ? 413 : 400, taken);
      }
      case 'POST /v1/stop': {
        const conversation = named();
        if (!conversation) return gone();
        conversation.stop();
        return { status: 200, body: { ok: true } };
      }
      // UC-37 A4: one more conversation; the others are kept. UC-37 E6: no more than the bridge keeps.
      case 'POST /v1/new': {
        const session = sessions.add();
        if (session === null) return refuse(409, 'too_many');
        return { status: 200, body: { ok: true, session, sessions: sessions.list() } };
      }
      case 'POST /v1/open': {
        const conversation = named();
        if (!conversation) return gone();
        // Before its first prompt, Claude Code has no session to show.
        const session = conversation.state().session;
        if (!session) return refuse(409, 'no_conversation');
        return (await o.openInClaude(session)) ? { status: 200, body: { ok: true } } : refuse(409, 'no_claude_panel');
      }
      // UC-37 A9.
      case 'POST /v1/close':
        return sessions.close(typeof body.session === 'string' ? body.session : '') ? { status: 200, body: { ok: true, sessions: sessions.list() } } : gone();
      default:
        return refuse(404, 'not_found');
    }
  };
}
