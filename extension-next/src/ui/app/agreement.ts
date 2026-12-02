// S6 Working agreement (UC-03), as in the app: an admin edits the next version and publishes it to
// team.json; everyone else reads the version in force. Without a team, the same screen is "My way
// of working", kept in this browser. The checks and the list of changes come from the service
// worker: this screen decides nothing (constitution rule 5).
import type { AgreementVersion } from '../../engine/agreement';
import type { OwnAgreement } from '../../engine/model';
import type { AgreementCheck, Snapshot } from '../../engine/service';
import type { TeamAgreement } from '../../teamspace/schemas';
import { dateText, duration } from '../../words';
import { append, h } from '../dom';
import { appName, here, keptHere } from '../host';
import type { AppActions, UiState } from './screens';

/** The fields while the admin types: text, so that an empty field is not a zero. */
export type AgreementDraft = {
  responseTargetHours: string;
  escalationBufferHours: string;
  reminderCapPerDay: string;
  sparringLimit: string;
  hintSizeLines: string;
  openReviewLimit: string;
  authorLimitOn: boolean;
  authorOpenMrLimit: string;
  digestTime: string;
  preWeekendTime: string;
  urgentLabel: string;
  projects: Record<string, string>;
};

export type AgreementForm = {
  draft: AgreementDraft | null;
  /** The version the draft started from: a newer version read from GitLab replaces an untouched draft. */
  base: number | null;
  touched: boolean;
  check: AgreementCheck | null;
  confirm: boolean;
  history: AgreementVersion[] | 'loading' | null;
};

export const EMPTY_AGREEMENT_FORM: AgreementForm = { draft: null, base: null, touched: false, check: null, confirm: false, history: null };

export function draftOf(t: TeamAgreement): AgreementDraft {
  return {
    responseTargetHours: String(t.responseTargetHours),
    escalationBufferHours: String(t.escalationBufferHours),
    reminderCapPerDay: String(t.reminderCapPerDay),
    sparringLimit: String(t.sparringLimit),
    hintSizeLines: String(t.hintSizeLines),
    openReviewLimit: String(t.openReviewLimit),
    authorLimitOn: t.authorOpenMrLimit !== null && t.authorOpenMrLimit !== undefined,
    authorOpenMrLimit: t.authorOpenMrLimit ? String(t.authorOpenMrLimit) : '',
    digestTime: t.digestTime,
    preWeekendTime: t.preWeekendTime,
    urgentLabel: t.urgentLabel,
    projects: Object.fromEntries((t.projectTargets ?? []).map((p) => [p.path, String(p.responseTargetHours)])),
  };
}

const num = (text: string): number | null => (text.trim() === '' || !Number.isFinite(Number(text)) ? null : Number(text));

/** The values to send, or the label of the first field that holds no number yet. Whether a number is allowed is the service worker's answer. */
export function inputOf(d: AgreementDraft): { input: import('../../engine/agreement').AgreementInput } | { missing: string } {
  const fields: [keyof AgreementDraft, string][] = [
    ['responseTargetHours', 'Response target'],
    ['escalationBufferHours', 'Escalation buffer'],
    ['reminderCapPerDay', 'Reminder cap'],
    ['sparringLimit', 'Sparring partner on at most'],
    ['hintSizeLines', 'Suggest a sparring partner above'],
    ['openReviewLimit', 'Open reviews per person'],
  ];
  const values: Record<string, number> = {};
  for (const [field, label] of fields) {
    const value = num(d[field] as string);
    if (value === null) return { missing: label };
    values[field] = value;
  }
  const authorOpenMrLimit = d.authorLimitOn ? num(d.authorOpenMrLimit) : null;
  if (d.authorLimitOn && authorOpenMrLimit === null) return { missing: 'Open MRs per author' };
  if (!d.digestTime) return { missing: 'Daily digest' };
  if (!d.preWeekendTime) return { missing: 'List before the weekend' };
  const projectTargets: { path: string; responseTargetHours: number }[] = [];
  for (const [path, text] of Object.entries(d.projects)) {
    if (text.trim() === '') continue;
    const value = num(text);
    if (value === null) return { missing: `${path}: response target` };
    projectTargets.push({ path, responseTargetHours: value });
  }
  return {
    input: {
      responseTargetHours: values.responseTargetHours as number,
      escalationBufferHours: values.escalationBufferHours as number,
      reminderCapPerDay: values.reminderCapPerDay as number,
      sparringLimit: values.sparringLimit as number,
      hintSizeLines: values.hintSizeLines as number,
      openReviewLimit: values.openReviewLimit as number,
      authorOpenMrLimit,
      digestTime: d.digestTime,
      preWeekendTime: d.preWeekendTime,
      urgentLabel: d.urgentLabel,
      projectTargets,
    },
  };
}

