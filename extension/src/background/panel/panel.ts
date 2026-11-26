// What the background answers the Balto panel on an MR's GitLab page (X3, UC-25). The panel is a
// content script: it never holds the token and never calls Balto. It asks here, and gets back
// what the API returned for the page it is on. Which page that is comes from Chrome (the
// sender's address), never from the message. Nothing here decides anything about an MR.
import type { MessageSender, StorageArea } from '../../chrome.js';
import { gitlabPageOf } from '../../content/readers/gitlab_url.js';
import type { Status } from '../status.js';
import type { BaltoClient, CallResult, PanelAction, PanelView, PlanInput } from '../sync/client.js';
import type { TokenStore } from '../token/token_store.js';

export type PanelMessage =
  | { type: 'panel' }
  | { type: 'panel_plan'; mode: PlanInput['mode']; people: string[] }
  | ({ type: 'panel_action' } & PanelAction)
  /** One of GitLab's own controls was clicked, or the reviewer was set: GitLab is read again (UC-24 A2). */
  | { type: 'panel_clicked' }
  | { type: 'panel_prefs'; collapsed?: boolean; side?: 'left' | 'right' };

/** How the panel is shown in this browser. `collapsed` is null until the member chose. */
export type PanelPrefs = { collapsed: boolean | null; side: 'left' | 'right' };

export type PanelState =
  /** Not an MR page of a tracked project on the team's GitLab: no panel at all. */
  | { kind: 'hidden' }
  /** `baltoUrl` is null while the member has not given Balto's address in the popup. */
  | { kind: 'not_connected'; baltoUrl: string | null; prefs: PanelPrefs }
  /** Balto has not seen this MR yet; the page's own read is on its way. */
  | { kind: 'unknown'; prefs: PanelPrefs }
  /** Balto cannot be reached and this browser holds nothing about the MR. */
  | { kind: 'unreachable'; prefs: PanelPrefs }
  | {
      kind: 'shown';
      view: PanelView;
      /** When Balto returned the view, and the time now: the panel says how old it is. */
      at: string;
      now: string;
      unreachable: boolean;
      readerOutOfDate: { gitlabVersion: string | null } | null;
      baltoUrl: string;
      gitlab: { base: string; projectPath: string; iid: number };
      prefs: PanelPrefs;
      /** The API's reason when it refused what the member just asked for. */
      refused?: string;
    };

export type PanelDeps = {
  /** The Balto server and the token for it; the panel's links point to that server (ROADMAP R13). */
  tokens: Pick<TokenStore, 'get' | 'server'>;
  status: { get(): Promise<Status> };
  client: Pick<BaltoClient, 'panel' | 'putReviewPlan' | 'panelAction'>;
  area: StorageArea;
  now: () => Date;
  /** The scheduler's read after a click. */
  clicked: (link: string) => Promise<boolean>;
};

const PREFS = 'balto.panel.prefs';
const LAST = 'balto.panel.last';
const KEEP_LAST = 20;
type Last = Record<string, { view: PanelView; at: string }>;

/** A content script of this extension, in a tab. The extension's own pages use the popup's messages. */
export function isPanelSender(sender: MessageSender, extensionId: string): boolean {
  return sender.id === extensionId && sender.tab !== undefined && typeof sender.url === 'string' && /^https?:\/\//.test(sender.url);
}

const MODES = ['sparring', 'pool', 'anyone'];
const ACTIONS = ['commit', 'hand_off', 'hand_back'];
const text = (value: unknown): value is string => typeof value === 'string' && value.length <= 255;

/** The panel's messages, and nothing else: there is none that approves, merges or carries a token. */
export function isPanelMessage(message: unknown): message is PanelMessage {
  if (!message || typeof message !== 'object') return false;
  const m = message as Record<string, unknown>;
  if (m.type === 'panel' || m.type === 'panel_clicked') return true;
  if (m.type === 'panel_plan') return MODES.includes(m.mode as string) && Array.isArray(m.people) && m.people.length <= 20 && m.people.every(text);
  if (m.type === 'panel_action') {
    return ACTIONS.includes(m.action as string) && (m.choice === undefined || text(m.choice)) && (m.to === undefined || m.to === null || text(m.to)) && (m.reason === undefined || m.reason === null || text(m.reason));
  }
  if (m.type === 'panel_prefs') return (m.collapsed === undefined || typeof m.collapsed === 'boolean') && (m.side === undefined || m.side === 'left' || m.side === 'right');
  return false;
}

