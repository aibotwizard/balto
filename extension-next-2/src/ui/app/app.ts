// The side panel (?view=panel) and the full view (?view=full): one bundle, two widths (plan E3.1).
// It keeps what is open (details, a menu, a sheet, the sections) and passes clicks and keys on.
import type { AgreementVersion } from '../../engine/agreement';
import type { MrView } from '../../engine/model';
import { parseCode, type Events, type OpenSession, type SessionInfo, type Transcript } from '../../claude/protocol';
import type { Added, ClaudeError, Link, Prompted } from '../../engine/claude';
import type { AgreementCheck, Answer, Message, Snapshot } from '../../engine/service';
import { stageOf } from '../../engine/tree';
import { sameMr } from '../../gitlab/links';
import type { GroupRef, ProjectRef } from '../../gitlab/port';
import { dayAndTime } from '../../words';
import { focusMenu } from '../menu';
import { appName } from '../host';
import { activeMrUrl, allowAddress, askGitLabToken, claude, confirmIt, copyText, onActiveMr, onChanged, onGo, openFullView, openInGitLab, routeChanged, send, viewStart } from '../transport';
import { agreementAside, draftOf, EMPTY_AGREEMENT_FORM, inputOf } from './agreement';
import { applyEvents, applySessions, applyTranscript, claudeParts, EMPTY_CLAUDE, selectSession, sessionsOf, shownOpen, shownSession } from './claude';
import { renderApp, type AppActions, type Route, type UiState } from './screens';

const root = document.getElementById('root') as HTMLElement;
const start = viewStart();
const ROUTES: Route[] = ['home', 'tree', 'inbox', 'days', 'claude', 'more', 'team', 'projects', 'agreement', 'settings', 'space'];
const initial = start.route as Route;
const UNDO_MS = 8000;

let snapshot: Snapshot | null = null;
const ui: UiState = {
  view: start.view,
  route: ROUTES.includes(initial) ? initial : 'home',
  tab: 'waiting',
  stage: null,
  later: [],
  more: [],
  openTickets: [],
  openKey: null,
  menu: null,
  sheet: null,
  sheetKey: null,
  showSnoozed: false,
  showDismissed: false,
  filter: '',
  undo: null,
  keysHelp: false,
  inboxOnlyMine: false,
  inboxComments: false,
  inboxEarlier: null,
  busy: null,
  error: null,
  toast: null,
  onTabKey: null,
  space: { groups: null, groupId: null, projects: null, chosen: [], name: '', created: null },
  trackForm: { groups: null, groupId: null, projects: null, chosen: null },
  agreement: EMPTY_AGREEMENT_FORM,
  note: null,
  claude: { ...EMPTY_CLAUDE },
};

/** Whether the last snapshot said that the Claude tab is turned on (UC-37 A10). */
let claudeWasOn = false;
/** The reading of the Claude tab that goes on: a later one takes over from an earlier one, whose answer is dropped. */
let claudeReading = 0;

const views = (): MrView[] => (snapshot ? [...snapshot.waiting, ...snapshot.mine, ...snapshot.needsReviewer, ...snapshot.team, ...snapshot.snoozed, ...snapshot.dismissed] : []);

/** An admin's draft starts from the version in force, and follows a newer one read from GitLab until the admin types. */
function syncDraft(): void {
  const t = snapshot?.teamFile?.agreement;
  if (!t || !snapshot?.space?.admin) {
    ui.agreement = { ...ui.agreement, draft: null, base: null, touched: false };
    return;
  }
  if (ui.agreement.touched || ui.agreement.base === t.version) return;
  ui.agreement = { ...ui.agreement, draft: draftOf(t), base: t.version, check: null };
}

/** UC-37 A10: once the Claude tab is turned off the view holds nothing of it and reads nothing; turned on again it starts not connected. */
function syncClaude(): void {
  if (!snapshot) return;
  if (claudeWasOn && !snapshot.claudeTab) {
    ui.claude = { ...EMPTY_CLAUDE };
    claudeReading += 1;
  }
  claudeWasOn = snapshot.claudeTab;
}

/** What the last drawing showed: a read that changed nothing redraws nothing (plan E4b.3). */
let drawn = '';
const signature = (): string => JSON.stringify(snapshot, (key, value: unknown) => (key === 'now' || key === 'commitChoices' ? undefined : value));