const hoursWords = (hours: number): string => duration(hours * 60);

/** The agreement as a member reads it. Words only. */
export function valueRows(t: TeamAgreement): [string, string][] {
  return [
    ['Response target', `${hoursWords(t.responseTargetHours)} of working time`],
    ['Escalation buffer', `${hoursWords(t.escalationBufferHours)} of working time`],
    ['Reminder cap per person', `${t.reminderCapPerDay} a day`],
    ['Sparring partner on at most', `${t.sparringLimit} ${t.sparringLimit === 1 ? 'ticket' : 'tickets'} at once`],
    ['Suggest a sparring partner above', `${t.hintSizeLines} changed lines`],
    ['Open reviews per person, at most', String(t.openReviewLimit)],
    ['Open MRs awaiting review per author', t.authorOpenMrLimit ? `At most ${t.authorOpenMrLimit}` : 'No limit'],
    ['Daily digest', t.digestTime],
    ['List before the weekend', `${t.preWeekendTime} on the last working day`],
    ['GitLab label for urgent MRs', t.urgentLabel],
    ...(t.projectTargets ?? []).map((p): [string, string] => [`${p.path}: response target`, `${hoursWords(p.responseTargetHours)} of working time`]),
  ];
}

const WHO_REVIEWS = 'Who reviews a ticket is the lead\'s choice, per ticket. Anyone is the default. Every duration here is working time, in each person\'s own hours.';

type FieldOptions = { type?: 'number' | 'time' | 'text'; step?: number; min?: number; max?: number; unit?: string; placeholder?: string };

function field(id: string, label: string, value: string, onInput: (value: string) => void, options: FieldOptions = {}): HTMLElement[] {
  const type = options.type ?? 'number';
  return [
    h('label', { for: id }, label, options.unit ? h('span', { class: 'small muted' }, ` ${options.unit}`) : null),
    h('input', {
      id,
      class: 'field',
      type,
      value,
      ...(type === 'number' ? { inputmode: 'decimal', step: options.step ?? 1, min: options.min, max: options.max } : {}),
      ...(options.placeholder ? { placeholder: options.placeholder } : {}),
      style: type === 'text' ? 'width:140px;text-align:left' : undefined,
      oninput: (e: Event) => onInput((e.target as HTMLInputElement).value),
    }),
  ];
}

function section(title: string, ...children: (Node | null)[]): HTMLElement {
  return h('section', { class: 'agsect' }, h('h3', {}, title), ...children);
}

