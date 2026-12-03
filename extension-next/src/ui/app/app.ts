// The side panel (?view=panel) and the full view (?view=full): one bundle, two widths (plan E3.1).
// It keeps what is open (details, a menu, a sheet, the sections) and passes clicks and keys on.
import type { AgreementVersion } from '../../engine/agreement';
import type { MrView } from '../../engine/model';
import type { AgreementCheck, Answer, Message, Snapshot } from '../../engine/service';
import { stageOf } from '../../engine/tree';
import { sameMr } from '../../gitlab/links';
import type { GroupRef, ProjectRef } from '../../gitlab/port';
import { dayAndTime } from '../../words';
import { focusMenu } from '../menu';
import { appName } from '../host';
import { activeMrUrl, askGitLabToken, confirmIt, copyText, onActiveMr, onChanged, onGo, openFullView, openInGitLab, routeChanged, send, viewStart } from '../transport';
import { agreementAside, draftOf, EMPTY_AGREEMENT_FORM, inputOf } from './agreement';
import { renderApp, type AppActions, type Route, type UiState } from './screens';

const root = document.getElementById('root') as HTMLElement;
const start = viewStart();
const ROUTES: Route[] = ['home', 'tree', 'inbox', 'days', 'more', 'team', 'projects', 'agreement', 'settings', 'space'];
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
  inboxEarlier: null,
  busy: null,
  error: null,
  toast: null,
  onTabKey: null,
  space: { groups: null, groupId: null, projects: null, chosen: [], name: '', created: null },
  trackForm: { groups: null, groupId: null, projects: null, chosen: null },
  agreement: EMPTY_AGREEMENT_FORM,
  note: null,
};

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

/** What the last drawing showed: a read that changed nothing redraws nothing (plan E4b.3). */
let drawn = '';
const signature = (): string => JSON.stringify(snapshot, (key, value: unknown) => (key === 'now' || key === 'commitChoices' ? undefined : value));

const draw = () => {
  syncDraft();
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

/** The Inbox's unread dots stay while the member looks at it, although it is marked read at once. */
let unreadKept: Set<string> | null = null;
function keepUnread(): void {
  if (!snapshot || !unreadKept || ui.route !== 'inbox') return;
  for (const group of snapshot.inbox) if (unreadKept.has(group.mr ?? group.entries[0]?.id ?? '')) group.unread = true;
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
    if (route === 'inbox' && snapshot && snapshot.unread > 0) {
      unreadKept = new Set(snapshot.inbox.filter((g) => g.unread).map((g) => g.mr ?? g.entries[0]?.id ?? ''));
      void send({ type: 'inbox:read' }).then((a) => ((snapshot = a.snapshot), keepUnread(), draw()));
    }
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
void load();
