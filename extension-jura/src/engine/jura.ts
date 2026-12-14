// What the service worker does for the extension's pages (architecture, section 3). Every message
// comes from a page of the extension (index.ts checks that). The views never hold the code's secret,
// a call's arguments or a request: they send these messages and draw what is answered.
import { KEY, PROJECT, operation } from '../shared/catalogue';
import { parseCode, type Call, type SessionInfo } from '../shared/protocol';
import { hasScope, modeOf, normalise, offer, type ConversationMode, type Policy } from '../policy/policy';
import { createPort, type JiraCall } from '../jira/port';
import * as setup from '../jira/setup';
import type { Preview } from '../jira/ops';
import type { ChromeApi } from './chrome';
import { createClient, type ClientError } from './client';
import { contextOf, jiraPage, projectOf, type Seen } from './context';
import { closed, decide, run, type Answered, type Pending } from './gate';
import type { LogLine } from './log';
import { createStore, HEALTHS, modeIn, normaliseSettings, type Health, type Jira, type KeptPrompt, type Settings, type Store } from './store';

export type JuraMessage =
  | { type: 'jura:state' }
  | { type: 'jura:jira:check'; base: string; project?: string | null; board?: number | null }
  | { type: 'jura:jira:lists' }
  | { type: 'jura:jira:forget' }
  | { type: 'jura:policy:set'; policy: unknown }
  | { type: 'jura:connect'; code: string }
  | { type: 'jura:disconnect' }
  | { type: 'jura:new' }
  | { type: 'jura:close'; session: string }
  | { type: 'jura:stop'; session: string }
  | { type: 'jura:events'; session: string; from: number; wait: boolean }
  | { type: 'jura:prompt'; session: string | null; text: string; mode: ConversationMode; chips?: { issue?: string | null; board?: number | null } }
  | { type: 'jura:mode'; session: string; mode: ConversationMode }
  | { type: 'jura:pump' }
  | { type: 'jura:approve'; id: string; all?: boolean; trust?: boolean }
  | { type: 'jura:deny'; id: string; reason?: string }
  | { type: 'jura:log' }
  | { type: 'jura:log:clear' }
  | { type: 'jura:prompts:set'; prompts: unknown }
  | { type: 'jura:settings:set'; settings: unknown }
  | { type: 'jura:context' }
  | { type: 'jura:forget' };

export type Answer = { ok: true; data: unknown } | { ok: false; error: string; say?: string };
export type Deps = { chrome: ChromeApi; fetch: typeof fetch; now(): Date; serial<T>(work: () => Promise<T>): Promise<T> };

/** The connection as the views show it. */
export type Link = { state: 'none' } | { state: 'connected'; address: string; name: string; sessions: SessionInfo[] } | { state: 'lost'; reason: ClientError; address: string; name: string };
/** A waiting approval as the views show it: its card, never its arguments (JA-08.3). */
export type PendingView = { id: string; session: string; tool: string; words: string; preview: Preview | null; at: string; expires: string; reason: 'ask' | 'cap'; askOnly: boolean };
/** `trusted`: the operations you stopped being asked about, by conversation. `health`: how Jira last answered. */
export type State = { jira: Jira | null; policy: Policy; link: Link; pending: PendingView[]; modes: Record<string, ConversationMode>; trusted: Record<string, string[]>; health: Health; prompts: KeptPrompt[]; settings: Settings };

export const isJuraMessage = (m: unknown): m is JuraMessage => typeof (m as { type?: unknown } | null)?.type === 'string' && (m as { type: string }).type.startsWith('jura:');