const draw = () => {
  syncDraft();
  syncClaude();
  drawn = signature();
  renderApp(root, snapshot, ui, actions);
};

/** Redraws only the agreement's aside, so the field being typed in keeps the focus. */
function drawAside(): void {
  const aside = document.getElementById('ag-aside');
  if (aside && snapshot) aside.replaceWith(agreementAside(snapshot, ui, actions));
  else draw();
}

let checkTimer: ReturnType<typeof setTimeout> | undefined;
let checkSeq = 0;
function scheduleCheck(): void {
  clearTimeout(checkTimer);
  checkTimer = setTimeout(async () => {
    const draft = ui.agreement.draft;
    const parsed = draft ? inputOf(draft) : null;
    if (!parsed || 'missing' in parsed) {
      ui.agreement = { ...ui.agreement, check: null };
      drawAside();
      return;
    }
    const mine = (checkSeq += 1);
    const answer = await send({ type: 'agreement:check', agreement: parsed.input });
    if (mine !== checkSeq) return;
    ui.agreement = { ...ui.agreement, check: answer.ok ? (answer.data as AgreementCheck) : null };
    drawAside();
  }, 250);
}

let toastTimer: ReturnType<typeof setTimeout> | undefined;
function say(text: string | null) {
  ui.toast = text;
  clearTimeout(toastTimer);
  if (text) toastTimer = setTimeout(() => ((ui.toast = null), draw()), 4000);
}

let undoTimer: ReturnType<typeof setTimeout> | undefined;
function offerUndo(undo: UiState['undo']): void {
  ui.undo = undo;
  clearTimeout(undoTimer);
  if (undo) undoTimer = setTimeout(() => ((ui.undo = null), draw()), UNDO_MS);
}

async function call(message: Message, toast: string | null): Promise<unknown> {
  return through(() => send(message), toast);
}

/** Shows what the host answered. Null is a question the member closed: nothing changed. */
async function through(asked: () => Promise<Answer | null>, toast: string | null): Promise<unknown> {
  ui.busy = 'Asking GitLab…';
  ui.error = null;
  ui.menu = null;
  // The next action ends the offer to undo the last one.
  offerUndo(null);
  draw();
  const answer = await asked();
  if (!answer) {
    ui.busy = null;
    draw();
    return null;
  }
  snapshot = answer.snapshot;
  ui.busy = null;
  if (answer.ok) {
    ui.sheet = null;
    ui.sheetKey = null;
    say(toast);
  } else ui.error = answer.error;
  draw();
  return answer.ok ? (answer.data ?? true) : null;
}

/** Brings a row into view, with the focus on its title, after the next drawing. */
function reveal(key: string): void {
  const row = Array.from(root.querySelectorAll<HTMLElement>('[data-row]')).find((r) => r.dataset.row === key);
  row?.scrollIntoView?.({ block: 'nearest' });
  row?.querySelector<HTMLElement>('.rowlink')?.focus({ preventScroll: true });
}

// ---- the Claude tab (UC-37) ----

const claudeScroller = (): HTMLElement | null => root.querySelector<HTMLElement>('.claude')?.closest<HTMLElement>('[data-scroll], .fv-main') ?? null;
const claudeToEnd = (): void => {
  const scroller = claudeScroller();
  if (scroller) scroller.scrollTop = scroller.scrollHeight;
};

/** Draws again what changes while Claude writes. The prompt being typed is left alone, with its caret. */
function drawClaude(): void {
  if (!snapshot || ui.route !== 'claude') return;
  const old = { log: document.getElementById('claude-log'), bar: document.getElementById('claude-bar'), notice: document.getElementById('claude-notice') };
  if (!old.log || !old.bar || !old.notice) return draw();
  const scroller = claudeScroller();
  // The view follows the answer only while the member is at its end.
  const atEnd = scroller ? scroller.scrollHeight - scroller.scrollTop - scroller.clientHeight < 80 : false;
  // The focus stays where it was: on the switcher, in the menu, or on a button.
  const active = document.activeElement;
  const fid = active instanceof HTMLElement && old.bar.contains(active) ? (active.dataset.fid ?? null) : null;
  const parts = claudeParts(snapshot, ui, actions);
  old.log.replaceWith(parts.log);
  old.bar.replaceWith(parts.bar);
  old.notice.replaceWith(parts.notice);
  if (fid) Array.from(parts.bar.querySelectorAll<HTMLElement>('[data-fid]')).find((el) => el.dataset.fid === fid)?.focus({ preventScroll: true });
  if (atEnd) claudeToEnd();
}

