// The side panel (UX section 2): the tabs, the loops that keep it current, and what a click does.
// While it is open it pumps the service worker, so Claude's calls reach Jira only while a page of
// the extension is open (product, section 2). It shows what the service worker answers.
import { parseCode, type Events } from '../shared/protocol';
import type { Policy } from '../policy/policy';
import type { Context } from '../engine/context';
import type { Answer, PendingView, State } from '../engine/jura';
import { csv } from '../engine/log';
import type { LogLine } from '../engine/log';
import type { KeptPrompt, Settings } from '../engine/store';
import { accessScreen } from './access';
import { activityScreen } from './activity';
import { agentScreen, AGENT_MENU, modeOfShown, shown } from './agent';
import { append, applyTheme, h, mount } from './dom';
import { icon, type IconName } from './icons';
import { focusMenu } from './menu';
import { settingsScreen } from './settings';
import { needsSetup, setupScreen } from './setup';
import type { Actions, Lists, Sheet, Tab, UiState } from './types';

export const INITIAL: UiState = { tab: 'agent', state: null, selected: null, events: [], next: 0, drafts: {}, newMode: 'plan', context: { issue: null, board: null }, chips: { issue: null, board: null }, busy: false, error: null, menu: null, sheet: null, denying: null, lists: null, log: null, logFilter: 'all', now: Date.now() };

const TABS: { id: Tab; words: string; icon: IconName }[] = [
  { id: 'agent', words: 'Agent', icon: 'agent' },
  { id: 'activity', words: 'Activity', icon: 'activity' },
  { id: 'access', words: 'Access', icon: 'shield' },
  { id: 'settings', words: 'Settings', icon: 'gear' },
];

function tabs(ui: UiState, a: Actions): HTMLElement {
  const waiting = ui.state?.pending.length ?? 0;
  return h(
    'nav',
    { class: 'tabs', role: 'tablist', 'aria-label': 'Jura' },
    ...TABS.map((t) =>
      h(
        'button',
        { type: 'button', role: 'tab', class: `tab${ui.tab === t.id ? ' on' : ''}`, 'aria-selected': String(ui.tab === t.id), 'data-fid': `tab-${t.id}`, onclick: () => a.tab(t.id) },
        icon(t.icon, { size: 14 }),
        t.words,
        t.id === 'agent' && waiting ? h('span', { class: 'badge', 'aria-label': `${waiting} waiting for you` }, String(waiting)) : null,
      ),
    ),
  );
}

function sheetView(sheet: Sheet, ui: UiState, a: Actions): HTMLElement {
  if (sheet.kind === 'confirm') {
    return h(
      'div',
      { class: 'scrim', onclick: (e: Event) => (e.target === e.currentTarget ? a.sheet(null) : undefined) },
      h('div', { class: 'sheet', role: 'alertdialog', 'aria-modal': 'true', 'aria-label': sheet.yes }, h('p', {}, sheet.text), h('div', { class: 'btnrow end' }, h('button', { type: 'button', class: 'btn', 'data-fid': 'sheet-no', onclick: () => a.sheet(null) }, 'Cancel'), h('button', { type: 'button', class: 'btn primary', 'data-fid': 'sheet-yes', onclick: () => { a.sheet(null); sheet.run(); } }, sheet.yes))),
    );
  }
  const draft = ui.drafts[ui.selected ?? ''] ?? '';
  const keep = (e: Event) => {
    const name = ((e.target as HTMLElement).closest('.sheet')?.querySelector('input') as HTMLInputElement | null)?.value.trim();
    if (name) a.keepPrompt(name);
  };
  return h(
    'div',
    { class: 'scrim', onclick: (e: Event) => (e.target === e.currentTarget ? a.sheet(null) : undefined) },
    h(
      'div',
      { class: 'sheet', role: 'dialog', 'aria-modal': 'true', 'aria-label': 'Keep this prompt' },
      h('h3', {}, 'Keep this prompt'),
      draft.trim() ? h('pre', { class: 'small' }, draft.slice(0, 400)) : h('p', { class: 'small muted' }, 'Type a prompt first. {issue} and {board} are filled from the chips when you use it.'),
      h('input', { class: 'field', type: 'text', placeholder: 'A name', 'aria-label': 'Name', 'data-fid': 'keep-name', maxlength: 120, onkeydown: (e: Event) => ((e as KeyboardEvent).key === 'Enter' ? keep(e) : undefined) }),
      h('div', { class: 'btnrow end' }, h('button', { type: 'button', class: 'btn', onclick: () => a.sheet(null) }, 'Cancel'), h('button', { type: 'button', class: 'btn primary', disabled: !draft.trim(), 'data-fid': 'keep', onclick: keep }, 'Keep')),
    ),
  );
}

