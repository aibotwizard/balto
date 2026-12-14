// The side panel (UX section 2): one line of header, the conversation as home, the places you step
// into, the loops that keep it current, and what a click or a key does. While it is open it pumps the
// service worker, so Claude's calls reach Jira only while a page of the extension is open (product,
// section 2). It shows what the service worker answers.
import { parseCode, type Events } from '../shared/protocol';
import type { Policy } from '../policy/policy';
import type { Context, Seen } from '../engine/context';
import type { Answer, PendingView, State } from '../engine/jura';
import { csv } from '../engine/log';
import type { LogLine } from '../engine/log';
import type { KeptPrompt, Settings } from '../engine/store';
import { accessScreen } from './access';
import { activityScreen } from './activity';
import { agentScreen, modeOfShown, sessionsOf, shown, UNTITLED } from './agent';
import { mayFocusCard, tick } from './card';
import { append, applyTheme, h, iconButton, mount } from './dom';
import { icon } from './icons';
import { chain, linksOf, node } from './marks';
import { focusMenu, menuView, type MenuItem } from './menu';
import { paletteView } from './palette';
import { settingsScreen } from './settings';
import { needsSetup, setupScreen } from './setup';
import type { Actions, Lists, Place, Sheet, UiState } from './types';
import { wordsFor } from './words';

export const INITIAL: UiState = { place: 'agent', state: null, selected: null, events: [], next: 0, drafts: {}, newMode: 'plan', context: { issue: null, board: null }, project: null, found: null, chips: { issue: null, board: null }, busy: false, error: null, menu: null, query: '', sheet: null, denying: null, toggled: [], palette: null, lists: null, log: null, logFilter: 'all', logKey: '', now: Date.now() };

const PLACES: Record<Exclude<Place, 'agent'>, { words: string; hint: string }> = {
  activity: { words: 'Activity', hint: 'last 1000 · no text kept' },
  access: { words: 'Access', hint: 'applies to the next call' },
  settings: { words: 'Settings', hint: '' },
};
const SWITCHER = 'switcher';
const MORE = 'more';
const CHAIN = 'chain';

/** JA-04.5: the conversations, each with whether Claude works in it or it waits for you. */
function switcher(ui: UiState, a: Actions): HTMLElement {
  const sessions = sessionsOf(ui.state);
  const pending = ui.state?.pending ?? [];
  const s = shown(ui);
  const name = s?.title || UNTITLED;
  const elsewhere = pending.filter((p) => p.session !== ui.selected).length;
  const open = ui.menu === SWITCHER;
  const items: MenuItem[] = [
    ...sessions.map((x): MenuItem => {
      const waits = pending.some((p) => p.session === x.id);
      return { label: x.title || UNTITLED, mark: node(waits ? 'wait' : x.running ? 'change' : 'idle'), hint: waits ? 'waits for you' : x.running ? 'working' : '', current: x.id === ui.selected, run: () => a.select(x.id) };
    }),
    ...(sessions.length ? ['sep' as const] : []),
    { label: UNTITLED, run: () => a.newConversation() },
    ...(s ? [{ label: 'Close this conversation', run: () => a.closeConversation(s.id) }] : []),
  ];
  return h(
    'div',
    { class: 'menu-at title-at' },
    h(
      'button',
      { type: 'button', class: 'title', 'aria-haspopup': 'menu', 'aria-expanded': String(open), title: `${name}. The conversations.`, 'data-fid': 'switch', 'data-menu-button': SWITCHER, onclick: () => a.menu(open ? null : SWITCHER) },
      h('span', { class: 'title-name' }, name),
      elsewhere ? h('span', { class: 'pip', 'aria-label': `${elsewhere} ${elsewhere === 1 ? 'approval waits' : 'approvals wait'} in other conversations` }, String(elsewhere)) : null,
      icon('down', { size: 12 }),
    ),
    open ? menuView(SWITCHER, items, () => a.menu(null), { down: true, label: 'Conversations' }) : null,
  );
}

