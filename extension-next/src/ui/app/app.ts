// The side panel (?view=panel) and the full view (?view=full): one bundle, two widths (plan E3.1).
import type { Message, Snapshot } from '../../engine/service';
import type { GroupRef, ProjectRef } from '../../gitlab/port';
import { openFullView, openInGitLab, send } from '../transport';
import type { AgreementVersion } from '../../engine/agreement';
import type { AgreementCheck } from '../../engine/service';
import { agreementAside, draftOf, EMPTY_AGREEMENT_FORM, inputOf } from './agreement';
import { renderApp, type AppActions, type Route, type UiState } from './screens';

const root = document.getElementById('root') as HTMLElement;
const params = new URLSearchParams(location.search);
const ROUTES: Route[] = ['home', 'card', 'inbox', 'days', 'more', 'team', 'projects', 'agreement', 'settings', 'space'];
const initial = (location.hash.slice(1) || 'home') as Route;

let snapshot: Snapshot | null = null;
const ui: UiState = {
  view: params.get('view') === 'full' ? 'full' : 'panel',
  route: ROUTES.includes(initial) ? initial : 'home',
  tab: 'waiting',
  cardKey: null,
  sheet: null,
  busy: null,
  error: null,
  toast: null,
  onTabKey: null,
  space: { groups: null, groupId: null, projects: null, chosen: [], name: '', created: null },
  trackForm: { groups: null, groupId: null, projects: null, chosen: null },
  agreement: EMPTY_AGREEMENT_FORM,
  note: null,
};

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

const draw = () => {
  syncDraft();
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

async function call(message: Message, toast: string | null): Promise<unknown> {
  ui.busy = 'Asking GitLab…';
  ui.error = null;
  draw();
  const answer = await send(message);
  snapshot = answer.snapshot;
  ui.busy = null;
  if (answer.ok) {
    ui.sheet = null;
    say(toast);
  } else ui.error = answer.error;
  draw();
  return answer.ok ? (answer.data ?? true) : null;
}

const actions: AppActions = {
  go(route) {
    ui.route = route;
    ui.sheet = null;
    ui.error = null;
    ui.note = null;
    if (ui.view === 'full') history.replaceState(null, '', `#${route}`);
    if (route === 'inbox' && snapshot && snapshot.unread > 0) void send({ type: 'inbox:read' }).then((a) => ((snapshot = a.snapshot), draw()));
    draw();
  },
  tab(tab) {
    ui.tab = tab;
    draw();
  },
  openCard(key, sheet = null) {
    ui.route = 'card';
    ui.cardKey = key;
    ui.sheet = sheet;
    ui.error = null;
    draw();
  },
  back() {
    ui.route = 'home';
    ui.sheet = null;
    ui.error = null;
    draw();
  },
  sheet(sheet) {
    ui.sheet = sheet;
    ui.error = null;
    draw();
  },
  openMr: (view) => void openInGitLab(view.webUrl),
  openUrl: (url) => void chrome.tabs.create({ url }),
  openFull: (route) => void openFullView(route),
  refresh: () => void call({ type: 'refresh' }, 'Read from GitLab just now'),
  act: (message, toast) => void call(message, toast),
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
    if (!('name' in change)) draw();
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
  const [tab] = await chrome.tabs.query({ active: true, lastFocusedWindow: true }).catch(() => []);
  const url = tab?.url?.split(/[?#]/)[0] ?? '';
  const all = [...snapshot.waiting, ...snapshot.mine, ...snapshot.needsReviewer, ...snapshot.team];
  const key = all.find((v) => url === v.webUrl || url.startsWith(`${v.webUrl}/`))?.key ?? null;
  if (key !== ui.onTabKey) {
    ui.onTabKey = key;
    draw();
  }
}

async function load(): Promise<void> {
  const answer = await send({ type: 'snapshot' });
  snapshot = answer.snapshot;
  // A notification or the page asked to open a card here.
  if (snapshot.focus) {
    if (snapshot.focus.key) actions.openCard(snapshot.focus.key, (snapshot.focus.sheet as UiState['sheet']) ?? null);
    await send({ type: 'focus', key: null });
  }
  if (ui.route === 'space' && snapshot.spaces === null && snapshot.me) ui.space = { ...ui.space, name: ui.space.name };
  draw();
  void followTab();
}

let pending: ReturnType<typeof setTimeout> | undefined;
chrome.storage.onChanged.addListener(() => {
  clearTimeout(pending);
  pending = setTimeout(() => void load(), 300);
});
chrome.tabs.onActivated.addListener(() => void followTab());
chrome.tabs.onUpdated.addListener((_id, change) => {
  if (change.url || change.status === 'complete') void followTab();
});
draw();
void load();