export function view(ui: UiState, a: Actions): HTMLElement {
  const root = h('div', { class: 'app' });
  if (!ui.state) return append(root, h('div', { class: 'skeleton' }));
  if (needsSetup(ui)) append(root, setupScreen(ui, a));
  else {
    const screen = ui.tab === 'agent' ? agentScreen(ui, a) : ui.tab === 'activity' ? activityScreen(ui, a) : ui.tab === 'access' ? accessScreen(ui, a) : settingsScreen(ui, a);
    append(root, tabs(ui, a), screen);
  }
  if (ui.sheet) root.append(sheetView(ui.sheet, ui, a));
  return root;
}

// ---------------------------------------------------------------- what follows runs only in the side panel

/** The events read of the shown conversation, added to what is held (JA-03.7). */
export function applyEvents(ui: UiState, session: string, e: Events): UiState {
  const state = ui.state && ui.state.link.state === 'connected' ? { ...ui.state, link: { ...ui.state.link, sessions: e.sessions } } : ui.state;
  if (session !== ui.selected) return { ...ui, state };
  if (e.next < ui.next) return { ...ui, state, events: [], next: 0 };
  const held = ui.events.filter((x) => x.n >= e.first);
  const last = held[held.length - 1]?.n ?? -1;
  return { ...ui, state, events: [...held, ...e.events.filter((x) => x.n > last)], next: e.next };
}

/** JA-11.2: a kept prompt with {issue} and {board} filled. */
export function fill(prompt: KeptPrompt, chips: Context): string {
  return prompt.text.replace(/\{issue\}/g, chips.issue ?? '{issue}').replace(/\{board\}/g, chips.board ? String(chips.board) : '{board}');
}

