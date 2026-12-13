// How the service worker asks the bridge (architecture, section 4). Every request goes to the address
// of the connection code, which is this computer's loopback address, and carries the code's secret.
// An answer that is not the bridge's is not trusted.
import { BRIDGE, BRIDGE_VERSION, REFUSALS, type Call, type CallResult, type Events, type Hello, type Refusal, type SessionInfo } from '../shared/protocol';

export type ClientError = Refusal | 'unreachable' | 'not_bridge' | 'bridge_version';
export type Result<T> = { ok: true; value: T } | { ok: false; error: ClientError };

const QUICK_MS = 10_000;
/** The bridge holds a reader for 15 seconds at most. */
const WAITING_MS = 25_000;
const NOT_BRIDGE = { ok: false, error: 'not_bridge' } as const;

type Json = Record<string, unknown>;
const isObject = (v: unknown): v is Json => typeof v === 'object' && v !== null && !Array.isArray(v);

function sessionsOf(value: unknown): SessionInfo[] | null {
  if (!Array.isArray(value)) return null;
  const list: SessionInfo[] = [];
  for (const item of value) {
    if (!isObject(item) || typeof item.id !== 'string' || typeof item.title !== 'string' || typeof item.running !== 'boolean' || typeof item.next !== 'number' || typeof item.startedAt !== 'string' || typeof item.lastAt !== 'string') return null;
    list.push({ id: item.id, title: item.title, running: item.running, next: item.next, startedAt: item.startedAt, lastAt: item.lastAt });
  }
  return list;
}

function callsOf(value: unknown): Call[] | null {
  if (!Array.isArray(value)) return null;
  const list: Call[] = [];
  for (const c of value) {
    if (!isObject(c) || typeof c.id !== 'string' || typeof c.session !== 'string' || typeof c.turn !== 'number' || typeof c.tool !== 'string' || typeof c.at !== 'string') return null;
    list.push({ id: c.id, session: c.session, turn: c.turn, tool: c.tool, args: c.args, at: c.at });
  }
  return list;
}

export function createClient(o: { base: string; secret: string; fetch: typeof fetch }) {
  async function ask(method: 'GET' | 'POST', path: string, body?: unknown, timeout = QUICK_MS): Promise<Result<Json>> {
    let response: Response;
    try {
      response = await o.fetch(`${o.base}${path}`, { method, credentials: 'omit', cache: 'no-store', headers: { Accept: 'application/json', Authorization: `Bearer ${o.secret}`, ...(body === undefined ? {} : { 'Content-Type': 'application/json' }) }, ...(body === undefined ? {} : { body: JSON.stringify(body) }), signal: AbortSignal.timeout(timeout) });
    } catch {
      return { ok: false, error: 'unreachable' };
    }
    let json: unknown;
    try {
      json = await response.json();
    } catch {
      json = null;
    }
    if (!isObject(json)) return NOT_BRIDGE;
    if (!response.ok) return { ok: false, error: typeof json.error === 'string' && (REFUSALS as readonly string[]).includes(json.error) ? (json.error as Refusal) : 'not_bridge' };
    return { ok: true, value: json };
  }
  const withSessions = <T extends Json>(answer: Result<Json>, pick: (v: Json) => T | null): Result<T & { sessions: SessionInfo[] }> => {
    if (!answer.ok) return answer;
    const sessions = sessionsOf(answer.value.sessions);
    const rest = pick(answer.value);
    return sessions && rest ? { ok: true, value: { ...rest, sessions } } : NOT_BRIDGE;
  };
  const named = (session: string): string => `session=${encodeURIComponent(session)}`;

  return {
    /** JA-02.4: only the bridge of this version is taken. */
    async hello(): Promise<Result<Hello>> {
      const answer = await ask('GET', '/v1/hello');
      if (!answer.ok) return answer;
      const v = answer.value;
      if (v.bridge !== BRIDGE || typeof v.version !== 'number' || typeof v.name !== 'string') return NOT_BRIDGE;
      if (v.version !== BRIDGE_VERSION) return { ok: false, error: 'bridge_version' };
      const sessions = sessionsOf(v.sessions);
      return sessions ? { ok: true, value: { bridge: BRIDGE, version: v.version, name: v.name, sessions } } : NOT_BRIDGE;
    },
    sessions: async () => withSessions(await ask('GET', '/v1/sessions'), () => ({})),
    fresh: async () => withSessions(await ask('POST', '/v1/new'), (v) => (typeof v.session === 'string' ? { session: v.session } : null)),
    prompt: async (session: string, text: string, offer: string[]) => withSessions(await ask('POST', '/v1/prompt', { session, text, offer }), (v) => (typeof v.next === 'number' ? { next: v.next } : null)),
    stop: async (session: string) => withSessions(await ask('POST', '/v1/stop', { session }), () => ({})),
    close: async (session: string) => withSessions(await ask('POST', '/v1/close', { session }), () => ({})),
    async events(session: string, from: number, wait: boolean): Promise<Result<Events>> {
      const answer = await ask('GET', `/v1/events?${named(session)}&from=${from}${wait ? '&wait=1' : ''}`, undefined, wait ? WAITING_MS : QUICK_MS);
      return withSessions(answer, (v) => (Array.isArray(v.events) && typeof v.first === 'number' && typeof v.next === 'number' ? { events: v.events as Events['events'], first: v.first, next: v.next, running: v.running === true } : null));
    },
    /** The calls that wait, when their version is not `version` any more, or after 15 s. */
    async calls(version: number, wait: boolean): Promise<Result<{ calls: Call[]; version: number }>> {
      const answer = await ask('GET', `/v1/calls?version=${version}${wait ? '&wait=1' : ''}`, undefined, wait ? WAITING_MS : QUICK_MS);
      if (!answer.ok) return answer;
      const calls = callsOf(answer.value.calls);
      return calls && typeof answer.value.version === 'number' ? { ok: true, value: { calls, version: answer.value.version } } : NOT_BRIDGE;
    },
    async result(id: string, result: CallResult): Promise<Result<null>> {
      const answer = await ask('POST', '/v1/result', { id, result });
      return answer.ok ? { ok: true, value: null } : answer;
    },
  };
}

export type Client = ReturnType<typeof createClient>;
