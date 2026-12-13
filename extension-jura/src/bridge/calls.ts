// The calls of Jura's tools that wait for the browser (architecture, section 5). Claude Code's MCP
// request is held until the browser brings the result. The browser asks for the waiting calls with
// the version it last saw, and is held until the version changes. With nobody asking for a minute,
// every waiting call is answered `browser_away` (JA-05.9).
import type { Call, CallResult } from '../shared/protocol';

type Waiting = { call: Call; added: number; resolve(result: CallResult): void };

export const AWAY_MS = 60_000;
/** A call nobody answered for this long ends: past the longest approval time, with room. */
export const CALL_MAX_MS = 70 * 60_000;
const WAIT_MS = 15_000;

export function createCalls(o: { newId(): string; now?(): number; awayMs?: number; maxMs?: number; waitMs?: number }) {
  const now = o.now ?? Date.now;
  const awayMs = o.awayMs ?? AWAY_MS;
  const maxMs = o.maxMs ?? CALL_MAX_MS;
  const waitMs = o.waitMs ?? WAIT_MS;
  let waiting: Waiting[] = [];
  let version = 1;
  let lastPoll = 0;
  let readers: (() => void)[] = [];

  const changed = () => {
    version += 1;
    const r = readers;
    readers = [];
    r.forEach((wake) => wake());
  };
  const end = (w: Waiting, result: CallResult) => {
    waiting = waiting.filter((x) => x !== w);
    w.resolve(result);
  };

  return {
    /** One more call; its result comes when the browser answers it, or it ends otherwise. */
    add(call: Omit<Call, 'id' | 'at'>): { id: string; result: Promise<CallResult> } {
      const id = o.newId();
      let resolve: (r: CallResult) => void = () => undefined;
      const result = new Promise<CallResult>((r) => (resolve = r));
      waiting.push({ call: { ...call, id, at: new Date(now()).toISOString() }, added: now(), resolve });
      changed();
      return { id, result };
    },

    list: (): Call[] => waiting.map((w) => w.call),

    /** The browser asks. With `wait` and nothing changed since `seen`, it is held up to 15 s. */
    async poll(seen: number, wait: boolean): Promise<{ calls: Call[]; version: number }> {
      lastPoll = now();
      if (wait && seen === version) {
        await new Promise<void>((resolve) => {
          const timer = setTimeout(resolve, waitMs);
          readers.push(() => {
            clearTimeout(timer);
            resolve();
          });
        });
        lastPoll = now();
      }
      return { calls: waiting.map((w) => w.call), version };
    },

    /** The browser's answer. False when the call does not wait (any more). */
    answer(id: string, result: CallResult): boolean {
      const w = waiting.find((x) => x.call.id === id);
      if (!w) return false;
      end(w, result);
      changed();
      return true;
    },

    /** Every call of a conversation ends with `result` (JA-03.5): its turn stopped, or it was closed. */
    drop(session: string | null, result: CallResult): void {
      const gone = waiting.filter((w) => session === null || w.call.session === session);
      if (gone.length === 0) return;
      gone.forEach((w) => end(w, result));
      changed();
    },

    /** Calls the browser has not asked for in a minute end `browser_away`; any call ends after 70 minutes. */
    sweep(): void {
      const t = now();
      const gone = waiting.filter((w) => t - Math.max(lastPoll, w.added) > awayMs || t - w.added > maxMs);
      for (const w of gone) end(w, t - w.added > maxMs ? { ok: false, error: 'expired', say: 'Nobody answered this call in time. It was not made.', note: 'expired' } : { ok: false, error: 'browser_away', say: 'Jura in the browser is closed, so Jira cannot be reached now. Tell the user to open Jura\'s side panel, then try again.', note: 'the browser was away' });
      if (gone.length) changed();
    },
  };
}

export type Calls = ReturnType<typeof createCalls>;