const KEY_RE = new RegExp(KEY);
const PROJECT_RE = new RegExp(PROJECT);
const view = (p: Pending): PendingView => ({ id: p.id, session: p.session, tool: p.tool, words: p.words, preview: p.preview, at: p.at, expires: p.expires, reason: p.reason, askOnly: p.askOnly });
const addressOf = (base: string): string => base.replace(/^https?:\/\//, '');
const fail = (error: string, say?: string): Answer => ({ ok: false, error, ...(say ? { say } : {}) });
const ok = (data: unknown): Answer => ({ ok: true, data });

/** JA-01.1: the Jira address as kept, or null when it is not one. */
export function jiraBase(input: string): string | null {
  let u: URL;
  try {
    u = new URL(input.trim());
  } catch {
    return null;
  }
  if ((u.protocol !== 'https:' && u.protocol !== 'http:') || u.username || u.password || u.search || u.hash) return null;
  const path = u.pathname.replace(/\/+$/, '');
  if (!/^(\/[A-Za-z0-9._~-]+)*$/.test(path) || path.split('/').length > 3) return null;
  return `${u.origin}${path}`;
}

export function createJura(deps: Deps) {
  const store: Store = createStore(deps.chrome);
  const client = async () => {
    const link = await store.link();
    return link ? { link, client: createClient({ base: link.base, secret: link.secret, fetch: deps.fetch }) } : null;
  };
  const portFor = async (jira: Jira): Promise<JiraCall> => {
    const settings = await store.settings();
    const scripting = deps.chrome.scripting;
    return createPort({ base: jira.base, fetch: deps.fetch, viaTab: settings.viaTab, ...(scripting ? { tabs: { query: (q) => deps.chrome.tabs.query(q), executeScript: (i) => scripting.executeScript(i) } } : {}) });
  };

  async function linkState(): Promise<Link> {
    const c = await client();
    if (!c) return { state: 'none' };
    const hello = await c.client.hello();
    const address = addressOf(c.link.base);
    return hello.ok ? { state: 'connected', address, name: hello.value.name, sessions: hello.value.sessions } : { state: 'lost', reason: hello.error, address, name: c.link.name };
  }

  /** JA-02.7: Jira answered, or did not: the chain's first link. A refusal by the gate says nothing about Jira. */
  async function noteHealth(seen: string | null): Promise<void> {
    const next = HEALTHS.find((h) => h !== 'unknown' && h === seen);
    if (next && next !== (await store.health())) await store.setHealth(next);
  }

  /** Answers the bridge, and keeps the log line and the turn's count of changes. */
  async function answer(c: NonNullable<Awaited<ReturnType<typeof client>>>['client'], call: Pick<Call, 'id' | 'session'>, a: Answered, lines: LogLine[], writes: Record<string, number>): Promise<void> {
    await c.result(call.id, a.result);
    await noteHealth(a.line.tool === 'scope' ? null : a.result.ok || a.result.error === 'jira_refused' ? 'ok' : a.result.error);
    lines.push(a.line);
    if (a.changed) writes[call.session] = (writes[call.session] ?? 0) + 1;
  }

  /**
   * The pump's second half (architecture, section 5), in the serial line: every call not seen before
   * goes to the gate; approvals past their time expire; those whose call no longer waits are withdrawn.
   */
  async function process(calls: Call[], version: number): Promise<Answer> {
    const c = await client();
    const jira = await store.jira();
    if (!c) return fail('not_connected');
    const [seen, policy, modes, trusted, writes] = await Promise.all([store.seen(), store.policy(), store.modes(), store.trusted(), store.writes()]);
    let pending = await store.pending();
    const lines: LogLine[] = [];
    const ids = new Set(seen.ids);
    const now = deps.now();
    const jiraCall: JiraCall = jira ? await portFor(jira) : async () => ({ ok: false, error: 'unreachable', say: 'Jura has no Jira address yet.' });
    let changed = false;
    for (const call of calls) {
      if (ids.has(call.id)) continue;
      ids.add(call.id);
      changed = true;
      // Seen before deciding: a call is never decided twice.
      await store.setSeen([...ids], version);
      const decision = await decide({ call, policy, mode: modeIn(modes, call.session), trusted: trusted[call.session] ?? [], writes: writes[call.session] ?? 0, jira: jiraCall, now });
      if (decision.kind === 'wait') pending = [...pending, decision.pending];
      else await answer(c.client, call, decision, lines, writes);
    }
    const waiting = new Set(calls.map((call) => call.id));
    const kept: Pending[] = [];
    for (const p of pending) {
      if (!waiting.has(p.id)) {
        // JA-03.5: its turn was stopped, or the conversation closed: the card goes.
        lines.push({ ...closed(p, 'expired', now).line, outcome: 'withdrawn', error: null, by: 'gate' });
        changed = true;
      } else if (new Date(p.expires) <= now) {
        await answer(c.client, p, closed(p, 'expired', now), lines, writes);
        changed = true;
      } else kept.push(p);
    }
    await Promise.all([store.setSeen([...ids], version), store.setPending(kept), store.setWrites(writes), store.addLog(lines)]);
    return ok({ pending: kept.map(view), changed });
  }

  /** JA-08.3, JA-08.4: you approved one call, or all of the same operation in its conversation. */
  async function approve(id: string, all: boolean, trust: boolean): Promise<Answer> {
    const c = await client();
    const jira = await store.jira();
    if (!c || !jira) return fail('not_connected');
    const pending = await store.pending();
    const first = pending.find((p) => p.id === id);
    if (!first) return fail('no_approval', 'This call does not wait any more.');
    const chosen = all && !first.askOnly ? pending.filter((p) => p.session === first.session && p.tool === first.tool) : [first];
    const still = await c.client.calls(0, false);
    const waiting = new Set(still.ok ? still.value.calls.map((call) => call.id) : []);
    const [policy, modes, trusted, writes] = await Promise.all([store.policy(), store.modes(), store.trusted(), store.writes()]);
    if (trust && !first.askOnly) trusted[first.session] = [...new Set([...(trusted[first.session] ?? []), first.tool])];
    const lines: LogLine[] = [];
    const jiraCall = await portFor(jira);
    const now = deps.now();
    for (const p of chosen) {
      // Withdrawn meanwhile: nothing is sent to Jira for a call nobody waits for.
      if (!waiting.has(p.id)) continue;
      const op = operation(p.tool);
      // JA-06.6: the policy as it is now. Turned off, or the conversation back in Plan: refused.
      const off = modeOf(policy, p.tool) === 'off';
      const plan = op !== null && op.group !== 'read' && modeIn(modes, p.session) === 'plan';
      const call = { id: p.id, session: p.session };
      if (off || plan) {
        const error = off ? 'off' : 'plan_mode';
        await answer(c.client, call, { kind: 'answer', result: { ok: false, error, say: off ? 'The user turned this tool off before approving.' : 'The conversation went back to Plan before the user approved.', note: off ? 'not allowed: turned off' : 'not allowed: Plan' }, line: { ...closed(p, 'denied', now).line, by: 'gate', outcome: 'refused', error }, changed: false }, lines, writes);
        continue;
      }
      const done = await run({ call: { id: p.id, session: p.session, turn: 0, tool: p.tool, args: p.args, at: p.at }, policy, jira: jiraCall, now }, p.tool, p.args as Record<string, unknown>, p.state, 'you');
      await answer(c.client, call, done, lines, writes);
    }
    const left = (await store.pending()).filter((p) => !chosen.some((x) => x.id === p.id));
    await Promise.all([store.setPending(left), store.setTrusted(trusted), store.setWrites(writes), store.addLog(lines)]);
    return ok({ pending: left.map(view) });
  }

  async function deny(id: string, reason: string): Promise<Answer> {
    const c = await client();
    if (!c) return fail('not_connected');
    const pending = await store.pending();
    const p = pending.find((x) => x.id === id);
    if (!p) return fail('no_approval', 'This call does not wait any more.');
    const lines: LogLine[] = [];
    const writes = await store.writes();
    await answer(c.client, p, closed(p, 'denied', deps.now(), reason.trim().slice(0, 500)), lines, writes);
    const left = pending.filter((x) => x.id !== id);
    await Promise.all([store.setPending(left), store.addLog(lines)]);
    return ok({ pending: left.map(view) });
  }

  async function handle(message: JuraMessage): Promise<Answer> {
    const m = message as JuraMessage & Record<string, unknown>;
    switch (message.type) {
      case 'jura:state': {
        const [jira, policy, link, pending, modes, trusted, health, prompts, settings] = await Promise.all([store.jira(), store.policy(), linkState(), store.pending(), store.modes(), store.trusted(), store.health(), store.prompts(), store.settings()]);
        return ok({ jira, policy, link, pending: pending.map(view), modes, trusted, health, prompts, settings } satisfies State);
      }

      // ------------------------------------------------------------ Jira (JA-01)
      case 'jura:jira:check':
        return deps.serial(async () => {
          const base = jiraBase(String(m.base ?? ''));
          if (!base) return fail('not_an_address', 'Type the address of your Jira, such as https://example.com/jira.');
          const origin = new URL(base).origin;
          if (!(await deps.chrome.permissions.contains({ origins: [`${origin}/*`] }))) return fail('not_allowed', 'Chrome was not allowed to reach this address.');
          const before = await store.jira();
          const port = await portFor({ base, user: { name: '', displayName: '' } });
          const me = await setup.myself(port);
          await noteHealth(me.ok ? 'ok' : me.error);
          if (!me.ok) return fail(me.error, me.say);
          if (before && before.base !== base) await forgetJira();
          await store.setJira({ base, user: me.value });
          const projects = await setup.projects(port);
          const listed = projects.ok ? projects.value : [];
          const policy = await store.policy();
          // JA-01.7: the project the open tab named, or its board's, when Jira lists it and none is chosen.
          let project: string | null = null;
          if (!hasScope(policy)) {
            let key = typeof m.project === 'string' && PROJECT_RE.test(m.project) ? m.project : null;
            if (!key && typeof m.board === 'number' && Number.isInteger(m.board) && m.board > 0) {
              const boards = await setup.boards(port);
              key = (boards.ok ? boards.value.find((b) => b.id === m.board)?.project : null) ?? null;
            }
            if (key && listed.some((p) => p.key === key)) {
              project = key;
              await store.setPolicy({ ...policy, projects: [key] });
            }
          }
          return ok({ jira: { base, user: me.value }, projects: listed, project });
        });
      case 'jura:jira:lists': {
        const jira = await store.jira();
        if (!jira) return fail('no_jira');
        const port = await portFor(jira);
        const [projects, boards, fields] = await Promise.all([setup.projects(port), setup.boards(port), setup.customFields(port)]);
        await noteHealth(projects.ok ? 'ok' : projects.error);
        if (!projects.ok) return fail(projects.error, projects.say);
        return ok({ projects: projects.value, boards: boards.ok ? boards.value : [], fields: fields.ok ? fields.value : [] });
      }
      case 'jura:jira:forget':
        return deps.serial(async () => {
          await forgetJira();
          await store.setJira(null);
          return ok(null);
        });

      // ------------------------------------------------------------ the policy (JA-06)
      case 'jura:policy:set':
        return deps.serial(async () => {
          const policy = normalise(m.policy);
          await store.setPolicy(policy);
          return ok(policy);
        });

      // ------------------------------------------------------------ the bridge (JA-02)
      case 'jura:connect':
        return deps.serial(async () => {
          const parsed = parseCode(String(m.code ?? ''));
          if (!parsed) return fail('not_a_code');
          if (!(await deps.chrome.permissions.contains({ origins: [parsed.pattern] }))) return fail('not_allowed_local');
          const hello = await createClient({ base: parsed.base, secret: parsed.secret, fetch: deps.fetch }).hello();
          if (!hello.ok) return fail(hello.error);
          await store.setLink({ base: parsed.base, secret: parsed.secret, name: hello.value.name });
          return ok({ state: 'connected', address: addressOf(parsed.base), name: hello.value.name, sessions: hello.value.sessions } satisfies Link);
        });
      case 'jura:disconnect':
        return deps.serial(async () => {
          await store.setLink(null);
          await Promise.all([store.setPending([]), store.setSeen([], 0)]);
          return ok({ state: 'none' } satisfies Link);
        });
      case 'jura:context': {
        const jira = await store.jira();
        const [tab] = await deps.chrome.tabs.query({ active: true, lastFocusedWindow: true }).catch(() => []);
        // JA-01.6: with no Jira set up, the tab may show one. Its address is kept only after the check.
        if (!jira) {
          const page = jiraPage(tab?.url);
          return ok({ issue: null, board: null, project: null, found: page && jiraBase(page.base) === page.base ? page : null } satisfies Seen);
        }
        return ok({ ...contextOf(tab?.url, jira.base), project: projectOf(tab?.url, jira.base), found: null } satisfies Seen);
      }
      case 'jura:log':
        return ok({ lines: await store.log() });
      case 'jura:log:clear':
        return deps.serial(async () => {
          await store.clearLog();
          return ok(null);
        });
      case 'jura:prompts:set':
        return deps.serial(async () => {
          const list = Array.isArray(m.prompts) ? m.prompts : [];
          const prompts = list.filter((p): p is KeptPrompt => typeof p === 'object' && p !== null && typeof (p as KeptPrompt).id === 'string' && typeof (p as KeptPrompt).name === 'string' && typeof (p as KeptPrompt).text === 'string').slice(0, 100);
          await store.setPrompts(prompts.map((p) => ({ id: p.id.slice(0, 60), name: p.name.slice(0, 120), text: p.text.slice(0, 20_000) })));
          return ok(await store.prompts());
        });
      case 'jura:settings:set':
        return deps.serial(async () => {
          const settings: Settings = normaliseSettings(m.settings);
          await store.setSettings(settings);
          return ok(settings);
        });
      case 'jura:forget':
        return deps.serial(async () => {
          await Promise.all([deps.chrome.storage.local.clear(), deps.chrome.storage.session.clear()]);
          return ok(null);
        });
      default:
        break;
    }

    // ------------------------------------------------------------ what needs the bridge
    const c = await client();
    if (!c) return fail('not_connected');
    const answerOf = <T>(r: { ok: true; value: T } | { ok: false; error: ClientError }): Answer => (r.ok ? ok(r.value) : fail(r.error));
    switch (message.type) {
      case 'jura:new':
        return answerOf(await c.client.fresh());
      case 'jura:close':
        return answerOf(await c.client.close(String(m.session)));
      case 'jura:stop':
        return answerOf(await c.client.stop(String(m.session)));
      case 'jura:events':
        return answerOf(await c.client.events(String(m.session), Number.isInteger(m.from) && (m.from as number) >= 0 ? (m.from as number) : 0, m.wait === true));
      case 'jura:mode':
        return deps.serial(async () => {
          const modes = await store.modes();
          modes[String(m.session)] = m.mode === 'act' ? 'act' : 'plan';
          await store.setModes(modes);
          return ok(modes);
        });
      case 'jura:prompt': {
        const policy = await store.policy();
        // JA-01.4: with nothing in scope, nothing is sent.
        if (!hasScope(policy)) return fail('no_scope', 'Choose a project under Access first.');
        const mode: ConversationMode = m.mode === 'act' ? 'act' : 'plan';
        let session = typeof m.session === 'string' && m.session ? m.session : null;
        if (!session) {
          const added = await c.client.fresh();
          if (!added.ok) return fail(added.error);
          session = added.value.session;
        }
        const id = session;
        await deps.serial(async () => {
          const [modes, writes] = await Promise.all([store.modes(), store.writes()]);
          modes[id] = mode;
          // JA-06.7: the count of changes starts again with each turn.
          writes[id] = 0;
          await Promise.all([store.setModes(modes), store.setWrites(writes)]);
        });
        const taken = await c.client.prompt(id, withChips(String(m.text ?? ''), message.type === 'jura:prompt' ? message.chips : undefined), offer(policy, mode));
        return taken.ok ? ok({ session: id, ...taken.value }) : fail(taken.error);
      }
      case 'jura:pump': {
        const { version } = await store.seen();
        const got = await c.client.calls(version, true);
        if (!got.ok) return fail(got.error);
        return deps.serial(() => process(got.value.calls, got.value.version));
      }
      case 'jura:approve':
        return deps.serial(() => approve(String(m.id), m.all === true, m.trust === true));
      case 'jura:deny':
        return deps.serial(() => deny(String(m.id), typeof m.reason === 'string' ? m.reason : ''));
      default:
        return fail('not_found');
    }
  }

  /** JA-01.5: another Jira: what was set for the one before goes. */
  async function forgetJira(): Promise<void> {
    const policy = await store.policy();
    await store.setPolicy({ ...policy, projects: [], boards: [], fields: [] });
    // What was turned down named boards and projects of the Jira that is left (JA-10.6).
    await store.setSettings({ ...(await store.settings()), quiet: [] });
    await store.clearLog();
  }

  return { handle };
}

/** JA-10.2: a chip adds only the key or the board's id, as a line Claude can read. */
export function withChips(text: string, chips?: { issue?: string | null; board?: number | null }): string {
  const parts: string[] = [];
  if (chips?.issue && KEY_RE.test(chips.issue)) parts.push(`issue ${chips.issue}`);
  if (chips?.board && Number.isInteger(chips.board) && chips.board > 0) parts.push(`board ${chips.board}`);
  return parts.length ? `${text}\n\n(Open in the browser: ${parts.join(', ')}.)` : text;
}