/** VS Code went away, took another code, or runs an older Balto: the tab says so in place of the conversations. */
const claudeIsLost = (error: ClaudeError): boolean => error === 'unreachable' || error === 'code_invalid' || error === 'bridge_old';

async function claudeState(): Promise<void> {
  const answer = await claude({ type: 'claude:state' });
  const link: Link = answer.ok ? (answer.data as Link) : { state: 'none' };
  ui.claude = { ...ui.claude, link, busy: false };
  // The conversations VS Code keeps: the one that was shown stays shown when it is still there.
  if (link.state === 'connected') ui.claude = applySessions(ui.claude, link.sessions, link.open);
  draw();
}

/** With no conversation there is nothing VS Code can hold a reader on: the list is read this often. */
const CLAUDE_LIST_EVERY_MS = 3000;
/**
 * Reads the conversation that is shown, while the tab is shown: what is there, then what Claude
 * writes (UC-37 A1). VS Code holds each answer until something happens, there or in the list, and
 * sends the list with it: so the marks of the other conversations follow too (UC-37 A8).
 */
async function claudeFollow(): Promise<void> {
  const mine = (claudeReading += 1);
  const current = (): boolean => mine === claudeReading && ui.route === 'claude' && snapshot?.claudeTab === true && ui.claude.link?.state === 'connected';
  let failed = false;
  try {
    for (;;) {
      if (!current()) return;
      const session = ui.claude.selected;
      if (session === null) {
        const answer = await claude({ type: 'claude:sessions' });
        if (!current()) return;
        if (!answer.ok) return void (failed = true);
        const lists = answer.data as { sessions: SessionInfo[]; open: OpenSession[] };
        ui.claude = applySessions(ui.claude, lists.sessions, lists.open);
        drawClaude();
        if (ui.claude.selected === null) await new Promise((resolve) => setTimeout(resolve, CLAUDE_LIST_EVERY_MS));
        continue;
      }
      // UC-37 A11: a session open elsewhere is read whole, this often, while it is shown.
      if (shownOpen(ui.claude)) {
        const first = ui.claude.events.length === 0;
        const answer = await claude({ type: 'claude:transcript', session });
        if (!current()) return;
        if (!answer.ok) {
          if (answer.error !== 'no_conversation') return void (failed = true);
          // It was closed where it runs: the lists say what is there now.
          const lists = await claude({ type: 'claude:sessions' });
          if (!current()) return;
          if (!lists.ok) return void (failed = true);
          const both = lists.data as { sessions: SessionInfo[]; open: OpenSession[] };
          ui.claude = applySessions(ui.claude, both.sessions, both.open.filter((s) => s.id !== session));
          drawClaude();
          continue;
        }
        ui.claude = applyTranscript(ui.claude, session, answer.data as Transcript);
        drawClaude();
        if (first && ui.claude.selected === session) claudeToEnd();
        await new Promise((resolve) => setTimeout(resolve, CLAUDE_LIST_EVERY_MS));
        continue;
      }
      const from = ui.claude.next;
      const answer = await claude({ type: 'claude:events', session, from, wait: true });
      if (!current()) return;
      if (!answer.ok) {
        // It was closed from elsewhere, or VS Code's window was loaded again: the list says what is there now.
        const list = answer.error === 'no_conversation' ? await claude({ type: 'claude:sessions' }) : answer;
        if (!current()) return;
        if (!list.ok) return void (failed = true);
        const lists = list.data as { sessions: SessionInfo[]; open?: OpenSession[] };
        ui.claude = applySessions(ui.claude, lists.sessions, lists.open);
        if (ui.claude.selected === session) return void (failed = true);
        drawClaude();
        continue;
      }
      ui.claude = applyEvents(ui.claude, session, answer.data as Events);
      drawClaude();
      // A conversation that was just chosen is shown at its end.
      if (from === 0 && ui.claude.selected === session) claudeToEnd();
    }
  } finally {
    if (failed && mine === claudeReading) void claudeState().then(() => (mine === claudeReading && ui.claude.link?.state === 'connected' ? setTimeout(() => (mine === claudeReading ? void claudeFollow() : undefined), 2000) : undefined));
  }
}