export function createPanelService(deps: PanelDeps) {
  async function prefs(): Promise<PanelPrefs> {
    const stored = ((await deps.area.get(PREFS))[PREFS] ?? {}) as Partial<PanelPrefs>;
    return { collapsed: typeof stored.collapsed === 'boolean' ? stored.collapsed : null, side: stored.side === 'left' ? 'left' : 'right' };
  }

  async function last(): Promise<Last> {
    return ((await deps.area.get(LAST))[LAST] ?? {}) as Last;
  }

  async function remember(url: string, view: PanelView, at: string): Promise<void> {
    const kept = Object.entries({ ...(await last()), [url]: { view, at } }).sort(([, a], [, b]) => (a.at < b.at ? 1 : a.at > b.at ? -1 : 0)).slice(0, KEEP_LAST);
    await deps.area.set({ [LAST]: Object.fromEntries(kept) });
  }

  return {
    async handle(message: PanelMessage, pageUrl: string): Promise<PanelState | PanelPrefs> {
      if (message.type === 'panel_prefs') {
        const next = { ...(await prefs()), ...(message.collapsed === undefined ? {} : { collapsed: message.collapsed }), ...(message.side === undefined ? {} : { side: message.side }) };
        await deps.area.set({ [PREFS]: next });
        return next;
      }

      const status = await deps.status.get();
      const base = status.connection?.gitlabUrl;
      const page = base ? gitlabPageOf(base, pageUrl) : null;
      // The project as Balto spells it, so that the MR's address is the one Balto holds.
      const projectPath = page ? status.connection?.projectPaths.find((p) => p.toLowerCase() === page.projectPath.toLowerCase()) : undefined;
      if (!base || page?.kind !== 'merge_request' || projectPath === undefined) return { kind: 'hidden' };
      const shownAs = await prefs();
      const auth = await deps.tokens.get();
      const notConnected: PanelState = { kind: 'not_connected', baltoUrl: auth?.server ?? (await deps.tokens.server()), prefs: shownAs };
      if (!auth || status.problem?.kind === 'token_refused') return notConnected;

      const url = `${base}/${projectPath}/-/merge_requests/${page.iid}`;
      const frame = {
        kind: 'shown' as const,
        unreachable: false,
        readerOutOfDate: status.gitlab?.kind === 'reader_out_of_date' ? { gitlabVersion: status.gitlab.gitlabVersion } : null,
        baltoUrl: auth.server,
        gitlab: { base, projectPath, iid: page.iid },
        prefs: shownAs,
      };

      /** What Balto says now, or what stands in its way. */
      const show = async (answer: CallResult<PanelView> | null, refused?: string): Promise<PanelState> => {
        const result = answer ?? (await deps.client.panel(auth, url));
        const now = deps.now().toISOString();
        if (result.ok) {
          await remember(url, result.value, now);
          return { ...frame, view: result.value, at: now, now, ...(refused === undefined ? {} : { refused }) };
        }
        if (result.kind === 'token_refused') return notConnected;
        if (result.kind === 'refused') return { kind: 'unknown', prefs: shownAs };
        const known = (await last())[url];
        return known ? { ...frame, view: known.view, at: known.at, now, unreachable: true } : { kind: 'unreachable', prefs: shownAs };
      };
      /** After a write: the new view, with the API's reason when it refused. */
      const after = (result: CallResult<unknown>): Promise<PanelState> => show(null, !result.ok && result.kind === 'refused' ? result.message : undefined);

      if (message.type === 'panel_clicked') {
        await deps.clicked(pageUrl);
        return show(null);
      }
      if (message.type === 'panel_plan') {
        // What to save is the API's own offer: the ticket's plan, or a plan for this MR only.
        const current = await deps.client.panel(auth, url);
        const choice = current.ok ? current.value.planChoice : null;
        if (!choice) return show(current);
        const target = choice.scope === 'ticket' && choice.jiraKey !== null ? { jiraKey: choice.jiraKey } : { mergeRequestUrl: url };
        return after(await deps.client.putReviewPlan(auth, { projectPath: choice.projectPath, ...target, mode: message.mode, people: message.people }));
      }
      if (message.type === 'panel_action') {
        const known = (await last())[url]?.view ?? null;
        const current = known ? null : await deps.client.panel(auth, url);
        const id = known?.mergeRequest.summary.id ?? (current?.ok ? current.value.mergeRequest.summary.id : null);
        if (id === null) return show(current);
        const { type: _type, ...action } = message;
        void _type;
        const result = await deps.client.panelAction(auth, id, action);
        return result.ok ? show(result) : after(result);
      }
      return show(null);
    },
  };
}

export type PanelService = ReturnType<typeof createPanelService>;