/** "Changes in this draft", the refusal and Publish: redrawn on its own while the admin types, so the field keeps the focus. */
export function agreementAside(s: Snapshot, ui: UiState, a: AppActions): HTMLElement {
  const form = ui.agreement;
  const t = s.teamFile?.agreement;
  const parsed = form.draft ? inputOf(form.draft) : null;
  const missing = parsed && 'missing' in parsed ? parsed.missing : null;
  const changes = form.check?.changes ?? [];
  const refusal = form.check?.refusal ?? null;
  const blocked = !form.touched || missing !== null || refusal !== null || changes.length === 0 || form.check === null || ui.busy !== null;
  return h(
    'div',
    { class: 'panel', id: 'ag-aside', 'aria-label': 'Publish' },
    h('h3', {}, 'Changes in this draft'),
    changes.length > 0 ? h('ul', { class: 'changes', 'aria-label': 'Changes in this draft' }, ...changes.map((c) => h('li', {}, c))) : h('p', { class: 'small muted' }, 'None yet. Change a value to start a draft.'),
    missing && form.touched ? h('p', { class: 'error', role: 'alert' }, `${missing}: enter a number.`) : null,
    refusal ? h('p', { class: 'banner late', role: 'alert' }, refusal.message) : null,
    h('div', { class: 'stack', style: 'gap:8px;margin-top:12px' }, h('button', { class: 'btn primary', disabled: blocked, onclick: () => a.agreementConfirm(true) }, `Publish version ${(t?.version ?? 0) + 1}…`), form.touched ? h('button', { class: 'btn', onclick: a.agreementDiscard }, 'Discard the draft') : null),
    h('p', { class: 'small muted', style: 'margin-top:10px' }, 'The draft stays in this window until you publish it. Only you see it.'),
    h('p', { class: 'small muted', style: 'margin-top:6px' }, `The preview against the last 30 days needs the history of finished reviews. Balto in ${appName(s)} does not read it yet.`),
  );
}

function confirmSheet(s: Snapshot, ui: UiState, a: AppActions): HTMLElement | null {
  const t = s.teamFile?.agreement;
  if (!ui.agreement.confirm || !t) return null;
  const changes = ui.agreement.check?.changes ?? [];
  const members = s.people.length;
  return h(
    'div',
    { class: 'sheet-scrim', onclick: (e: Event) => e.target === e.currentTarget && a.agreementConfirm(false) },
    h(
      'div',
      { class: 'sheet', role: 'dialog', 'aria-label': `Publish version ${t.version + 1}` },
      h('h3', {}, `Publish version ${t.version + 1}`),
      h('ul', { class: 'changes', 'aria-label': 'What changes' }, ...changes.map((c) => h('li', {}, c))),
      h('p', { class: 'small', style: 'margin-top:10px' }, `Saves team.json in ${s.space?.path ?? 'the team space'}. Everyone's Balto uses it within 5 minutes, for reviews requested from now. ${members === 1 ? 'The one member reads' : `All ${members} members read`} it here; Balto does not notify them about it.`),
      h('div', { class: 'btnrow', style: 'margin-top:14px' }, h('button', { class: 'btn', onclick: () => a.agreementConfirm(false) }, 'Cancel'), h('button', { class: 'btn primary', disabled: ui.busy !== null, onclick: a.agreementPublish }, ui.busy ?? 'Publish')),
    ),
  );
}

function historyPanel(ui: UiState, a: AppActions): HTMLElement {
  const history = ui.agreement.history;
  const panel = h('div', { class: 'panel', 'aria-label': 'History of the agreement' }, h('h3', {}, 'History'));
  if (history === null) return append(panel, h('p', { class: 'small muted' }, 'Who published which version, and what it changed. Read from the commits of team.json.'), h('button', { class: 'btn', onclick: a.agreementHistory }, 'Show the history'));
  if (history === 'loading') return append(panel, h('div', { class: 'skeleton' }));
  if (history.length === 0) return append(panel, h('p', { class: 'small muted' }, 'GitLab shows no version yet.'));
  for (const v of history) {
    append(
      panel,
      h(
        'section',
        { class: 'version' },
        h('b', {}, `Version ${v.version}`),
        h('span', { class: 'small muted' }, ` · published ${dateText(v.publishedAt)} by ${v.publishedBy}`),
        v.changes.length > 0 ? h('ul', { class: 'changes' }, ...v.changes.map((c) => h('li', {}, c))) : h('p', { class: 'small muted' }, v.first ? 'The first version.' : 'Older changes are in GitLab\'s history of team.json.'),
      ),
    );
  }
  return panel;
}

function readOnly(t: TeamAgreement): HTMLElement {
  return h('div', { class: 'panel', 'aria-label': 'The agreement in force' }, h('dl', { class: 'values' }, ...valueRows(t).flatMap(([label, value]) => [h('dt', {}, label), h('dd', {}, value)])), h('p', { class: 'small muted', style: 'margin-top:10px' }, WHO_REVIEWS));
}

