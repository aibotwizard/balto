// The conversations the bridge keeps for the browser (JA-03, JA-04): in memory, while the bridge
// runs. Claude Code keeps its own record. One turn at a time in each: a prompt starts Claude Code,
// its lines become events, a reader asks for the events it has not seen. Each turn has its own
// token for the MCP endpoint and its own offer of tools; a call of a tool is queued for the browser.
import { aboutOf, operation } from '../shared/catalogue';
import { PROMPT_MAX, SESSIONS_MAX, type BridgeEvent, type CallResult, type EventBody, type Events, type SessionInfo } from '../shared/protocol';
import { CODE } from '../shared/steps';
import type { Calls } from './calls';
import type { Run } from './run';
import { createMapper } from './stream';

export type ConversationOptions = {
  run: Run;
  calls: Calls;
  /** The folder Claude Code works in. */
  cwd: string;
  /** The address of the bridge's MCP endpoint. */
  mcpUrl(): string;
  /** A new session id (a UUID), and a new run token. */
  newId(): string;
  newToken(): string;
  keep?: number;
  settleMs?: number;
  /** How long a tool call is held before Claude is told to call again (Claude Code gives up at 300 s). */
  holdMs?: number;
  now?(): Date;
  onTurn?(): void;
};

export const TITLE_MAX = 60;
const KEEP = 5000;
const SETTLE_MS = 40;
const STOPPED: CallResult = { ok: false, error: 'stopped', say: 'The user stopped this turn.', note: 'stopped' };
/** Claude Code aborts an MCP call after 300 seconds (spike S3, 13 December 2026): a call is held 4 minutes at most. */
export const HOLD_MS = 240_000;
const STILL_WAITING: CallResult = { ok: false, error: 'still_waiting', say: 'The user has not decided yet. Call this tool again with exactly the same arguments to keep waiting for the decision; nothing was done yet.', note: '' };

function titleOf(prompt: string): string {
  const line = prompt.trim().split('\n')[0]?.trim() ?? '';
  return line.length > TITLE_MAX ? `${line.slice(0, TITLE_MAX - 1)}…` : line;
}

/** A call held longer than `holdMs`: Claude was told to call again, and the same call goes on waiting. */
type Held = { result: Promise<CallResult> };
type Turn = { stop(): void; stopping: boolean; ended: boolean; token: string; offer: string[]; n: number; held: Map<string, Held> };

