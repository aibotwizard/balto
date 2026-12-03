// The Claude tab's part of the service worker (claude-tab.md, section 4; UC-37). It keeps the
// connection, the address and the code's secret, and asks the bridge in VS Code. The views never
// hold the secret: they send these messages. It reads nothing from GitLab and writes nothing to
// it, and nothing of a conversation is kept in this browser: not its events, not the list of the
// conversations, not which one is shown.
import { createClient, type Client, type ClientError } from '../claude/client';
import { codeOf, parseCode, type OpenSession, type Project, type SessionInfo } from '../claude/protocol';
import type { ChromeApi } from './chrome';

/**
 * What the tab sends, with what it is answered in `data`. `session` is the id of a conversation, as
 * the list names it (UC-37 A8).
 */
export type ClaudeMessage =
  /** Answer: Link. */
  | { type: 'claude:state' }
  /** After Chrome was asked to allow the address, during the member's click. Answer: Link. */
  | { type: 'claude:connect'; code: string }
  /** Answer: Link. */
  | { type: 'claude:disconnect' }
  /** UC-37 A8. Answer: `{ sessions, open }`, where Claude is working first. */
  | { type: 'claude:sessions' }
  /** UC-37 A11: what a session open elsewhere said lately. Answer: Transcript. */
  | { type: 'claude:transcript'; session: string }
  /** UC-37 A11: the prompt continues the session open elsewhere `from`, as a copy in a conversation of its own. Answer: Prompted. */
  | { type: 'claude:copy'; from: string; text: string }
  /** Answer: Events, the list among them. */
  | { type: 'claude:events'; session: string; from: number; wait: boolean }
  /** `session: null`: there is no conversation yet, and this prompt starts one. Answer: Prompted. */
  | { type: 'claude:prompt'; session: string | null; text: string }
  /** Answer: null. */
  | { type: 'claude:stop'; session: string }
  /** UC-37 A4: one more conversation. Answer: Added. */
  | { type: 'claude:new' }
  /** Answer: null. */
  | { type: 'claude:open'; session: string }
  /** UC-37 A9. Answer: `{ sessions }`, without the one that was closed. */
  | { type: 'claude:close'; session: string };

/** The answer to `claude:new`: the id of the conversation that was added, and the list with it. */
export type Added = { session: string; sessions: SessionInfo[] };
/** The answer to `claude:prompt`: the conversation that took it, the number its next event gets, and the list. */
export type Prompted = { session: string; next: number; sessions: SessionInfo[] };

/** The connection as the tab shows it. `lost`: there is one, and VS Code does not answer, refuses the code, or runs a Balto that has to be updated. */
export type Link =
  | { state: 'none' }
  | { state: 'connected'; address: string; workspace: string; project: Project | null; sessions: SessionInfo[]; open: OpenSession[] }
  | { state: 'lost'; reason: ClientError; address: string; workspace: string };

/** `off`: the member has not turned the Claude tab on in Settings (UC-37 A10). */
export type ClaudeError = ClientError | 'not_connected' | 'not_a_code' | 'not_allowed' | 'off';
export type ClaudeAnswer = { ok: true; data: unknown } | { ok: false; error: ClaudeError };

export type ClaudeDeps = { chrome: ChromeApi; fetch: typeof fetch };

type Kept = { base: string; secret: string; workspace: string };

export const isClaudeMessage = (message: unknown): message is ClaudeMessage => typeof (message as { type?: unknown } | null)?.type === 'string' && (message as { type: string }).type.startsWith('claude:');

