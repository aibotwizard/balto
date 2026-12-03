// How Balto in Chrome asks the bridge in VS Code (claude-tab.md, section 4). Every request goes to the
// address of the connection code, which is this computer's loopback address (protocol.ts,
// parseCode), and carries the code's secret. An answer that is not the bridge's is not trusted.
import { BRIDGE, BRIDGE_MIN, type Events, type Hello, type OpenSession, type Project, type Refusal, type SessionInfo, type Transcript } from './protocol';

/** `bridge_old`: Balto in VS Code answers, and is of a version that keeps one conversation only (UC-37 E7). */
export type ClientError = Refusal | 'unreachable' | 'not_bridge' | 'bridge_old';
export type Result<T> = { ok: true; value: T } | { ok: false; error: ClientError };

const REFUSALS: readonly string[] = ['code_invalid', 'not_from_balto', 'busy', 'too_long', 'empty', 'not_found', 'no_conversation', 'no_claude_panel', 'too_many'] satisfies Refusal[];
const QUICK_MS = 10_000;
/** The bridge holds a reader for 15 seconds at most. */
const WAITING_MS = 25_000;

export function createClient(o: { base: string; secret: string; fetch: typeof fetch }) {
  const { base, secret } = o;
  async function ask(method: 'GET' | 'POST', path: string, body?: unknown, timeout = QUICK_MS): Promise<Result<Record<string, unknown>>> {
    let response: Response;
    try {
      response = await o.fetch(`${base}${path}`, { method, credentials: 'omit', cache: 'no-store', headers: { Accept: 'application/json', Authorization: `Bearer ${secret}`, ...(body === undefined ? {} : { 'Content-Type': 'application/json' }) }, ...(body === undefined ? {} : { body: JSON.stringify(body) }), signal: AbortSignal.timeout(timeout) });
    } catch {
      return { ok: false, error: 'unreachable' };
    }
    let json: unknown;
    try {
      json = await response.json();
    } catch {
      json = null;
    }
    if (typeof json !== 'object' || json === null || Array.isArray(json)) return { ok: false, error: 'not_bridge' };
    const value = json as Record<string, unknown>;
    if (!response.ok) return { ok: false, error: typeof value.error === 'string' && REFUSALS.includes(value.error) ? (value.error as Refusal) : 'not_bridge' };
    return { ok: true, value };
  }
  const done = async (path: string, body: unknown): Promise<Result<null>> => {
    const answer = await ask('POST', path, body);
    return answer.ok ? { ok: true, value: null } : answer;
  };
  const NOT_BRIDGE = { ok: false, error: 'not_bridge' } as const;
  /** A project in an answer (UC-37 A11), or null. A bridge of version 2 names none. */
  const projectOf = (value: unknown): Project | null => {
    const p = (typeof value === 'object' && value !== null ? value : {}) as Record<string, unknown>;
    return typeof p.name === 'string' && p.name ? { name: p.name, branch: typeof p.branch === 'string' && p.branch ? p.branch : null } : null;
  };
  /** The sessions open elsewhere in an answer (UC-37 A11). A bridge of version 2 lists none; an item that is not one is left out. */
  const openOf = (value: unknown): OpenSession[] => {
    if (!Array.isArray(value)) return [];
    const list: OpenSession[] = [];
    for (const item of value as unknown[]) {
      const s = (typeof item === 'object' && item !== null ? item : {}) as Record<string, unknown>;
      if (typeof s.id !== 'string' || !s.id || typeof s.title !== 'string' || typeof s.running !== 'boolean' || typeof s.lastAt !== 'string') continue;
      list.push({ id: s.id, title: s.title, project: projectOf(s.project), where: s.where === 'vscode' || s.where === 'terminal' ? s.where : 'other', running: s.running, lastAt: s.lastAt });
    }
    return list;
  };
  /** The list of the conversations in an answer, or null when it is not one. */
  const listOf = (value: unknown): SessionInfo[] | null => {
    if (!Array.isArray(value)) return null;
    const list: SessionInfo[] = [];
    for (const item of value as unknown[]) {
      const s = (typeof item === 'object' && item !== null ? item : {}) as Record<string, unknown>;
      if (typeof s.id !== 'string' || typeof s.title !== 'string' || typeof s.running !== 'boolean' || typeof s.next !== 'number' || typeof s.startedAt !== 'string' || typeof s.lastAt !== 'string') return null;
      list.push({ id: s.id, title: s.title, running: s.running, next: s.next, startedAt: s.startedAt, lastAt: s.lastAt, project: projectOf(s.project) });
    }
    return list;
  };
  const withList = (answer: Result<Record<string, unknown>>): Result<{ sessions: SessionInfo[] }> => {
    if (!answer.ok) return answer;
    const sessions = listOf(answer.value.sessions);
    return sessions ? { ok: true, value: { sessions } } : NOT_BRIDGE;
  };
  /** Both lists: the tab's conversations and the sessions open elsewhere. */
  const withLists = (answer: Result<Record<string, unknown>>): Result<{ sessions: SessionInfo[]; open: OpenSession[] }> => {
    const list = withList(answer);
    return list.ok && answer.ok ? { ok: true, value: { sessions: list.value.sessions, open: openOf(answer.value.open) } } : list.ok ? NOT_BRIDGE : list;
  };
  const named = (session: string): string => `session=${encodeURIComponent(session)}`;

  return {
    async hello(): Promise<Result<Hello>> {
      const answer = await ask('GET', '/v1/hello');
      if (!answer.ok) return answer;
      const v = answer.value;
      if (v.bridge !== BRIDGE || typeof v.version !== 'number' || typeof v.workspace !== 'string') return NOT_BRIDGE;
      // UC-37 E7: it is Balto in VS Code, of before it kept several conversations. Nothing else is asked of it.
      if (v.version < BRIDGE_MIN) return { ok: false, error: 'bridge_old' };
      const sessions = listOf(v.sessions);
      return sessions ? { ok: true, value: { bridge: BRIDGE, version: v.version, workspace: v.workspace, project: projectOf(v.project), sessions, open: openOf(v.open) } } : NOT_BRIDGE;
    },
    /** UC-37 A8: the conversations that were started from Balto, where Claude is working first; and the sessions open elsewhere (UC-37 A11). */
    sessions: async () => withLists(await ask('GET', '/v1/sessions')),
    /** The events of one conversation from `from` on, with the list. With `wait`, the bridge holds the answer until there is something new, there or in the list. */
    async events(session: string, from: number, wait: boolean): Promise<Result<Events>> {
      const answer = await ask('GET', `/v1/events?${named(session)}&from=${from}${wait ? '&wait=1' : ''}`, undefined, wait ? WAITING_MS : QUICK_MS);
      if (!answer.ok) return answer;
      const v = answer.value;
      const sessions = listOf(v.sessions);
      if (!Array.isArray(v.events) || typeof v.first !== 'number' || typeof v.next !== 'number' || !sessions) return NOT_BRIDGE;
      return { ok: true, value: { events: v.events as Events['events'], first: v.first, next: v.next, running: v.running === true, sessions, open: openOf(v.open) } };
    },
    /** UC-37 A11: what a session open elsewhere said lately, read whole. */
    async transcript(session: string): Promise<Result<Transcript>> {
      const answer = await ask('GET', `/v1/transcript?${named(session)}`);
      if (!answer.ok) return answer;
      const v = answer.value;
      const sessions = listOf(v.sessions);
      if (!Array.isArray(v.events) || !sessions) return NOT_BRIDGE;
      return { ok: true, value: { events: v.events as Transcript['events'], running: v.running === true, sessions, open: openOf(v.open) } };
    },
    /** UC-37 A11: one more conversation, which continues the session open elsewhere as a copy. Its id, and the list with it. */
    async copy(from: string): Promise<Result<{ session: string; sessions: SessionInfo[] }>> {
      const answer = await ask('POST', '/v1/copy', { from });
      const list = withList(answer);
      if (!answer.ok || !list.ok) return list.ok ? NOT_BRIDGE : list;
      return typeof answer.value.session === 'string' ? { ok: true, value: { session: answer.value.session, sessions: list.value.sessions } } : NOT_BRIDGE;
    },
    async prompt(session: string, text: string): Promise<Result<{ next: number; sessions: SessionInfo[] }>> {
      const answer = await ask('POST', '/v1/prompt', { session, text });
      const list = withList(answer);
      if (!answer.ok || !list.ok) return list.ok ? NOT_BRIDGE : list;
      return typeof answer.value.next === 'number' ? { ok: true, value: { next: answer.value.next, sessions: list.value.sessions } } : NOT_BRIDGE;
    },
    stop: (session: string) => done('/v1/stop', { session }),
    /** UC-37 A4: one more conversation. Its id, and the list with it in it. */
    async fresh(): Promise<Result<{ session: string; sessions: SessionInfo[] }>> {
      const answer = await ask('POST', '/v1/new');
      const list = withList(answer);
      if (!answer.ok || !list.ok) return list.ok ? NOT_BRIDGE : list;
      return typeof answer.value.session === 'string' ? { ok: true, value: { session: answer.value.session, sessions: list.value.sessions } } : NOT_BRIDGE;
    },
    open: (session: string) => done('/v1/open', { session }),
    /** UC-37 A9: forgets one conversation. The list without it. */
    close: async (session: string) => withList(await ask('POST', '/v1/close', { session })),
  };
}

export type Client = ReturnType<typeof createClient>;