function start(): void {
  const root = document.getElementById('root');
  if (!root) return;
  let ui: UiState = INITIAL;
  const send = async (message: Record<string, unknown>): Promise<Answer> => ((await chrome.runtime.sendMessage(message).catch(() => ({ ok: false, error: 'failed' }))) ?? { ok: false, error: 'failed' }) as Answer;
  const render = () => {
    applyTheme(ui.state?.settings.theme);
    mount(root, view(ui, actions));
  };
  const set = (patch: Partial<UiState>) => {
    ui = { ...ui, ...patch };
    render();
  };
  const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
  const failed = (r: Answer) => (r.ok ? null : { code: r.error, ...(r.say ? { say: r.say } : {}) });

  async function refresh(): Promise<void> {
    const r = await send({ type: 'jura:state' });
    if (!r.ok) return set({ error: failed(r) });
    const state = r.data as State;
    const sessions = state.link.state === 'connected' ? state.link.sessions : [];
    const selected = ui.selected && sessions.some((s) => s.id === ui.selected) ? ui.selected : (sessions[0]?.id ?? null);
    const switched = selected !== ui.selected;
    set({ state, selected, ...(switched ? { events: [], next: 0 } : {}) });
    if (switched) follow();
    if (state.jira && !ui.lists) void loadLists();
  }

  async function loadLists(): Promise<void> {
    const r = await send({ type: 'jura:jira:lists' });
    if (r.ok) set({ lists: r.data as Lists });
  }

  // The shown conversation is read as it is written (JA-03.3).
  let following = 0;
  function follow(): void {
    following += 1;
    const mine = following;
    void (async () => {
      while (mine === following && ui.selected && ui.state?.link.state === 'connected') {
        const session = ui.selected;
        const r = await send({ type: 'jura:events', session, from: ui.next, wait: true });
        if (mine !== following) return;
        if (r.ok) {
          ui = applyEvents(ui, session, r.data as Events);
          render();
        } else if (r.error === 'no_conversation') {
          await refresh();
          return;
        } else await sleep(2000);
      }
    })();
  }

  // The pump (architecture, section 5): Claude's calls go to the gate while this page is open.
  void (async () => {
    for (;;) {
      if (ui.state?.link.state !== 'connected') {
        await sleep(3000);
        if (ui.state?.link.state === 'lost') await refresh();
        continue;
      }
      const r = await send({ type: 'jura:pump' });
      if (r.ok) {
        const { pending, changed } = r.data as { pending: PendingView[]; changed: boolean };
        if (changed && ui.state) set({ state: { ...ui.state, pending } });
      } else {
        await sleep(3000);
        await refresh();
      }
    }
  })();

  // An approval in its last minute counts down (JA-08.5).
  setInterval(() => {
    const soon = (ui.state?.pending ?? []).some((p) => new Date(p.expires).getTime() - Date.now() < 61_000);
    if (soon) set({ now: Date.now() });
  }, 1000);

  // JA-10.1: the issue or board of the active tab. JA-10.3: a board the lists do not know may be new,
  // so Jira is asked once more for each such board.
  const asked = new Set<number>();
  const context = async () => {
    const r = await send({ type: 'jura:context' });
    if (r.ok) {
      const c = r.data as Context;
      if (c.issue !== ui.context.issue || c.board !== ui.context.board) set({ context: c });
      if (c.board !== null && ui.lists && !ui.lists.boards.some((b) => b.id === c.board) && !asked.has(c.board)) {
        asked.add(c.board);
        void loadLists();
      }
    }
  };
  chrome.tabs.onActivated.addListener(() => void context());
  chrome.tabs.onUpdated.addListener((_id, change) => (change.url || change.status === 'complete' ? void context() : undefined));

  const busy = async <T>(work: () => Promise<T>): Promise<T> => {
    set({ busy: true, error: null });
    try {
      return await work();
    } finally {
      set({ busy: false });
    }
  };

  const actions: Actions = {
    tab(tab) {
      set({ tab, menu: null });
      if (tab === 'activity') actions.loadLog();
      if (tab === 'access' && ui.state?.jira) void loadLists();
    },
    menu(id) {
      set({ menu: id });
      if (id) focusMenu(root, id);
      else if (id === null) root.querySelector<HTMLElement>(`[data-menu-button="${AGENT_MENU}"]`)?.focus();
    },
    sheet: (sheet) => set({ sheet }),
    confirm: (text, yes, run) => set({ sheet: { kind: 'confirm', text, yes, run } }),
    checkJira(base) {
      void busy(async () => {
        let origin: string;
        try {
          origin = new URL(base).origin;
        } catch {
          return set({ error: { code: 'not_an_address', say: 'Type the address of your Jira, such as https://example.com/jira.' } });
        }
        // During the click: Chrome asks to allow this one address (JA-01.2).
        const allowed = await chrome.permissions.request({ origins: [`${origin}/*`] }).catch(() => false);
        if (!allowed) return set({ error: { code: 'not_allowed' } });
        const r = await send({ type: 'jura:jira:check', base });
        if (!r.ok) return set({ error: failed(r) });
        const data = r.data as { projects: Lists['projects'] };
        set({ lists: { projects: data.projects, boards: [], fields: [] } });
        await refresh();
        void loadLists();
      });
    },
    changeJira() {
      void busy(async () => {
        await send({ type: 'jura:jira:forget' });
        set({ lists: null });
        await refresh();
      });
    },
    loadLists: () => void loadLists(),
    setPolicy(policy: Policy) {
      void (async () => {
        const r = await send({ type: 'jura:policy:set', policy });
        if (r.ok && ui.state) set({ state: { ...ui.state, policy: r.data as Policy } });
        else set({ error: failed(r) });
      })();
    },
    connect(code) {
      void busy(async () => {
        const parsed = parseCode(code);
        if (!parsed) return set({ error: { code: 'not_a_code' } });
        const allowed = await chrome.permissions.request({ origins: [parsed.pattern] }).catch(() => false);
        if (!allowed) return set({ error: { code: 'not_allowed_local' } });
        const r = await send({ type: 'jura:connect', code });
        if (!r.ok) return set({ error: failed(r) });
        await refresh();
      });
    },
    disconnect() {
      void busy(async () => {
        await send({ type: 'jura:disconnect' });
        set({ selected: null, events: [], next: 0 });
        await refresh();
      });
    },
    select(id) {
      if (!id || id === ui.selected) return;
      set({ selected: id, events: [], next: 0, menu: null, tab: 'agent', denying: null });
      follow();
    },
    newConversation() {
      void busy(async () => {
        const r = await send({ type: 'jura:new' });
        if (!r.ok) return set({ error: failed(r) });
        const { session } = r.data as { session: string };
        await refresh();
        actions.select(session);
      });
    },
    closeConversation(id) {
      const go = () =>
        void busy(async () => {
          const r = await send({ type: 'jura:close', session: id });
          if (!r.ok) return set({ error: failed(r) });
          set({ selected: null, events: [], next: 0 });
          await refresh();
        });
      if (shown(ui)?.running) actions.confirm('Claude is working in this conversation. Close it and stop the turn?', 'Close', go);
      else go();
    },
    stop() {
      if (ui.selected) void send({ type: 'jura:stop', session: ui.selected });
    },
    draft(text) {
      const before = ui.drafts[ui.selected ?? ''] ?? '';
      ui = { ...ui, drafts: { ...ui.drafts, [ui.selected ?? '']: text } };
      // The kept prompts' list opens and closes with the "/": only then is the view drawn again.
      if (before.startsWith('/') !== text.startsWith('/') || text.startsWith('/')) render();
    },
    send() {
      const key = ui.selected ?? '';
      const text = (ui.drafts[key] ?? '').trim();
      if (!text || text.startsWith('/') || ui.busy) return;
      const mode = modeOfShown(ui);
      void busy(async () => {
        const r = await send({ type: 'jura:prompt', session: ui.selected, text, mode, chips: ui.chips });
        if (!r.ok) return set({ error: failed(r) });
        const { session } = r.data as { session: string };
        set({ drafts: { ...ui.drafts, [key]: '', [session]: '' }, chips: { issue: null, board: null } });
        await refresh();
        if (session !== ui.selected) actions.select(session);
        else follow();
      });
    },
    setMode(mode) {
      if (!ui.selected) return set({ newMode: mode });
      void (async () => {
        const r = await send({ type: 'jura:mode', session: ui.selected, mode });
        if (r.ok && ui.state) set({ state: { ...ui.state, modes: r.data as Record<string, 'plan' | 'act'> } });
      })();
    },
    attach(kind) {
      set({ chips: { ...ui.chips, [kind]: ui.context[kind] } });
    },
    detach(kind) {
      set({ chips: { ...ui.chips, [kind]: null } });
    },
    usePrompt(prompt) {
      const chips = { issue: ui.chips.issue ?? ui.context.issue, board: ui.chips.board ?? ui.context.board };
      const text = fill(prompt, chips);
      set({ drafts: { ...ui.drafts, [ui.selected ?? '']: text }, chips: { issue: prompt.text.includes('{issue}') ? chips.issue : ui.chips.issue, board: prompt.text.includes('{board}') ? chips.board : ui.chips.board } });
      root.querySelector<HTMLTextAreaElement>('[data-fid="prompt"]')?.focus();
    },
    keepPrompt(name) {
      const text = (ui.drafts[ui.selected ?? ''] ?? '').trim();
      if (!text || !ui.state) return;
      const prompts: KeptPrompt[] = [...ui.state.prompts, { id: `p${Date.now().toString(36)}`, name, text }];
      void send({ type: 'jura:prompts:set', prompts }).then((r) => r.ok && ui.state && set({ sheet: null, state: { ...ui.state, prompts: r.data as KeptPrompt[] } }));
    },
    removePrompt(id) {
      if (!ui.state) return;
      void send({ type: 'jura:prompts:set', prompts: ui.state.prompts.filter((p) => p.id !== id) }).then((r) => r.ok && ui.state && set({ state: { ...ui.state, prompts: r.data as KeptPrompt[] } }));
    },
    approve(id, options = {}) {
      void busy(async () => {
        const r = await send({ type: 'jura:approve', id, all: options.all === true, trust: options.trust === true });
        if (!r.ok) {
          set({ error: failed(r) });
          return refresh();
        }
        if (ui.state) set({ state: { ...ui.state, pending: (r.data as { pending: PendingView[] }).pending } });
      });
    },
    deny(id, reason) {
      void busy(async () => {
        const r = await send({ type: 'jura:deny', id, reason });
        set({ denying: null });
        if (!r.ok) return set({ error: failed(r) });
        if (ui.state) set({ state: { ...ui.state, pending: (r.data as { pending: PendingView[] }).pending } });
      });
    },
    denying: (id) => set({ denying: id }),
    loadLog() {
      void send({ type: 'jura:log' }).then((r) => r.ok && set({ log: (r.data as { lines: LogLine[] }).lines }));
    },
    logFilter: (logFilter) => set({ logFilter }),
    exportLog() {
      if (!ui.log) return;
      const url = URL.createObjectURL(new Blob([csv(ui.log)], { type: 'text/csv' }));
      const link = h('a', { href: url, download: `jura-activity-${new Date().toISOString().slice(0, 10)}.csv` });
      link.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    },
    clearLog() {
      void send({ type: 'jura:log:clear' }).then(() => set({ log: [] }));
    },
    settings(settings: Settings) {
      void send({ type: 'jura:settings:set', settings }).then((r) => r.ok && ui.state && set({ state: { ...ui.state, settings: r.data as Settings } }));
    },
    forget() {
      void busy(async () => {
        await send({ type: 'jura:forget' });
        ui = { ...INITIAL };
        await refresh();
      });
    },
  };

  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && ui.sheet) set({ sheet: null });
  });
  render();
  void refresh().then(() => void context());
}

if (typeof chrome !== 'undefined' && chrome.runtime?.id) start();
