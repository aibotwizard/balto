// What the service worker keeps, and where (architecture, section 7). Nothing is kept in memory
// between messages (JR-13): every handler reads what it needs here.
import { DEFAULT_POLICY, normalise, type ConversationMode, type Policy } from '../policy/policy';
import { normaliseQuiet } from '../policy/suggest';
import type { Pending } from './gate';
import type { ChromeApi } from './chrome';
import { appended, type LogLine } from './log';

export type Jira = { base: string; user: { name: string; displayName: string } };
export type Link = { base: string; secret: string; name: string };
export type KeptPrompt = { id: string; name: string; text: string };
/** `quiet`: the suggestions you turned down, as `board:3` or `project:OPS` (JA-10.6). */
export type Settings = { theme: 'system' | 'light' | 'dark'; viaTab: boolean; quiet: string[] };

export const DEFAULT_SETTINGS: Settings = { theme: 'system', viaTab: false, quiet: [] };

/** How Jira last answered: the chain's first link (JA-02.7). */
export type Health = 'unknown' | 'ok' | 'not_signed_in' | 'unreachable' | 'no_jira_tab';
export const HEALTHS: readonly Health[] = ['unknown', 'ok', 'not_signed_in', 'unreachable', 'no_jira_tab'];

/** Settings as they may be stored or sent, made safe. */
export function normaliseSettings(raw: unknown): Settings {
  const s = (typeof raw === 'object' && raw !== null && !Array.isArray(raw) ? raw : {}) as Record<string, unknown>;
  return { theme: s.theme === 'light' || s.theme === 'dark' ? s.theme : 'system', viaTab: s.viaTab === true, quiet: normaliseQuiet(s.quiet) };
}

/** JA-11.3: the prompts there at first. */
export const FIRST_PROMPTS: KeptPrompt[] = [
  { id: 'triage', name: 'Triage: bugs without a component', text: 'Find the open bugs in scope that have no component. For each, propose a component from the ones the project has, with one line of reason. Do not change anything yet.' },
  { id: 'sprint', name: 'Sprint summary of {board}', text: 'Summarise the active sprint of board {board}: what is done, what is in progress, what is at risk and why. Keep it short.' },
  { id: 'duplicates', name: 'Find duplicates of {issue}', text: 'Find issues in scope that could be duplicates of {issue}. For each, say why in one line. Do not link anything yet.' },
];

const obj = (v: unknown): Record<string, unknown> => (typeof v === 'object' && v !== null && !Array.isArray(v) ? (v as Record<string, unknown>) : {});

export function createStore(chrome: ChromeApi) {
  const local = chrome.storage.local;
  const session = chrome.storage.session;
  return {
    async jira(): Promise<Jira | null> {
      const j = obj((await local.get('jira')).jira);
      const user = obj(j.user);
      return typeof j.base === 'string' && typeof user.name === 'string' ? { base: j.base, user: { name: user.name, displayName: typeof user.displayName === 'string' ? user.displayName : user.name } } : null;
    },
    setJira: (jira: Jira | null) => local.set({ jira }),
    async policy(): Promise<Policy> {
      // JA-06.2: nothing stored yet is Read only, not everything off.
      return normalise((await local.get('policy')).policy ?? DEFAULT_POLICY);
    },
    setPolicy: (policy: Policy) => local.set({ policy: normalise(policy) }),
    async link(): Promise<Link | null> {
      const l = obj((await local.get('link')).link);
      return typeof l.base === 'string' && typeof l.secret === 'string' ? { base: l.base, secret: l.secret, name: typeof l.name === 'string' ? l.name : '' } : null;
    },
    setLink: (link: Link | null) => local.set({ link }),
    async log(): Promise<LogLine[]> {
      return appended((await local.get('log')).log, []);
    },
    async addLog(lines: LogLine[]): Promise<void> {
      if (lines.length) await local.set({ log: appended((await local.get('log')).log, lines) });
    },
    clearLog: () => local.set({ log: [] }),
    async prompts(): Promise<KeptPrompt[]> {
      const p = (await local.get('prompts')).prompts;
      if (!Array.isArray(p)) return FIRST_PROMPTS;
      return p.map(obj).filter((k) => typeof k.id === 'string' && typeof k.name === 'string' && typeof k.text === 'string').map((k) => ({ id: k.id as string, name: (k.name as string).slice(0, 120), text: (k.text as string).slice(0, 20_000) }));
    },
    setPrompts: (prompts: KeptPrompt[]) => local.set({ prompts }),
    async settings(): Promise<Settings> {
      return normaliseSettings((await local.get('settings')).settings);
    },
    setSettings: (settings: Settings) => local.set({ settings }),

    // ------------------------------------------------------------ session: gone with the browser
    async pending(): Promise<Pending[]> {
      const p = (await session.get('pending')).pending;
      return Array.isArray(p) ? (p as Pending[]) : [];
    },
    setPending: (pending: Pending[]) => session.set({ pending }),
    async seen(): Promise<{ ids: string[]; version: number }> {
      const got = await session.get(['seen', 'version']);
      return { ids: Array.isArray(got.seen) ? (got.seen as string[]) : [], version: typeof got.version === 'number' ? got.version : 0 };
    },
    setSeen: (ids: string[], version: number) => session.set({ seen: ids.slice(-500), version }),
    /** JA-09.3: each conversation's mode; one not set yet is in Plan (JA-09.1). */
    async modes(): Promise<Record<string, ConversationMode>> {
      return obj((await session.get('modes')).modes) as Record<string, ConversationMode>;
    },
    setModes: (modes: Record<string, ConversationMode>) => session.set({ modes }),
    /** JA-08.4: the operations you stopped being asked about, by conversation. */
    async trusted(): Promise<Record<string, string[]>> {
      return obj((await session.get('trusted')).trusted) as Record<string, string[]>;
    },
    setTrusted: (trusted: Record<string, string[]>) => session.set({ trusted }),
    /** JA-06.7: the changes made in the turn that runs, by conversation. */
    async writes(): Promise<Record<string, number>> {
      return obj((await session.get('writes')).writes) as Record<string, number>;
    },
    setWrites: (writes: Record<string, number>) => session.set({ writes }),
    /** JA-02.7: how Jira last answered a call or a check. */
    async health(): Promise<Health> {
      const h = (await session.get('health')).health;
      return HEALTHS.includes(h as Health) ? (h as Health) : 'unknown';
    },
    setHealth: (health: Health) => session.set({ health }),
  };
}

export type Store = ReturnType<typeof createStore>;
export const modeIn = (modes: Record<string, ConversationMode>, session: string): ConversationMode => (modes[session] === 'act' ? 'act' : 'plan');