const addressOf = (base: string): string => base.replace(/^http:\/\//, '');

async function kept(chrome: ChromeApi): Promise<Kept | null> {
  const raw = (await chrome.storage.local.get('claude')).claude as Partial<Kept> | null | undefined;
  if (!raw || typeof raw.base !== 'string' || typeof raw.secret !== 'string') return null;
  // Whatever is in storage, a request only ever goes to this computer.
  const parsed = parseCode(codeOf(raw.base, raw.secret));
  return parsed && parsed.base === raw.base ? { base: raw.base, secret: raw.secret, workspace: typeof raw.workspace === 'string' ? raw.workspace : '' } : null;
}

/**
 * UC-37 A10: whether the member turned the Claude tab on in Settings. Off when nothing is stored.
 * Only this one value of the settings is looked at here.
 */
async function turnedOn(chrome: ChromeApi): Promise<boolean> {
  const settings = (await chrome.storage.local.get('settings')).settings as { claudeTab?: unknown } | null | undefined;
  return settings?.claudeTab === true;
}

/** Forgets the address and the code in this browser: "Disconnect", and turning the tab off in Settings. */
export async function forgetClaude(chrome: ChromeApi): Promise<void> {
  await chrome.storage.local.set({ claude: null });
}

const answer = <T>(result: { ok: true; value: T } | { ok: false; error: ClientError }): ClaudeAnswer => (result.ok ? { ok: true, data: result.value } : result);

export async function handleClaude(deps: ClaudeDeps, message: ClaudeMessage): Promise<ClaudeAnswer> {
  const { chrome } = deps;
  // UC-37 A10: while the tab is off, no message is answered and nothing is asked of this computer.
  if (!(await turnedOn(chrome))) return { ok: false, error: 'off' };
  if (message.type === 'claude:connect') {
    const parsed = parseCode(message.code);
    if (!parsed) return { ok: false, error: 'not_a_code' };
    if (!(await chrome.permissions.contains({ origins: [parsed.pattern] }))) return { ok: false, error: 'not_allowed' };
    const hello = await createClient({ base: parsed.base, secret: parsed.secret, fetch: deps.fetch }).hello();
    if (!hello.ok) return hello;
    await chrome.storage.local.set({ claude: { base: parsed.base, secret: parsed.secret, workspace: hello.value.workspace } satisfies Kept });
    return { ok: true, data: { state: 'connected', address: addressOf(parsed.base), workspace: hello.value.workspace, project: hello.value.project, sessions: hello.value.sessions, open: hello.value.open } satisfies Link };
  }
  if (message.type === 'claude:disconnect') {
    await forgetClaude(chrome);
    return { ok: true, data: { state: 'none' } satisfies Link };
  }
  const link = await kept(chrome);
  if (message.type === 'claude:state') {
    if (!link) return { ok: true, data: { state: 'none' } satisfies Link };
    const hello = await createClient({ ...link, fetch: deps.fetch }).hello();
    const address = addressOf(link.base);
    if (!hello.ok) return { ok: true, data: { state: 'lost', reason: hello.error, address, workspace: link.workspace } satisfies Link };
    return { ok: true, data: { state: 'connected', address, workspace: hello.value.workspace, project: hello.value.project, sessions: hello.value.sessions, open: hello.value.open } satisfies Link };
  }
  if (!link) return { ok: false, error: 'not_connected' };
  const client: Client = createClient({ ...link, fetch: deps.fetch });
  if (message.type === 'claude:sessions') return answer(await client.sessions());
  if (message.type === 'claude:new') return answer<Added>(await client.fresh());
  if (message.type === 'claude:copy') {
    // UC-37 A11: a copy of the session is added, and takes the prompt. The session itself is left as it is.
    if (typeof message.from !== 'string' || !message.from) return { ok: false, error: 'no_conversation' };
    const added = await client.copy(message.from);
    if (!added.ok) return added;
    const taken = await client.prompt(added.value.session, String(message.text));
    return taken.ok ? { ok: true, data: { session: added.value.session, ...taken.value } satisfies Prompted } : taken;
  }
  if (message.type === 'claude:prompt' && message.session === null) {
    // No conversation yet: the prompt starts one (UC-37 step 3).
    const added = await client.fresh();
    if (!added.ok) return added;
    const taken = await client.prompt(added.value.session, String(message.text));
    return taken.ok ? { ok: true, data: { session: added.value.session, ...taken.value } satisfies Prompted } : taken;
  }
  // Every other message names its conversation. What names none is not asked anywhere.
  const session: unknown = message.session;
  if (typeof session !== 'string' || !session) return { ok: false, error: 'no_conversation' };
  switch (message.type) {
    case 'claude:events':
      return answer(await client.events(session, Number.isInteger(message.from) && message.from >= 0 ? message.from : 0, message.wait === true));
    case 'claude:prompt': {
      const taken = await client.prompt(session, String(message.text));
      return taken.ok ? { ok: true, data: { session, ...taken.value } satisfies Prompted } : taken;
    }
    case 'claude:transcript':
      return answer(await client.transcript(session));
    case 'claude:stop':
      return answer(await client.stop(session));
    case 'claude:open':
      return answer(await client.open(session));
    case 'claude:close':
      return answer(await client.close(session));
    default:
      return { ok: false, error: 'not_found' };
  }
}