/** JA-02.7: the three links, and what to do about one that is broken. */
function chainButton(ui: UiState, a: Actions): HTMLElement | null {
  const s = ui.state;
  if (!s) return null;
  const l = linksOf(s);
  const open = ui.menu === CHAIN;
  const waiting = s.pending.length;
  const jiraSays = s.health === 'not_signed_in' ? 'Not signed in. Sign in to Jira in a tab, then send again.' : s.health === 'unreachable' ? 'It does not answer. Is it reachable from this computer?' : s.health === 'no_jira_tab' ? 'No tab of your Jira is open: requests go through one.' : s.jira ? `Signed in as ${s.jira.user.displayName}` : '';
  const row = (state: 'ok' | 'bad' | 'me', name: string, where: string, says: string, fix?: HTMLElement | null) => h('div', { class: `chain-link ${state}` }, h('i', { class: `mark ${state}`, 'aria-hidden': 'true' }), h('div', {}, h('p', {}, h('b', {}, name), where ? h('span', { class: 'note' }, ` · ${where}`) : null), h('p', { class: state === 'bad' ? 'error' : 'note' }, says), fix ?? null));
  return h(
    'div',
    { class: 'menu-at' },
    h('button', { type: 'button', class: `ib chain-btn${l.jira === 'bad' || l.bridge === 'bad' ? ' bad' : ''}`, 'aria-haspopup': 'dialog', 'aria-expanded': String(open), 'aria-label': `The chain. ${l.words}`, title: l.words, 'data-fid': 'chain', 'data-menu-button': CHAIN, onclick: () => a.menu(open ? null : CHAIN) }, chain(l)),
    open
      ? h(
          'div',
          { class: 'pop down chain-pop', role: 'dialog', 'aria-label': 'The chain', 'data-menu': CHAIN },
          row(l.jira, 'Jira', s.jira?.base.replace(/^https?:\/\//, '') ?? '', jiraSays),
          row('me', 'The gate', 'this browser', waiting ? `${waiting} ${waiting === 1 ? 'approval waits' : 'approvals wait'} for you.` : 'Every call passes here. Nothing waits.'),
          row(
            l.bridge,
            'Claude Code',
            s.link.state === 'none' ? '' : s.link.address,
            s.link.state === 'connected' ? `Connected to ${s.link.name || 'the bridge'}.` : s.link.state === 'lost' ? wordsFor(s.link.reason) : 'Not connected.',
            s.link.state === 'connected' ? null : h('button', { type: 'button', class: 'link', 'data-fid': 'chain-fix', onclick: () => a.go('settings') }, 'Start the bridge and paste its code under Settings'),
          ),
        )
      : null,
  );
}

function header(ui: UiState, a: Actions): HTMLElement {
  const open = ui.menu === MORE;
  const items: MenuItem[] = [
    { label: 'Keep this prompt', run: () => a.sheet({ kind: 'keep' }) },
    { label: 'Every action…', hint: 'Ctrl or ⌘ K', run: () => a.palette('') },
    { label: 'Settings', run: () => a.go('settings') },
    'sep',
    { label: 'Disconnect', run: () => a.disconnect(), danger: true },
  ];
  return h(
    'header',
    { class: 'top' },
    icon('peaks', { size: 18 }),
    switcher(ui, a),
    h('span', { class: 'grow' }),
    chainButton(ui, a),
    iconButton('activity', 'Activity: what was done', { class: `ib${ui.place === 'activity' ? ' on' : ''}`, 'data-fid': 'go-activity', 'aria-pressed': String(ui.place === 'activity'), onclick: () => a.go(ui.place === 'activity' ? 'agent' : 'activity') }),
    iconButton('shield', 'Access: what Claude may do', { class: `ib${ui.place === 'access' ? ' on' : ''}`, 'data-fid': 'go-access', 'aria-pressed': String(ui.place === 'access'), onclick: () => a.go(ui.place === 'access' ? 'agent' : 'access') }),
    h('div', { class: 'menu-at' }, iconButton('more', 'More', { class: 'ib', 'aria-haspopup': 'menu', 'aria-expanded': String(open), 'data-fid': 'more', 'data-menu-button': MORE, onclick: () => a.menu(open ? null : MORE) }), open ? menuView(MORE, items, () => a.menu(null), { down: true }) : null),
  );
}

/** The line above a place: back to the conversation, its name, and what it has to say for itself. */
function placeHeader(ui: UiState, a: Actions, place: Exclude<Place, 'agent'>): HTMLElement {
  const menuId = 'place-more';
  const open = ui.menu === menuId;
  const p = PLACES[place];
  return h(
    'header',
    { class: 'sub' },
    iconButton('back', 'Back to the conversation', { class: 'ib', 'data-fid': 'back', onclick: () => a.go('agent') }),
    h('h2', {}, p.words),
    h('span', { class: 'hint' }, p.hint),
    place === 'activity'
      ? h(
          'div',
          { class: 'menu-at' },
          iconButton('more', 'More', { class: 'ib', 'aria-haspopup': 'menu', 'aria-expanded': String(open), 'data-fid': 'place-more', 'data-menu-button': menuId, onclick: () => a.menu(open ? null : menuId) }),
          open ? menuView(menuId, [{ label: 'Export as CSV', run: () => a.exportLog() }, 'sep', { label: 'Clear the log…', danger: true, run: () => a.confirm('Clear the log in this browser? Jira keeps its own history.', 'Clear', () => a.clearLog()) }], () => a.menu(null), { down: true }) : null,
        )
      : null,
  );
}

function sheetView(sheet: Sheet, ui: UiState, a: Actions): HTMLElement {
  if (sheet.kind === 'confirm') {
    return h(
      'div',
      { class: 'scrim', onclick: (e: Event) => (e.target === e.currentTarget ? a.sheet(null) : undefined) },
      h('div', { class: 'sheet', role: 'alertdialog', 'aria-modal': 'true', 'aria-label': sheet.yes }, h('p', {}, sheet.text), h('div', { class: 'acts end' }, h('button', { type: 'button', class: 'btn', 'data-fid': 'sheet-no', onclick: () => a.sheet(null) }, 'Cancel'), h('button', { type: 'button', class: 'btn go', 'data-fid': 'sheet-yes', onclick: () => { a.sheet(null); sheet.run(); } }, sheet.yes))),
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
      draft.trim() ? h('pre', {}, draft.slice(0, 400)) : h('p', { class: 'note' }, 'Type a prompt first. {issue} and {board} are filled from the chips when you use it.'),
      h('input', { class: 'field', type: 'text', placeholder: 'A name', 'aria-label': 'Name', 'data-fid': 'keep-name', 'data-keep': true, maxlength: 120, onkeydown: (e: Event) => ((e as KeyboardEvent).key === 'Enter' ? keep(e) : undefined) }),
      h('div', { class: 'acts end' }, h('button', { type: 'button', class: 'btn', onclick: () => a.sheet(null) }, 'Cancel'), h('button', { type: 'button', class: 'btn go', disabled: !draft.trim(), 'data-fid': 'keep', onclick: keep }, 'Keep')),
    ),
  );
}

export function view(ui: UiState, a: Actions): HTMLElement {
  const root = h('div', { class: `app${ui.place === 'agent' ? '' : ' with-place'}` });
  if (!ui.state) return append(root, h('div', { class: 'skeleton' }));
  if (needsSetup(ui)) append(root, setupScreen(ui, a));
  else {
    // The conversation is home. A place stands in its stead, or beside it when the page is wide.
    append(root, h('div', { class: 'pane main' }, header(ui, a), agentScreen(ui, a)));
    if (ui.place !== 'agent') {
      const screen = ui.place === 'activity' ? activityScreen(ui, a) : ui.place === 'access' ? accessScreen(ui, a) : settingsScreen(ui, a);
      append(root, h('div', { class: 'pane side', 'data-place': ui.place }, placeHeader(ui, a, ui.place), screen));
    }
  }
  if (ui.sheet) root.append(sheetView(ui.sheet, ui, a));
  if (ui.palette !== null && !needsSetup(ui)) root.append(paletteView(ui, a));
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
  let cards = new Set<string>();
  const render = () => {
    applyTheme(ui.state?.settings.theme);
    mount(root, view(ui, actions));
    // JA-08.12: a card that arrives takes the focus as a region, and only when nothing is being typed.
    const now = new Set((ui.state?.pending ?? []).filter((p) => p.session === ui.selected).map((p) => p.id));
    const fresh = [...now].find((id) => !cards.has(id));
    cards = now;
    if (fresh && ui.place === 'agent' && mayFocusCard(document.activeElement)) Array.from(root.querySelectorAll<HTMLElement>('[data-approval]')).find((el) => el.dataset.approval === fresh)?.focus({ preventScroll: true });
  };
  const calm = typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
  const set = (patch: Partial<UiState>) => {
    const moved = patch.place !== undefined && patch.place !== ui.place;
    ui = { ...ui, ...patch };
    // Stepping into a place and back is one short move (UX section 9), unless motion is unwanted.
    const transition = (document as Document & { startViewTransition?: (run: () => void) => unknown }).startViewTransition;
    if (moved && !calm && typeof transition === 'function') transition.call(document, render);
    else render();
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

  // JA-08.10: the time a card has left runs from the moment it appears. It is moved on where it
  // stands, without drawing the view again.
  setInterval(() => {
    if (!(ui.state?.pending ?? []).length) return;
    ui = { ...ui, now: Date.now() };
    tick(root, ui.now);
  }, 1000);

  // JA-10.1: the issue or board of the active tab. JA-10.3: a board the lists do not know may be new,
  // so Jira is asked once more for each such board.
  const asked = new Set<number>();
  const context = async () => {
    const r = await send({ type: 'jura:context' });
    if (r.ok) {
      const c = r.data as Seen;
      const same = (x: Seen['found'], y: Seen['found']) => x?.base === y?.base && x?.project === y?.project && x?.board === y?.board;
      if (c.issue !== ui.context.issue || c.board !== ui.context.board || c.project !== ui.project || !same(c.found, ui.found)) set({ context: { issue: c.issue, board: c.board }, project: c.project, found: c.found });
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
    go(place) {
      set({ place, menu: null, query: '' });
      if (place === 'activity') actions.loadLog();
      if (place === 'access' && ui.state?.jira) void loadLists();
    },
    menu(id) {
      const was = ui.menu;
      set({ menu: id, query: '' });
      if (id) {
        // A list with a filter starts in its filter; a menu on its first item.
        const list = Array.from(root.querySelectorAll<HTMLElement>('[data-menu]')).find((m) => m.dataset.menu === id);
        const field = list?.querySelector<HTMLElement>('input');
        if (field) field.focus();
        else focusMenu(root, id);
      } else if (was) Array.from(root.querySelectorAll<HTMLElement>('[data-menu-button]')).find((b) => b.dataset.menuButton === was)?.focus();
    },
    query: (query) => set({ query }),
    toggle: (id) => set({ toggled: ui.toggled.includes(id) ? ui.toggled.filter((x) => x !== id) : [...ui.toggled, id] }),
    palette(text) {
      const opening = ui.palette === null && text !== null;
      set({ palette: text, menu: null });
      if (opening) root.querySelector<HTMLElement>('[data-fid="palette-input"]')?.focus();
    },
    copy(text) {
      void navigator.clipboard?.writeText(text).catch(() => undefined);
    },
    sheet: (sheet) => set({ sheet }),
    confirm: (text, yes, run) => set({ sheet: { kind: 'confirm', text, yes, run } }),
    checkJira(base, take) {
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
        const r = await send({ type: 'jura:jira:check', base, project: take?.project ?? null, board: take?.board ?? null });
        if (!r.ok) return set({ error: failed(r) });
        const data = r.data as { projects: Lists['projects'] };
        set({ lists: { projects: data.projects, boards: [], fields: [] }, query: '' });
        await refresh();
        void loadLists();
        void context();
      });
    },
    changeJira() {
      void busy(async () => {
        await send({ type: 'jura:jira:forget' });
        set({ lists: null });
        await refresh();
        void context();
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
      set({ selected: id, events: [], next: 0, menu: null, place: 'agent', denying: null });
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
      root.querySelector<HTMLTextAreaElement>('[data-fid="prompt"]')?.focus();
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
    logKey: (logKey) => set({ logKey }),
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
        void context();
      });
    },
  };

  // The keyboard (UX section 10): Ctrl or ⌘ with K lists every action; Escape steps back.
  document.addEventListener('keydown', (e) => {
    if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k' && ui.state && !needsSetup(ui)) {
      e.preventDefault();
      actions.palette(ui.palette === null ? '' : null);
    } else if (e.key === 'Escape') {
      if (ui.palette !== null) actions.palette(null);
      else if (ui.sheet) set({ sheet: null });
      else if (ui.menu) actions.menu(null);
      else if (ui.place !== 'agent' && !(e.target instanceof HTMLInputElement && e.target.value)) actions.go('agent');
    }
  });
  // A click anywhere else closes the menu or list that is open.
  document.addEventListener('click', (e) => {
    if (ui.menu && e.target instanceof Element && !e.target.closest('[data-menu], [data-menu-button]')) set({ menu: null, query: '' });
  });
  render();
  void refresh().then(() => void context());
}

if (typeof chrome !== 'undefined' && chrome.runtime?.id) start();