export function createConversation(o: ConversationOptions) {
  const keep = o.keep ?? KEEP;
  const settleMs = o.settleMs ?? SETTLE_MS;
  const holdMs = o.holdMs ?? HOLD_MS;
  const now = (): string => (o.now?.() ?? new Date()).toISOString();
  const id = o.newId();
  const startedAt = now();
  let lastAt = startedAt;
  let title = '';
  let events: BridgeEvent[] = [];
  let next = 0;
  let read = 0;
  /** The Claude Code session: the conversation's id, or a new one after a turn in which Claude never answered. */
  let session: string | null = null;
  let asked = false;
  let begun = false;
  let turns = 0;
  let turn: Turn | null = null;
  let waiters: (() => void)[] = [];

  const wake = () => {
    const waiting = waiters;
    waiters = [];
    waiting.forEach((w) => w());
  };

  function add(body: EventBody): void {
    lastAt = now();
    const last = events[events.length - 1];
    if (body.kind === 'text' && last?.kind === 'text' && last.n >= read) last.text += body.text;
    else {
      // JA-03.8: what starts and ends a turn, and each call, says when.
      const stamped: EventBody = body.kind === 'prompt' || body.kind === 'call' || body.kind === 'done' ? { ...body, at: lastAt } : body;
      events.push({ n: next, ...stamped });
      next += 1;
      if (events.length > keep) events = events.slice(events.length - keep);
    }
    wake();
  }

  const firstKept = (): number => events[0]?.n ?? next;
  const from = (n: number): Omit<Events, 'sessions'> => {
    const found = events.filter((e) => e.n >= n).map((e) => ({ ...e }));
    read = Math.max(read, next);
    return { events: found, first: firstKept(), next, running: turn !== null };
  };

  function stop(): void {
    if (!turn || turn.stopping) return;
    turn.stopping = true;
    turn.stop();
    // JA-03.5: the calls of the turn that wait end, and their approvals with them.
    o.calls.drop(id, STOPPED);
  }

  return {
    id,
    info: (): SessionInfo => ({ id, title, running: turn !== null, next, startedAt, lastAt }),
    state: () => ({ running: turn !== null, next, session }),
    /** The token and the offer of the turn that runs, or null. */
    current: (): { token: string; offer: string[] } | null => (turn && !turn.ended ? { token: turn.token, offer: turn.offer } : null),

    prompt(text: string, offer: string[]): 'ok' | 'busy' | 'empty' | 'too_long' {
      if (turn) return 'busy';
      if (!text.trim()) return 'empty';
      if (text.length > PROMPT_MAX) return 'too_long';
      session ??= asked ? o.newId() : id;
      if (!asked) title = titleOf(text);
      asked = true;
      turns += 1;
      const map = createMapper();
      const mine: Turn = { stop: () => undefined, stopping: false, ended: false, token: o.newToken(), offer: offer.filter((t) => operation(t) !== null), n: turns, held: new Map() };
      turn = mine;
      add({ kind: 'prompt', text });
      const end = (body: Extract<EventBody, { kind: 'done' }>) => {
        if (mine.ended) return;
        mine.ended = true;
        o.calls.drop(id, STOPPED);
        add(mine.stopping ? { kind: 'done', outcome: 'stopped', error: null } : body);
      };
      const started = o.run({
        prompt: text,
        session,
        resume: begun,
        cwd: o.cwd,
        mcp: { url: o.mcpUrl(), token: mine.token },
        onLine(line) {
          for (const body of map(line)) {
            if (body.kind === 'done') end(body);
            else if (!mine.ended) {
              begun = true;
              add(body);
            }
          }
        },
      });
      mine.stop = started.stop;
      void started.done.then(({ code, error }) => {
        end({ kind: 'done', outcome: 'failed', error: error ?? `Claude Code ended with code ${code ?? 'unknown'}.` });
        if (!begun) session = null;
        if (turn === mine) turn = null;
        wake();
        o.onTurn?.();
      });
      o.onTurn?.();
      return 'ok';
    },

    /**
     * Claude called one of Jura's tools: the call is queued for the browser, and said in the
     * conversation. Held longer than `holdMs`, Claude is told to call again; a call again with the
     * same tool and arguments in this turn joins the same waiting call, so you see one card.
     */
    async call(tool: string, args: unknown): Promise<CallResult> {
      const t = turn;
      if (!t || t.ended) return STOPPED;
      begun = true;
      const sig = `${tool} ${JSON.stringify(args)}`;
      let held = t.held.get(sig);
      if (!held) {
        const queued = o.calls.add({ session: id, turn: t.n, tool, args });
        add({ kind: 'call', id: queued.id, tool, about: aboutOf(tool, args) });
        held = {
          result: queued.result.then((result) => {
            add({ kind: 'outcome', id: queued.id, ok: result.ok, note: result.note, code: !result.ok && CODE.test(result.error) ? result.error : null });
            return result;
          }),
        };
        t.held.set(sig, held);
      }
      let timer: ReturnType<typeof setTimeout> | undefined;
      const later = new Promise<null>((resolve) => (timer = setTimeout(() => resolve(null), holdMs)));
      const result = await Promise.race([held.result, later]);
      clearTimeout(timer);
      if (result === null) return STILL_WAITING;
      t.held.delete(sig);
      return result;
    },

    stop,
    wake,

    async since(n: number, waitMs: number): Promise<Omit<Events, 'sessions'>> {
      if (next > n || waitMs <= 0 || firstKept() > n) return from(n);
      await new Promise<void>((resolve) => {
        const timer = setTimeout(resolve, waitMs);
        waiters.push(() => {
          clearTimeout(timer);
          setTimeout(resolve, settleMs);
        });
      });
      return from(n);
    },
  };
}

export type Conversation = ReturnType<typeof createConversation>;

/** The conversations (JA-04), `max` at most. */
export function createSessions(o: Omit<ConversationOptions, 'onTurn'> & { max?: number }) {
  const max = o.max ?? SESSIONS_MAX;
  let all: Conversation[] = [];
  const changed = () => all.forEach((c) => c.wake());
  const get = (id: string): Conversation | null => all.find((c) => c.id === id) ?? null;
  const list = (): SessionInfo[] =>
    all
      .map((c, at) => ({ info: c.info(), at }))
      .sort((a, b) => Number(b.info.running) - Number(a.info.running) || (a.info.lastAt < b.info.lastAt ? 1 : a.info.lastAt > b.info.lastAt ? -1 : b.at - a.at))
      .map(({ info }) => info);

  return {
    list,
    get,
    /** The conversation whose running turn holds this MCP token. */
    byToken: (token: string): Conversation | null => all.find((c) => c.current()?.token === token) ?? null,
    add(): string | null {
      if (all.length >= max) return null;
      const conversation = createConversation({ ...o, onTurn: changed });
      all.push(conversation);
      changed();
      return conversation.id;
    },
    close(id: string): boolean {
      const conversation = get(id);
      if (!conversation) return false;
      conversation.stop();
      all = all.filter((c) => c !== conversation);
      conversation.wake();
      changed();
      return true;
    },
    stopAll(): void {
      all.forEach((c) => c.stop());
    },
    async since(id: string, n: number, waitMs: number): Promise<Events | null> {
      const conversation = get(id);
      if (!conversation) return null;
      const events = await conversation.since(n, waitMs);
      return get(id) ? { ...events, sessions: list() } : null;
    },
  };
}

export type Sessions = ReturnType<typeof createSessions>;