function editor(s: Snapshot, ui: UiState, a: AppActions): HTMLElement {
  const d = ui.agreement.draft as AgreementDraft;
  const set = (change: Partial<AgreementDraft>) => a.agreementDraft(change);
  const tracked = s.teamFile?.projects.map((p) => p.path) ?? [];
  const fields = h(
    'div',
    { class: 'panel' },
    section('Response', h('div', { class: 'kv' }, ...field('ag-responseTargetHours', 'Response target', d.responseTargetHours, (v) => set({ responseTargetHours: v }), { unit: 'working hours', step: 0.5, min: 0.5, max: 40 }), ...field('ag-escalationBufferHours', 'Escalation buffer, after a missed target', d.escalationBufferHours, (v) => set({ escalationBufferHours: v }), { unit: 'working hours', step: 0.5, min: 0, max: 40 }), ...field('ag-reminderCapPerDay', 'Reminder cap per person', d.reminderCapPerDay, (v) => set({ reminderCapPerDay: v }), { unit: 'a day', min: 1, max: 20 }))),
    section('Review plans', h('div', { class: 'kv' }, ...field('ag-sparringLimit', 'Sparring partner on at most', d.sparringLimit, (v) => set({ sparringLimit: v }), { unit: 'tickets at once', min: 1, max: 10 }), ...field('ag-hintSizeLines', 'Suggest a sparring partner above', d.hintSizeLines, (v) => set({ hintSizeLines: v }), { unit: 'changed lines', step: 50, min: 50, max: 5000 }))),
    section(
      'Load',
      h('div', { class: 'kv' }, ...field('ag-openReviewLimit', 'Open reviews per person, at most', d.openReviewLimit, (v) => set({ openReviewLimit: v }), { min: 1, max: 50 })),
      h('label', { class: 'check' }, h('input', { type: 'checkbox', checked: d.authorLimitOn, onchange: (e: Event) => { const on = (e.target as HTMLInputElement).checked; set({ authorLimitOn: on, authorOpenMrLimit: on && d.authorOpenMrLimit === '' ? '5' : d.authorOpenMrLimit }); a.agreementRedraw(); } }), 'Limit open MRs awaiting review per author'),
      d.authorLimitOn ? h('div', { class: 'kv' }, ...field('ag-authorOpenMrLimit', 'Open MRs per author, at most', d.authorOpenMrLimit, (v) => set({ authorOpenMrLimit: v }), { min: 1, max: 50 })) : null,
      d.authorLimitOn ? h('p', { class: 'small muted' }, 'A prompt, not a block: the author sees "Review before requesting more". Untested on agentic teams.') : null,
    ),
    section('Times, in Bern time', h('div', { class: 'kv' }, ...field('ag-digestTime', 'Daily digest at', d.digestTime, (v) => set({ digestTime: v }), { type: 'time' }), ...field('ag-preWeekendTime', 'List before the weekend at', d.preWeekendTime, (v) => set({ preWeekendTime: v }), { type: 'time' })), h('p', { class: 'small muted' }, 'The list before the weekend comes on the last working day of each person\'s week.')),
    tracked.length > 0
      ? section('Per project', h('p', { class: 'small muted' }, 'A project can have its own response target, for example a slower one for an archive. Leave it empty to use the team target.'), h('div', { class: 'kv' }, ...tracked.flatMap((path) => field(`ag-project-${path}`, path, d.projects[path] ?? '', (v) => set({ projects: { ...d.projects, [path]: v } }), { unit: 'working hours', step: 0.5, placeholder: `Team: ${d.responseTargetHours || '?'}` }))))
      : null,
    section('GitLab', h('div', { class: 'kv' }, ...field('ag-urgentLabel', 'Label that marks an MR urgent', d.urgentLabel, (v) => set({ urgentLabel: v }), { type: 'text' })), h('p', { class: 'small muted' }, 'An urgent review passes the reminder cap and a review session, never the working hours.')),
    h('p', { class: 'small muted' }, WHO_REVIEWS),
  );
  return ui.view === 'full' ? h('div', { class: 'agcols' }, fields, h('div', {}, agreementAside(s, ui, a))) : h('div', {}, fields, agreementAside(s, ui, a));
}