async function claudeLoad(): Promise<void> {
  // UC-37 A10: while the tab is off nothing is asked, not even whether there is a connection.
  if (!snapshot?.claudeTab) return;
  await claudeState();
  claudeToEnd();
  void claudeFollow();
}

/** The Inbox's unread dots stay while the member looks at it, although it is marked read at once. */
let unreadKept: Set<string> | null = null;
function keepUnread(): void {
  if (!snapshot || !unreadKept || ui.route !== 'inbox') return;
  for (const group of snapshot.inbox) if (unreadKept.has(group.id)) group.unread = true;
}

/** Marks read what the Inbox shows: the comments under their filter, everything else without it (UC-09 A6). */
function readInbox(): void {
  if (!snapshot) return;
  const comments = ui.inboxComments === true;
  if (comments ? !snapshot.comments.unread : snapshot.unread === 0) return;
  unreadKept = new Set([...(unreadKept ?? []), ...snapshot.inbox.filter((g) => g.unread && (g.comments !== null) === comments).map((g) => g.id)]);
  void send({ type: 'inbox:read', ...(comments ? { comments: true } : {}) }).then((a) => ((snapshot = a.snapshot), keepUnread(), draw()));
}

const actions: AppActions = {
  go(route) {
    ui.route = route;
    ui.sheet = null;
    ui.sheetKey = null;
    ui.menu = null;
    ui.error = null;
    ui.note = null;
    unreadKept = null;
    if (ui.view === 'full') routeChanged(route);
    if (route === 'claude') void claudeLoad();
    if (route === 'inbox') readInbox();
    draw();
  },
  tab(tab) {
    ui.tab = tab;
    ui.menu = null;
    draw();
  },
  stage(stage, scope) {
    ui.stage = stage;
    if (scope) ui.tab = scope;
    ui.menu = null;
    draw();
  },
  later(key) {
    // UC-33 A2: to the end of the queue for this sitting. Nothing is stored and no clock changes.
    ui.later = [...ui.later.filter((k) => k !== key), key];
    if (ui.openKey === key) ui.openKey = null;
    ui.menu = null;
    draw();
  },
  showMore(list) {
    ui.more = [...ui.more, list];
    draw();
  },
  ticket(id) {
    ui.openTickets = ui.openTickets.includes(id) ? ui.openTickets.filter((t) => t !== id) : [...ui.openTickets, id];
    draw();
  },
  async ticketAct(item, act) {
    // UC-31 A4: every MR of the ticket that offers the act, in one step, with one Undo.
    const name = item.ticket ?? 'The ticket';
    if (act === 'dismiss') {
      const views = item.views.filter((v) => v.actions.includes('dismiss'));
      const keys = views.map((v) => v.key);
      if (keys.length === 0 || !(await call({ type: 'ticket', act: 'dismiss', keys }, null))) return;
      const held = views.some((v) => v.onMe && v.role === 'reviewer');
      offerUndo({ text: `${name}: ${keys.length} ${keys.length === 1 ? 'MR is' : 'MRs are'} dismissed.${held ? ' You are still the reviewer in GitLab.' : ''}`, undo: { type: 'ticket', act: 'restore', keys }, said: 'Back in your list', handOffKey: null });
    } else {
      const until = snapshot?.commitChoices[snapshot.commitChoices.length - 1]?.by;
      const keys = item.views.filter((v) => v.actions.includes('snooze') && !v.snoozedUntil).map((v) => v.key);
      if (!until || keys.length === 0 || !(await call({ type: 'ticket', act: 'snooze', keys, until }, null))) return;
      offerUndo({ text: `${name}: ${keys.length} ${keys.length === 1 ? 'review is' : 'reviews are'} hidden until ${dayAndTime(until)}.`, undo: { type: 'ticket', act: 'snooze', keys, until: null }, said: 'Back in your list', handOffKey: null });
    }
    draw();
  },
  show(key, sheet = null) {
    if (!snapshot) return;
    // Where the MR is listed: the tab of the side panel, or one of the sections at the end.
    if (snapshot.snoozed.some((v) => v.key === key)) ui.showSnoozed = true;
    else if (snapshot.dismissed.some((v) => v.key === key)) ui.showDismissed = true;
    else if (snapshot.waiting.some((v) => v.key === key)) ui.tab = 'waiting';
    else if (snapshot.mine.some((v) => v.key === key)) ui.tab = 'mine';
    else ui.tab = 'team';
    ui.route = 'home';
    ui.filter = '';
    // Alone there is no scope "Team": an MR that is not the member's own is listed only under its stage.
    const other = snapshot.mode === 'team' || ui.tab !== 'team' ? undefined : [...snapshot.needsReviewer, ...snapshot.team].find((v) => v.key === key);
    ui.stage = other ? stageOf(other) : null;
    ui.openKey = key;
    ui.menu = null;
    ui.sheet = sheet;
    ui.sheetKey = sheet ? key : null;
    ui.error = null;
    if (ui.view === 'full') routeChanged('home');
    draw();
    reveal(key);
  },
  toggle(key) {
    ui.openKey = ui.openKey === key ? null : key;
    ui.menu = null;
    ui.error = null;
    draw();
  },
  menu(id) {
    ui.menu = id;
    draw();
    if (id) focusMenu(root, id);
  },
  sheet(key, sheet) {
    ui.sheet = sheet;
    ui.sheetKey = key;
    ui.menu = null;
    ui.error = null;
    draw();
  },
  closeSheet() {
    ui.sheet = null;
    ui.sheetKey = null;
    ui.error = null;
    draw();
  },
  section(which, open) {
    if (which === 'snoozed') ui.showSnoozed = open;
    else ui.showDismissed = open;
    draw();
  },
  setFilter(text) {
    ui.filter = text;
    draw();
  },
  keys(open) {
    ui.keysHelp = open;
    draw();
  },
  inboxOnlyMine(on) {
    ui.inboxOnlyMine = on;
    draw();
  },
  inboxComments(on) {
    ui.inboxComments = on;
    ui.inboxEarlier = null;
    if (ui.route === 'inbox') readInbox();
    draw();
  },
  inboxEarlier(id) {
    ui.inboxEarlier = id;
    draw();
  },
  async dismiss(view) {
    const held = view.onMe && view.role === 'reviewer';
    if (ui.openKey === view.key) ui.openKey = null;
    if (!(await call({ type: 'act', act: 'dismiss', key: view.key }, null))) return;
    // UC-31 E1: dismissing a review that waits on me says that I stay its reviewer.
    offerUndo({ text: held ? `!${view.iid} is dismissed. You are still its reviewer in GitLab.` : `!${view.iid} is dismissed.`, undo: { type: 'act', act: 'restore', key: view.key }, said: 'Back in your list', handOffKey: held && view.actions.includes('cant_review') ? view.key : null });
    draw();
  },
  restore: (view) => void call({ type: 'act', act: 'restore', key: view.key }, 'Back in your list'),
  async snooze(view, until) {
    if (!(await call({ type: 'act', act: 'snooze', key: view.key, until }, until ? null : 'Back in your list'))) return;
    if (!until) return;
    if (ui.openKey === view.key) ui.openKey = null;
    offerUndo({ text: `!${view.iid} is hidden until ${dayAndTime(until)}.`, undo: { type: 'act', act: 'snooze', key: view.key, until: null }, said: 'Back in your list', handOffKey: null });
    draw();
  },
  undo() {
    const undo = ui.undo;
    if (undo) void call(undo.undo, undo.said);
  },
  async handOffInstead() {
    const key = ui.undo?.handOffKey;
    if (!key || !ui.undo) return;
    // Back in the list first: a hand-off is made on an MR the member sees.
    if (await call(ui.undo.undo, null)) actions.show(key, 'cant');
  },
  copy(text, said) {
    void copyText(text).then(
      () => (say(said), draw()),
      () => ((ui.error = `${snapshot ? appName(snapshot) : 'The host'} did not allow copying. The link is still under the title.`), draw()),
    );
  },
  open: (url) => void openInGitLab(url),
  openMr: (view) => void openInGitLab(view.links.overview),
  openUrl: (url) => void openInGitLab(url),
  openFull: (route) => void openFullView(route),
  refresh: () => void call({ type: 'refresh' }, 'Read from GitLab just now'),
  forget(question, said) {
    void confirmIt(question).then((yes) => (yes ? call({ type: 'forget' }, said) : null));
  },
  act: (message, toast) => void call(message, toast),
  gitlabToken: (action, said) => void through(() => askGitLabToken(action), said),
  async loadGroups(form) {
    const groups = (await call({ type: 'space:groups' }, null)) as GroupRef[] | null;
    if (form === 'space') ui.space = { ...ui.space, groups: groups ?? [] };
    else ui.trackForm = { ...ui.trackForm, groups: groups ?? [] };
    draw();
  },
  async pickGroup(form, groupId) {
    const projects = (await call({ type: 'space:projects', groupId }, null)) as ProjectRef[] | null;
    if (form === 'space') ui.space = { ...ui.space, groupId, projects: projects ?? [], chosen: [] };
    else ui.trackForm = { ...ui.trackForm, groupId, projects: projects ?? [] };
    draw();
  },
  setSpaceForm(change) {
    ui.space = { ...ui.space, ...change };
    // Also while the name is typed: "Create" is offered as soon as there is a name. The field keeps its focus and caret (dom.ts, mount).
    draw();
  },
  setTrack(chosen) {
    ui.trackForm = { ...ui.trackForm, chosen };
    draw();
  },
  agreementDraft(change) {
    if (!ui.agreement.draft) return;
    ui.agreement = { ...ui.agreement, draft: { ...ui.agreement.draft, ...change }, touched: true, check: null };
    ui.note = null;
    drawAside();
    scheduleCheck();
  },
  agreementRedraw: () => draw(),
  agreementConfirm(open) {
    ui.agreement = { ...ui.agreement, confirm: open };
    draw();
  },
  agreementDiscard() {
    clearTimeout(checkTimer);
    ui.agreement = { ...ui.agreement, draft: null, base: null, touched: false, check: null, confirm: false };
    ui.error = null;
    draw();
  },
  async agreementPublish() {
    const parsed = ui.agreement.draft ? inputOf(ui.agreement.draft) : null;
    if (!parsed || 'missing' in parsed) return;
    const published = (await call({ type: 'team:agreement', agreement: parsed.input }, null)) as { version: number } | null;
    ui.agreement = published ? { ...EMPTY_AGREEMENT_FORM } : { ...ui.agreement, confirm: false };
    if (published) ui.note = `Version ${published.version} is published and saved for your team. It applies to reviews requested from now.`;
    draw();
  },
  async agreementHistory() {
    ui.agreement = { ...ui.agreement, history: 'loading' };
    draw();
    const history = (await call({ type: 'agreement:history' }, null)) as AgreementVersion[] | null;
    ui.agreement = { ...ui.agreement, history: history ?? null };
    draw();
  },
  async claudeConnect(code) {
    const parsed = parseCode(code);
    if (!parsed) {
      ui.claude = { ...ui.claude, error: 'not_a_code' };
      return draw();
    }
    // Chrome's question is asked during the click, before anything else is awaited.
    const allowed = await allowAddress(parsed.pattern).catch(() => false);
    if (!allowed) {
      ui.claude = { ...ui.claude, error: 'not_allowed' };
      return draw();
    }
    ui.claude = { ...ui.claude, busy: true, error: null };
    draw();
    const answer = await claude({ type: 'claude:connect', code });
    const link = answer.ok ? (answer.data as Link) : null;
    ui.claude = link ? (link.state === 'connected' ? applySessions({ ...EMPTY_CLAUDE, link }, link.sessions, link.open) : { ...EMPTY_CLAUDE, link }) : { ...ui.claude, busy: false, error: answer.ok ? null : answer.error };
    draw();
    void claudeFollow();
  },
  async claudeDisconnect() {
    await claude({ type: 'claude:disconnect' });
    ui.claude = { ...EMPTY_CLAUDE, link: { state: 'none' } };
    draw();
  },
  claudeRetry() {
    ui.claude = { ...ui.claude, busy: true, error: null };
    draw();
    void claudeLoad();
  },
  // Not drawn again: the field already shows what was typed.
  claudeDraft: (text) => void (ui.claude.draft = text),
  async claudeSend() {
    const text = ui.claude.draft.trim();
    const shown = ui.claude.selected;
    if (!text || ui.claude.busy || ui.claude.link?.state !== 'connected' || shownSession(ui.claude)?.running) return;
    const elsewhere = shownOpen(ui.claude);
    ui.claude = { ...ui.claude, busy: true, error: null };
    drawClaude();
    // With no conversation yet, the prompt starts one (UC-37 step 3); a session open elsewhere is continued as a copy (UC-37 A11). The answer says which conversation took it.
    const answer = await claude(elsewhere ? { type: 'claude:copy', from: elsewhere.id, text } : { type: 'claude:prompt', session: shown, text });
    if (!answer.ok) {
      ui.claude = { ...ui.claude, busy: false, error: answer.error };
      if (claudeIsLost(answer.error)) return void claudeState();
      draw();
      // The conversation is gone, or one was started and did not take the prompt: the list is read again.
      return void claudeFollow();
    }
    const taken = answer.data as Prompted;
    const sent = { ...ui.claude, busy: false, draft: '' };
    // The conversation that took the prompt is shown, unless the member chose another one meanwhile.
    ui.claude = applySessions(sent.selected === shown ? selectSession(sent, taken.session) : sent, taken.sessions);
    draw();
    claudeToEnd();
    void claudeFollow();
  },
  async claudeStop() {
    const session = ui.claude.selected;
    if (session === null) return;
    const answer = await claude({ type: 'claude:stop', session });
    if (answer.ok) return;
    ui.claude = { ...ui.claude, error: answer.error };
    draw();
  },
  async claudeNew() {
    const answer = await claude({ type: 'claude:new' });
    if (!answer.ok) {
      ui.claude = { ...ui.claude, error: answer.error };
      return claudeIsLost(answer.error) ? void claudeState() : draw();
    }
    const added = answer.data as Added;
    ui.claude = applySessions(selectSession({ ...ui.claude, error: null }, added.session), added.sessions);
    draw();
    root.querySelector<HTMLElement>('[data-fid="claude-prompt"]')?.focus();
    void claudeFollow();
  },
  async claudeOpen() {
    const session = ui.claude.selected;
    if (session === null) return;
    const answer = await claude({ type: 'claude:open', session });
    ui.claude = { ...ui.claude, error: answer.ok ? null : answer.error };
    if (answer.ok) say('Shown in VS Code');
    draw();
  },
  claudeSelect(session) {
    if (session === ui.claude.selected) return;
    ui.claude = selectSession(ui.claude, session);
    draw();
    void claudeFollow();
  },
  async claudeClose(session) {
    const closing = sessionsOf(ui.claude).find((s) => s.id === session);
    if (!closing) return;
    // Closing stops Claude where it works: that is asked first.
    if (closing.running && !(await confirmIt('Close this conversation? Claude is working in it and will be stopped.'))) return;
    const closed = await claude({ type: 'claude:close', session });
    // Already gone, closed from another window: the list says what is there.
    const answer = !closed.ok && closed.error === 'no_conversation' ? await claude({ type: 'claude:sessions' }) : closed;
    if (!answer.ok) {
      ui.claude = { ...ui.claude, error: answer.error };
      return claudeIsLost(answer.error) ? void claudeState() : draw();
    }
    const lists = answer.data as { sessions: SessionInfo[]; open?: OpenSession[] };
    ui.claude = applySessions({ ...ui.claude, error: null }, lists.sessions, lists.open);
    draw();
    root.querySelector<HTMLElement>('[data-fid="claude-prompt"]')?.focus({ preventScroll: true });
    void claudeFollow();
  },
  async createSpace() {
    if (ui.space.groupId === null) return;
    const created = (await call({ type: 'space:create', groupId: ui.space.groupId, name: ui.space.name, projects: ui.space.chosen }, 'Created in GitLab')) as string[] | null;
    if (created) ui.space = { ...ui.space, created };
    draw();
  },
};

