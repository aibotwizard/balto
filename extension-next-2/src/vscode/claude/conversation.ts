// The conversations with Claude Code that Balto in VS Code keeps for Chrome (claude-tab.md, section 4).
// They are kept in memory, while the window is open: Balto writes none of them to its files. Claude
// Code keeps its own record, as it does for every conversation.
// One turn at a time in each conversation: a prompt starts Claude Code, its lines become events, a
// reader asks for the events it has not seen. So the side panel can be closed while Claude works
// (UC-37 A1). Several conversations are kept at once, and their turns may run at the same time
// (UC-37 A8). Only what was started here is kept here. A conversation may begin as a copy of a
// session open elsewhere (UC-37 A11): Claude Code copies that session into the conversation's own,
// and the session it was copied from is never written to.
import { SESSIONS_MAX, type BridgeEvent, type EventBody, type Events, type Project, type SessionInfo } from '../../claude/protocol';
import { createMapper } from './stream';

export { SESSIONS_MAX };

/**
 * Starts Claude Code for one turn. `done` resolves when it ended; it never rejects. With `copyOf`,
 * Claude Code begins `session` as a copy of that session, which it leaves as it is (UC-37 A11).
 */
export type Run = (options: { prompt: string; session: string; resume: boolean; copyOf?: string; cwd: string; onLine(line: string): void }) => { done: Promise<{ code: number | null; error: string | null }>; stop(): void };

/** A session open elsewhere that a conversation continues as a copy (UC-37 A11): its id, its folder and its title. */
export type CopyOf = { id: string; cwd: string; title: string };

export type ConversationOptions = {
  run: Run;
  /** The folder Claude Code works in. */
  cwd(): string;
  /** A new session id: a UUID. */
  newId(): string;
  /** How many events are kept. */
  keep?: number;
  /** How long a waiting reader is held back after the first new event, so that pieces arrive together. */
  settleMs?: number;
  /** The time now, for when a conversation was added and when something last happened in it. */
  now?(): Date;
  /** A turn started or ended: what the list says about this conversation changed. */
  onTurn?(): void;
  /** The project of a folder (UC-37 A11). */
  projectOf?(cwd: string): Promise<Project | null>;
  /** UC-37 A11: the conversation continues a session open elsewhere, as a copy, in that session's folder. */
  copyOf?: CopyOf;
};

export const PROMPT_MAX = 100_000;
/** A conversation is named by the first line of its first prompt, up to this many characters. */
export const TITLE_MAX = 60;
type Turn = { stop(): void; stopping: boolean; ended: boolean };

const KEEP = 5000;
const SETTLE_MS = 40;

function titleOf(prompt: string): string {
  const line = prompt.trim().split('\n')[0]?.trim() ?? '';
  return line.length > TITLE_MAX ? `${line.slice(0, TITLE_MAX - 1)}…` : line;
}