/** "My way of working": the agreement of one person without a team, kept in this browser. */
function ownWay(s: Snapshot, ui: UiState, a: AppActions): HTMLElement {
  const o = s.own;
  const panel = h(
    'div',
    { class: 'panel' },
    section('Response', h('div', { class: 'kv' }, ...field('own-responseTargetHours', 'Response target', String(o.responseTargetHours), () => undefined, { unit: 'working hours', step: 0.5, min: 0.5, max: 40 }), ...field('own-escalationBufferHours', 'Escalation buffer, after a missed target', String(o.escalationBufferHours), () => undefined, { unit: 'working hours', step: 0.5, min: 0, max: 40 }), ...field('own-reminderCapPerDay', 'Reminders a day, at most', String(o.reminderCapPerDay), () => undefined, { min: 1, max: 20 }))),
    section('Times, in Bern time', h('div', { class: 'kv' }, ...field('own-digestTime', 'Daily digest at', o.digestTime, () => undefined, { type: 'time' }), ...field('own-preWeekendTime', 'List before the weekend at', o.preWeekendTime, () => undefined, { type: 'time' }))),
    section('GitLab', h('div', { class: 'kv' }, ...field('own-urgentLabel', 'Label that marks an MR urgent', o.urgentLabel, () => undefined, { type: 'text' }))),
  );
  const save = () => {
    const value = (id: string) => (panel.querySelector(`#own-${id}`) as HTMLInputElement).value;
    const own: OwnAgreement = { responseTargetHours: Number(value('responseTargetHours')), escalationBufferHours: Number(value('escalationBufferHours')), reminderCapPerDay: Number(value('reminderCapPerDay')), digestTime: value('digestTime'), preWeekendTime: value('preWeekendTime'), urgentLabel: value('urgentLabel') };
    a.act({ type: 'settings', own }, keptHere(s));
  };
  return h(
    'div',
    { class: 'stack' },
    h('h2', {}, 'My way of working'),
    h('p', { class: 'muted' }, `Only my merge requests: these values are kept in ${here(s)}. When you join a team, its working agreement replaces them.`),
    panel,
    h('div', { class: 'btnrow' }, h('button', { class: 'btn primary', style: 'flex:none', disabled: ui.busy !== null, onclick: save }, 'Save'), h('button', { class: 'btn', style: 'flex:none', onclick: () => a.act({ type: 'settings', own: null }, 'Back to the defaults') }, 'Use the defaults')),
    h('p', { class: 'small muted' }, 'Your working hours, time off and availability are under Days.'),
    ui.error ? h('p', { class: 'error', role: 'alert' }, ui.error) : null,
  );
}

export function agreementScreen(s: Snapshot, ui: UiState, a: AppActions): HTMLElement {
  const t = s.teamFile?.agreement;
  if (s.mode !== 'team') return ownWay(s, ui, a);
  if (!t) return h('div', { class: 'stack' }, h('h2', {}, 'Working agreement'), h('p', { class: 'banner' }, s.spaceFailure ?? 'team.json has not been read from GitLab yet.'));
  const admin = Boolean(s.space?.admin);
  return h(
    'div',
    { class: 'stack' },
    h('h2', {}, 'Working agreement'),
    h('p', { class: 'muted' }, `Version ${t.version} · published ${dateText(t.publishedAt)} by ${t.publishedBy}`),
    ui.note ? h('p', { class: 'banner', role: 'status' }, ui.note) : null,
    admin && ui.agreement.draft ? editor(s, ui, a) : readOnly(t),
    admin ? null : h('p', { class: 'small muted' }, 'Admins of the team space, its Maintainers and Owners in GitLab, change the agreement.'),
    historyPanel(ui, a),
    ui.error ? h('p', { class: 'error', role: 'alert' }, ui.error) : null,
    confirmSheet(s, ui, a),
  );
}