/** "The panel follows the tab": the MR open beside it, offered as one line, never switched to. */
async function followTab(): Promise<void> {
  if (ui.view !== 'panel' || !snapshot) return;
  const url = await activeMrUrl().catch(() => null);
  const key = views().find((v) => sameMr(url ?? undefined, v.links.overview))?.key ?? null;
  if (key !== ui.onTabKey) {
    ui.onTabKey = key;
    draw();
  }
}

async function load(): Promise<void> {
  const answer = await send({ type: 'snapshot' });
  snapshot = answer.snapshot;
  keepUnread();
  // A notification or the page asked to show an MR here.
  if (snapshot.focus) {
    const focus = snapshot.focus;
    await send({ type: 'focus', key: null });
    if (focus.key) {
      actions.show(focus.key, (focus.sheet as UiState['sheet']) ?? null);
      void followTab();
      return;
    }
  }
  // A read that changed nothing redraws nothing: the list, the focus and an open menu stay as they are.
  if (signature() !== drawn) draw();
  void followTab();
}

// Keys (UX section 12.7): only while a row has the focus, never while the member types.
// On the document: after Dismiss the row is gone and the focus is on the page, where Z must still undo.
document.addEventListener('keydown', (e) => {
  if (e.metaKey || e.ctrlKey || e.altKey || !snapshot) return;
  const target = e.target as HTMLElement;
  if (target.closest('[role="menu"], [role="dialog"]')) return;
  const field = target.closest('input, textarea, select');
  if (field) {
    if (e.key === 'Escape' && field instanceof HTMLInputElement && field.dataset.fid === 'filter') actions.setFilter('');
    return;
  }
  const rows = Array.from(root.querySelectorAll<HTMLElement>('[data-row]'));
  const row = target.closest<HTMLElement>('[data-row]');
  const focusRow = (r: HTMLElement | undefined) => r?.querySelector<HTMLElement>('.rowlink')?.focus();
  const done = () => (e.preventDefault(), undefined);
  if (e.key === '/') {
    const filter = root.querySelector<HTMLElement>('[data-fid="filter"]');
    if (filter) return done(), filter.focus();
    return;
  }
  if (e.key === '?') return done(), actions.keys(true);
  if (e.key === 'z' || e.key === 'Z') return ui.undo ? (done(), actions.undo()) : undefined;
  if ((e.key === 'n' || e.key === 'N') && ui.route === 'home') {
    const later = root.querySelector<HTMLElement>('[data-fid="later"]');
    if (later) return done(), later.click();
  }
  if (!row) {
    if ((e.key === 'j' || e.key === 'ArrowDown') && target === document.body) return done(), focusRow(rows[0]);
    return;
  }
  const at = rows.indexOf(row);
  const key = row.dataset.row ?? '';
  const view = views().find((v) => v.key === key);
  if (e.key === 'ArrowDown' || e.key === 'j' || e.key === 'J') return done(), focusRow(rows[Math.min(rows.length - 1, at + 1)]);
  if (e.key === 'ArrowUp' || e.key === 'k' || e.key === 'K') return done(), focusRow(rows[Math.max(0, at - 1)]);
  if (!view) return;
  const again = () => reveal(key);
  if (e.key === 'o' || e.key === 'O') return done(), actions.open(view.links.overview);
  if (e.key === 'c' || e.key === 'C') return done(), actions.open(view.links.changes);
  if (e.key === 'ArrowRight' && ui.openKey !== key && !view.dismissedAt) return done(), actions.toggle(key), again();
  if ((e.key === 'ArrowLeft' || e.key === 'Escape') && ui.openKey === key) return done(), actions.toggle(key), again();
  if ((e.key === 'm' || e.key === 'M') && row.dataset.rowid && row.querySelector('[data-menu-button]')) return done(), actions.menu(row.dataset.rowid);
  if ((e.key === 's' || e.key === 'S') && view.actions.includes('snooze') && !view.snoozedUntil) {
    const until = snapshot.commitChoices[snapshot.commitChoices.length - 1]?.by;
    if (until) return done(), void actions.snooze(view, until);
  }
  if ((e.key === 'x' || e.key === 'X') && view.actions.includes('dismiss')) return done(), void actions.dismiss(view);
  return undefined;
});

// A click outside an open menu closes it.
document.addEventListener('click', (event) => {
  if (!ui.menu) return;
  const target = event.target as HTMLElement;
  if (target.closest?.('[role="menu"], [data-menu-button]')) return;
  ui.menu = null;
  draw();
});

let pending: ReturnType<typeof setTimeout> | undefined;
onChanged(() => {
  clearTimeout(pending);
  pending = setTimeout(() => void load(), 300);
});
// As time passes the clocks move and a review becomes due soon or late: the view follows every half minute.
setInterval(() => void load(), 30_000);
onActiveMr(() => void followTab());
// VS Code's title bar and commands ask for a screen; the row a notification named is shown by load().
onGo((route) => (ROUTES.includes(route as Route) ? actions.go(route as Route) : undefined));
draw();
// The Claude tab is read once the snapshot says that it is turned on.
void load().then(() => (ui.route === 'claude' ? void claudeLoad() : undefined));