export function createConversation(o: ConversationOptions) {
  const keep = o.keep ?? KEEP;
  const settleMs = o.settleMs ?? SETTLE_MS;
  const now = (): string => (o.now?.() ?? new Date()).toISOString();
  /** What Chrome names the conversation by. It is also the session id Claude Code is given for it. */
  const id = o.newId();
  const startedAt = now();
  let lastAt = startedAt;
  let title = o.copyOf?.title ?? '';
  const cwdOf = (): string => o.copyOf?.cwd ?? o.cwd();
  let project: Project | null = null;
  /** The project is read again at each turn: the branch may have changed. */
  const readProject = () => void o.projectOf?.(cwdOf()).then((p) => void (project = p), () => undefined);
  readProject();
  let events: BridgeEvent[] = [];
  let next = 0;
  /** Up to where a reader has read: an event before it is never changed. */
  let read = 0;
  /** The session id Claude Code has, or is being given, for this conversation. Null before the first prompt. */
  let session: string | null = null;
  /** A prompt was taken before: `id` was given to Claude Code once, and is not given a second time. */
  let asked = false;
  /** Claude answered in this session, so Claude Code has it and it can be resumed. */
  let begun = false;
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
      events.push({ n: next, ...body });
      next += 1;
      if (events.length > keep) events = events.slice(events.length - keep);
    }
    wake();
  }

  const firstKept = (): number => events[0]?.n ?? next;
  const from = (n: number): Omit<Events, 'sessions' | 'open'> => {
    const found = events.filter((e) => e.n >= n).map((e) => ({ ...e }));
    read = Math.max(read, next);
    return { events: found, first: firstKept(), next, running: turn !== null };
  };

  function stop(): void {
    if (!turn || turn.stopping) return;
    turn.stopping = true;
    turn.stop();
  }

  return {
    id,
    state: () => ({ running: turn !== null, next, session }),
    /** The conversation as the list shows it (UC-37 A8). */
    info: (): SessionInfo => ({ id, title, running: turn !== null, next, startedAt, lastAt, project }),

    prompt(text: string): 'ok' | 'busy' | 'empty' | 'too_long' {
      if (turn) return 'busy';
      if (!text.trim()) return 'empty';
      if (text.length > PROMPT_MAX) return 'too_long';
      // The first prompt goes to Claude Code under the conversation's own id. After a turn in which
      // Claude never answered, Claude Code is given a new one; Chrome goes on naming the conversation by `id`.
      session ??= asked ? o.newId() : id;
      if (!asked && !o.copyOf) title = titleOf(text);
      asked = true;
      const cwd = cwdOf();
      readProject();
      const map = createMapper(cwd);
      const mine: Turn = { stop: () => undefined, stopping: false, ended: false };
      turn = mine;
      add({ kind: 'prompt', text });
      const end = (body: Extract<EventBody, { kind: 'done' }>) => {
        if (mine.ended) return;
        mine.ended = true;
        add(mine.stopping ? { kind: 'done', outcome: 'stopped', error: null } : body);
      };
      const started = o.run({
        prompt: text,
        session,
        resume: begun,
        // Until Claude answered, the conversation is not in Claude Code yet: it is begun as a copy again.
        ...(o.copyOf && !begun ? { copyOf: o.copyOf.id } : {}),
        cwd,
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
        // Claude never answered in this session: Claude Code may not have it, so the next prompt starts anew.
        if (!begun) session = null;
        if (turn === mine) turn = null;
        wake();
        o.onTurn?.();
      });
      o.onTurn?.();
      return 'ok';
    },

    stop,

    /** Lets a waiting reader go, with what there is: something it should know changed elsewhere. */
    wake,

    /** The events from `n` on. With nothing new, it waits up to `waitMs` for the next one. */
    async since(n: number, waitMs: number): Promise<Omit<Events, 'sessions' | 'open'>> {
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

export type SessionsOptions = Omit<ConversationOptions, 'onTurn'> & {
  /** How many conversations are kept at once. */
  max?: number;
};

/**
 * The conversations that were started from Balto's Claude tab (UC-37 A8), `max` at most. A
 * conversation started elsewhere, in a terminal or in the Claude Code extension, is not among them.
 */
export function createSessions(o: SessionsOptions) {
  const max = o.max ?? SESSIONS_MAX;
  /** In the order they were added. */
  let all: Conversation[] = [];

  /** The list changed, or what it says about one of them: every waiting reader is answered, with the list as it is now. */
  const changed = () => all.forEach((c) => c.wake());

  const get = (id: string): Conversation | null => all.find((c) => c.id === id) ?? null;

  /** Where Claude is working first, then the most recently active; of two that were active at the same time, the newer. */
  const list = (): SessionInfo[] =>
    all
      .map((c, at) => ({ info: c.info(), at }))
      .sort((a, b) => Number(b.info.running) - Number(a.info.running) || (a.info.lastAt < b.info.lastAt ? 1 : a.info.lastAt > b.info.lastAt ? -1 : b.at - a.at))
      .map(({ info }) => info);

  return {
    list,
    get,

    /** The Claude Code sessions the conversations have, or are given: they are not listed as open elsewhere. */
    claudeSessions: (): Set<string> => new Set(all.map((c) => c.state().session ?? c.id)),

    /** UC-37 A4: one more conversation, with its id; with `copyOf`, one that continues a session open elsewhere (UC-37 A11). Null when there are `max` already (UC-37 E6). */
    add(copyOf?: CopyOf): string | null {
      if (all.length >= max) return null;
      const conversation = createConversation({ ...o, onTurn: changed, ...(copyOf ? { copyOf } : {}) });
      all.push(conversation);
      changed();
      return conversation.id;
    },

    /** UC-37 A9: forgets one conversation. A turn that runs in it is stopped first. False when there is no such conversation. */
    close(id: string): boolean {
      const conversation = get(id);
      if (!conversation) return false;
      conversation.stop();
      all = all.filter((c) => c !== conversation);
      // Whoever reads the one that is gone is answered too, and finds it gone.
      conversation.wake();
      changed();
      return true;
    },

    /** The sharing ends: every turn is stopped. The conversations are kept. */
    stopAll(): void {
      all.forEach((c) => c.stop());
    },

    /** The events of one conversation from `n` on, with the list. Null when there is no such conversation, or when it was closed while the reader waited. */
    async since(id: string, n: number, waitMs: number): Promise<Omit<Events, 'open'> | null> {
      const conversation = get(id);
      if (!conversation) return null;
      const events = await conversation.since(n, waitMs);
      return get(id) ? { ...events, sessions: list() } : null;
    },
  };
}

export type Sessions = ReturnType<typeof createSessions>;
