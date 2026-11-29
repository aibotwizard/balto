// X2 Side panel and X5 Full view (UX sections 5 and 8): one set of screens at two widths. The side
// panel shows them Compact with a bottom bar; the full view Expanded with a sidebar.
import type { MrView } from '../../engine/model';
import type { PersonRow, Snapshot } from '../../engine/service';
import type { GroupRef, ProjectRef } from '../../gitlab/port';
import type { MemberFile } from '../../teamspace/schemas';
import { ago, dateText, dayAndTime, duration, firstName, hostOf, timeOfDay } from '../../words';
import { append, applyTheme, avatar, chip, h, holderWords, metaLine, mount, mrRow, STATE_WORDS } from '../dom';
import { agreementScreen, type AgreementDraft, type AgreementForm } from './agreement';

export type Route = 'home' | 'card' | 'inbox' | 'days' | 'more' | 'team' | 'projects' | 'agreement' | 'settings' | 'space';
export type Sheet = null | 'commit' | 'cant' | 'reassign' | 'someone';

export type SpaceForm = { groups: GroupRef[] | null; groupId: number | null; projects: ProjectRef[] | null; chosen: string[]; name: string; created: string[] | null };

export type UiState = {
  view: 'panel' | 'full';
  route: Route;
  tab: 'waiting' | 'mine' | 'team';
  cardKey: string | null;
  sheet: Sheet;
  busy: string | null;
  error: string | null;
  toast: string | null;
  onTabKey: string | null;
  space: SpaceForm;
  trackForm: { groups: GroupRef[] | null; groupId: number | null; projects: ProjectRef[] | null; chosen: string[] | null };
  agreement: AgreementForm;
  /** A note that stays on the screen until the member leaves it, such as "Version 4 is published". */
  note: string | null;
};

export type AppActions = {
  go(route: Route): void;
  tab(tab: UiState['tab']): void;
  openCard(key: string, sheet?: Sheet): void;
  back(): void;
  sheet(sheet: Sheet): void;
  openMr(view: MrView): void;
  openUrl(url: string): void;
  openFull(route: Route): void;
  refresh(): void;
  act(message: Parameters<typeof import('../transport').send>[0], toast: string): void;
  loadGroups(form: 'space' | 'track'): void;
  pickGroup(form: 'space' | 'track', groupId: number): void;
  setSpaceForm(change: Partial<SpaceForm>): void;
  setTrack(chosen: string[]): void;
  createSpace(): void;
  /** The working agreement's editor (S6). */
  agreementDraft(change: Partial<AgreementDraft>): void;
  agreementRedraw(): void;
  agreementConfirm(open: boolean): void;
  agreementDiscard(): void;
  agreementPublish(): void;
  agreementHistory(): void;
};

const NAV: { route: Route; icon: string; label: string; team?: boolean }[] = [
  { route: 'home', icon: '⌂', label: 'Home' },
  { route: 'inbox', icon: '✉', label: 'Inbox' },
  { route: 'days', icon: '▦', label: 'Days' },
  { route: 'team', icon: '☺', label: 'Team', team: true },
  { route: 'projects', icon: '▤', label: 'Projects', team: true },
  { route: 'agreement', icon: '§', label: 'Agreement' },
  { route: 'settings', icon: '⚙', label: 'Settings' },
];

const allViews = (s: Snapshot): MrView[] => [...s.waiting, ...s.mine, ...s.needsReviewer, ...s.team];
const me = (s: Snapshot) => s.me?.username ?? '';

function readLine(s: Snapshot, a: AppActions): HTMLElement {
  return h('p', { class: 'small muted', style: 'margin-top:12px' }, `Read from ${hostOf(s.base)} ${ago(s.readAt, s.now)} · `, h('button', { class: 'link', onclick: a.refresh }, 'Refresh'));
}

function list(s: Snapshot, views: MrView[], a: AppActions, empty: string, showHolder = false): HTMLElement {
  if (views.length === 0) return h('p', { class: 'banner' }, empty);
  return h('div', { class: 'card', role: 'list' }, ...views.map((v) => mrRow(v, { me: me(s), onOpen: () => a.openCard(v.key), showHolder })));
}

function home(s: Snapshot, ui: UiState, a: AppActions): HTMLElement {
  const root = h('div', { class: 'stack' });
  if (s.unreachableSince) append(root, h('p', { class: 'banner late' }, `GitLab cannot be reached. Showing what was read ${ago(s.readAt, s.now)}.`));
  if (s.spaceFailure) append(root, h('p', { class: 'banner' }, `${s.spaceFailure} Showing only your MRs.`));
  if (s.offUntil) append(root, h('p', { class: 'small muted' }, `You are off until ${dayAndTime(s.offUntil)}. Clocks are paused.`));
  // UC-03 A1: a prompt, not a block.
  if (s.authorLimit) append(root, h('p', { class: 'banner', role: 'status' }, h('b', {}, 'Review before requesting more. '), `${s.authorLimit.open} of your MRs wait for review; your team agreed on at most ${s.authorLimit.limit}. `, ui.view === 'panel' ? h('button', { class: 'link', onclick: () => a.tab('waiting') }, 'See what waits on you') : null));
  const onTab = ui.onTabKey ? allViews(s).find((v) => v.key === ui.onTabKey) : undefined;
  if (onTab && ui.view === 'panel') append(root, h('p', { class: 'banner' }, `You are on !${onTab.iid} · `, h('button', { class: 'link', onclick: () => a.openCard(onTab.key) }, 'Open its card')));
  const needs = s.needsReviewer;
  if (ui.view === 'full') {
    append(
      root,
      h('div', { class: 'cols' }, h('div', {}, h('div', { class: 'sect' }, h('h2', {}, 'Waiting on me'), h('span', { class: 'count' }, String(s.waiting.length))), list(s, s.waiting, a, 'Nothing is waiting on you.')), h('div', {}, h('div', { class: 'sect' }, h('h2', {}, 'My MRs'), h('span', { class: 'count' }, String(s.mine.length))), list(s, s.mine, a, 'You have no open MRs.', true))),
      s.mode === 'team' ? h('div', {}, h('div', { class: 'sect' }, h('h2', {}, 'Needs reviewer'), h('span', { class: 'count' }, String(needs.length))), list(s, needs, a, 'Every MR has a reviewer.')) : null,
      s.mode === 'team' ? h('div', {}, h('div', { class: 'sect' }, h('h2', {}, 'The team\'s other MRs'), h('span', { class: 'count' }, String(s.team.length))), list(s, s.team, a, 'Nothing else is open.', true)) : null,
    );
  } else {
    const tabs: [UiState['tab'], string, number][] = [['waiting', 'Waiting', s.waiting.length], ['mine', 'Mine', s.mine.length]];
    if (s.mode === 'team') tabs.push(['team', 'Team', needs.length + s.team.length]);
    append(root, h('div', { class: 'seg', role: 'tablist' }, ...tabs.map(([k, label, n]) => h('button', { role: 'tab', 'aria-selected': String(ui.tab === k), onclick: () => a.tab(k) }, `${label} ${n}`))));
    if (ui.tab === 'waiting') {
      append(root, list(s, s.waiting, a, 'Nothing is waiting on you.'));
      if (s.waiting.length === 0 && needs.length > 0) append(root, h('div', { class: 'sect' }, h('h3', {}, 'Needs reviewer'), h('span', { class: 'count' }, String(needs.length))), list(s, needs, a, ''));
    } else if (ui.tab === 'mine') append(root, list(s, s.mine, a, 'You have no open MRs.', true));
    else append(root, h('div', { class: 'sect' }, h('h3', {}, 'Needs reviewer'), h('span', { class: 'count' }, String(needs.length))), list(s, needs, a, 'Every MR has a reviewer.'), h('div', { class: 'sect' }, h('h3', {}, 'Everything else'), h('span', { class: 'count' }, String(s.team.length))), list(s, s.team, a, 'Nothing else is open.', true));
  }
  append(
    root,
    s.session
      ? h('p', { class: 'banner' }, `Review session until ${timeOfDay(s.session.until)}. Reminders are held. `, h('button', { class: 'link', onclick: () => a.act({ type: 'session', minutes: null }, 'Session ended') }, 'End session'))
      : s.waiting.length > 0
        ? h('button', { class: 'link', style: 'align-self:flex-start', onclick: () => a.act({ type: 'session', minutes: 90 }, 'Reminders are held for 90 minutes') }, 'Start a review session')
        : null,
    readLine(s, a),
  );
  return root;
}

function primaryButtons(s: Snapshot, v: MrView, ui: UiState, a: AppActions): HTMLElement[] {
  const busy = ui.busy !== null;
  const out: HTMLElement[] = [];
  const next = v.suggestion ? firstName(v.suggestion.name) : null;
  for (const action of v.actions) {
    if (action === 'review') out.push(h('button', { class: 'btn primary full gitlab-mark', onclick: () => a.openMr(v) }, 'Review in GitLab'));
    if (action === 'answer') out.push(h('button', { class: 'btn primary full gitlab-mark', onclick: () => a.openMr(v) }, 'Answer the review in GitLab'));
    if (action === 'open') out.push(h('button', { class: 'btn full gitlab-mark', onclick: () => a.openMr(v) }, 'Open in GitLab'));
    if (action === 'take') out.push(h('button', { class: 'btn primary full gitlab-mark', disabled: busy, onclick: () => a.act({ type: 'act', act: 'take', key: v.key, username: me(s) }, `You are the reviewer of !${v.iid} in GitLab now`) }, 'Take it in GitLab'));
    if (action === 'set_reviewer' && v.suggestion) {
      const who = v.suggestion.username;
      out.push(h('button', { class: 'btn primary full gitlab-mark', disabled: busy, onclick: () => a.act({ type: 'act', act: 'set_reviewer', key: v.key, username: who }, `${next} is the reviewer of !${v.iid} in GitLab now`) }, `Set ${next} as reviewer in GitLab`));
      if (s.mode === 'team') out.push(h('button', { class: 'link', style: 'align-self:flex-start', onclick: () => a.sheet('someone') }, 'Someone else'));
    }
    if (action === 'reassign' && v.suggestion) out.push(h('button', { class: 'btn primary full gitlab-mark', disabled: busy, onclick: () => a.sheet('reassign') }, `Reassign to ${next}`));
  }
  const second: HTMLElement[] = [];
  if (v.actions.includes('commit')) second.push(h('button', { class: 'btn', onclick: () => a.sheet('commit') }, 'Commit to a time'));
  if (v.actions.includes('cant_review')) second.push(h('button', { class: 'btn', onclick: () => a.sheet('cant') }, 'Can\'t review'));
  if (second.length > 0) out.push(h('div', { class: 'btnrow' }, ...second));
  if (v.actions.includes('snooze')) {
    const later = s.commitChoices[s.commitChoices.length - 1];
    if (v.snoozedUntil) out.push(h('button', { class: 'link', style: 'align-self:flex-start', onclick: () => a.act({ type: 'act', act: 'snooze', key: v.key, until: null }, 'Back in your list') }, `Snoozed until ${dayAndTime(v.snoozedUntil)} · Undo`));
    else if (later) out.push(h('button', { class: 'link', style: 'align-self:flex-start', onclick: () => a.act({ type: 'act', act: 'snooze', key: v.key, until: later.by }, `Hidden until ${dayAndTime(later.by)}`) }, `Snooze until ${dayAndTime(later.by)}`));
  }
  return out;
}

function sheetView(s: Snapshot, v: MrView, ui: UiState, a: AppActions): HTMLElement | null {
  if (!ui.sheet) return null;
  const body = h('div', { class: 'sheet', role: 'dialog', 'aria-label': 'Balto' });
  const close = h('button', { class: 'btn', onclick: () => a.sheet(null) }, 'Cancel');
  const next = v.suggestion;
  if (ui.sheet === 'commit') {
    append(body, h('h3', {}, `When will you answer !${v.iid}?`), ...s.commitChoices.map((c) => h('button', { class: 'opt', disabled: ui.busy !== null, onclick: () => a.act({ type: 'act', act: 'commit', key: v.key, by: c.by }, s.mode === 'team' ? 'Saved for your team' : 'Kept in this browser') }, c.label, h('span', {}, dayAndTime(c.by)))), close);
  } else if (ui.sheet === 'cant') {
    const reasons = h('div', { class: 'radio', role: 'radiogroup', 'aria-label': 'Why, optional' }, ...[['no_capacity', 'No time'], ['wrong_person', 'Wrong person for it'], ['away', 'I am away']].map(([value, label]) => h('label', {}, h('input', { type: 'radio', name: 'reason', value: value ?? '' }), h('span', {}, label ?? ''))));
    const wrong = () => (body.querySelector('input[name="reason"]:checked') as HTMLInputElement | null)?.value === 'wrong_person';
    append(
      body,
      h('h3', {}, `Hand off !${v.iid}`),
      h('p', { class: 'small muted' }, 'Why, optional. Only "Wrong person" is kept, so Balto does not name you for it again.'),
      reasons,
      next ? h('p', {}, `${firstName(next.name)} is next: ${next.today} ${next.today === 1 ? 'review' : 'reviews'} today, ${next.week} this week.`) : h('p', { class: 'small muted' }, s.mode === 'team' ? 'Nobody else can take it now.' : 'Balto has no team to suggest from.'),
      next
        ? h('button', { class: 'btn primary full gitlab-mark', disabled: ui.busy !== null, onclick: () => a.act({ type: 'act', act: 'hand_off', key: v.key, username: next.username, wrongPerson: wrong() }, `${firstName(next.name)} is the reviewer of !${v.iid} in GitLab now`) }, `Hand off to ${firstName(next.name)} in GitLab`)
        : h('button', { class: 'btn primary full gitlab-mark', disabled: ui.busy !== null, onclick: () => a.act({ type: 'act', act: 'hand_off', key: v.key, username: null, wrongPerson: wrong() }, `You are no longer a reviewer of !${v.iid}`) }, 'Remove me as reviewer in GitLab'),
      close,
    );
  } else if (ui.sheet === 'reassign' && next) {
    const holder = v.holders[0] ? firstName(v.holders[0].name) : 'The reviewer';
    append(body, h('h3', {}, `Reassign !${v.iid} to ${firstName(next.name)}?`), h('p', {}, `${holder}'s Balto will show that ${firstName(next.name)} took over.`), h('button', { class: 'btn primary full gitlab-mark', disabled: ui.busy !== null, onclick: () => a.act({ type: 'act', act: 'reassign', key: v.key, username: next.username }, `${firstName(next.name)} is the reviewer of !${v.iid} in GitLab now`) }, `Reassign to ${firstName(next.name)} in GitLab`), close);
  } else if (ui.sheet === 'someone') {
    const people = s.people.filter((p) => p.role !== 'other' && p.username !== v.author.username);
    append(body, h('h3', {}, `Who reviews !${v.iid}?`), ...people.map((p) => h('button', { class: 'opt', disabled: ui.busy !== null, onclick: () => a.act({ type: 'act', act: 'set_reviewer', key: v.key, username: p.username }, `${firstName(p.name)} is the reviewer of !${v.iid} in GitLab now`) }, p.name, h('span', {}, `${p.openReviews} open · ${availabilityWords(p)}`))), close);
  } else return null;
  if (ui.error) append(body, h('p', { class: 'error', role: 'alert' }, ui.error));
  return h('div', { class: 'sheet-scrim', onclick: (e: Event) => e.target === e.currentTarget && a.sheet(null) }, body);
}

function card(s: Snapshot, ui: UiState, a: AppActions): HTMLElement {
  const v = allViews(s).find((x) => x.key === ui.cardKey);
  const back = h('button', { class: 'link', onclick: a.back }, '‹ Back');
  if (!v) return h('div', { class: 'stack' }, back, h('p', { class: 'banner' }, 'This MR is no longer open, or Balto no longer shows it.'));
  const holderIsMe = v.onMe;
  const why =
    v.state === 'needs_reviewer'
      ? v.suggestion
        ? `${firstName(v.suggestion.name)} is next: ${v.suggestion.today} ${v.suggestion.today === 1 ? 'review' : 'reviews'} today, ${v.suggestion.week} this week.`
        : 'Nobody holds it.'
      : v.state === 'with_author' && v.role === 'author'
        ? 'When you are done, re-request the review in GitLab\'s Reviewers list.'
        : null;
  const root = h(
    'div',
    { class: 'stack mrcard' },
    back,
    h('h2', {}, h('b', {}, `!${v.iid} `), v.title),
    h('p', { class: 'small muted' }, metaLine(v), v.pipeline === 'success' ? ' · ✓ pipeline' : v.pipeline === 'failed' ? ' · ✕ pipeline' : '', ` · Round ${v.round}`, v.urgent ? ' · urgent' : ''),
    h('div', { class: 'holder' }, avatar(v.holders[0] && v.state !== 'needs_reviewer' ? v.holders[0] : null), h('div', { class: 'grow' }, h('b', {}, holderIsMe ? 'You hold it' : `${holderWords(v, me(s))} ${v.holders.length > 1 ? 'hold' : 'holds'} it`), h('span', { class: 'small muted' }, STATE_WORDS[v.state] ?? v.state)), chip(v)),
    why ? h('p', {}, why) : null,
    ...primaryButtons(s, v, ui, a),
    v.heldMinutes > 0 ? h('p', { class: 'small muted' }, `Held for ${duration(v.heldMinutes)} of working time.`) : null,
    h('p', { class: 'small muted' }, `Last changed in GitLab ${ago(v.readAt, s.now)}.`),
  );
  if (ui.error && !ui.sheet) append(root, h('p', { class: 'error', role: 'alert' }, ui.error));
  return root;
}

function inbox(s: Snapshot, a: AppActions): HTMLElement {
  if (s.inbox.length === 0) return h('div', { class: 'stack' }, h('h2', {}, 'Inbox'), h('p', { class: 'banner' }, 'Nothing was shown in the last 14 days.'));
  const views = allViews(s);
  return h(
    'div',
    { class: 'stack' },
    h('h2', {}, 'Inbox'),
    h('p', { class: 'small muted' }, 'What Balto showed you in the last 14 days, kept in this browser.'),
    h(
      'div',
      { class: 'card list' },
      ...s.inbox.map((e) => {
        const v = e.mr ? views.find((x) => x.key === e.mr) : undefined;
        return h('button', { class: 'item', onclick: () => (v ? a.openCard(v.key) : a.go('home')) }, h('span', { class: 'grow' }, h('b', {}, e.title), h('span', { class: 'small muted' }, `${e.message} · ${ago(e.at, s.now)}${v ? ` · now: ${STATE_WORDS[v.state] ?? v.state}` : e.mr ? ' · no longer open' : ''}`)), e.read ? null : h('span', { class: 'tag' }, 'new'));
      }),
    ),
  );
}

const DAYS: [keyof MemberFile['workingHours'], string][] = [['mon', 'Mon'], ['tue', 'Tue'], ['wed', 'Wed'], ['thu', 'Thu'], ['fri', 'Fri'], ['sat', 'Sat'], ['sun', 'Sun']];

function bernMidnight(date: string): string {
  // A date typed in the form, at 00:00 in Bern. Bern is UTC+1 in winter and UTC+2 in summer.
  const guess = new Date(`${date}T00:00:00+01:00`);
  const hour = Number(new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/Zurich', hour: '2-digit', hour12: false }).format(guess));
  return new Date(guess.getTime() - (hour % 24) * 3600_000).toISOString();
}

function days(s: Snapshot, ui: UiState, a: AppActions): HTMLElement {
  const saved = s.mode === 'team' ? 'Saved for your team' : 'Kept in this browser';
  const hours = h('div', { class: 'panel' }, h('h3', {}, 'My working hours, Bern time'));
  for (const [day, label] of DAYS) {
    const value = s.myFile.workingHours[day];
    append(hours, h('div', { class: 'hourrow' }, h('label', { class: 'line' }, h('input', { type: 'checkbox', name: `on-${day}`, checked: Boolean(value) }), label), h('input', { class: 'field time', type: 'time', name: `from-${day}`, value: value?.from ?? '08:00', 'aria-label': `${label} from` }), h('span', { class: 'muted' }, 'to'), h('input', { class: 'field time', type: 'time', name: `to-${day}`, value: value?.to ?? '17:00', 'aria-label': `${label} to` })));
  }
  append(
    hours,
    h(
      'button',
      {
        class: 'btn',
        disabled: ui.busy !== null,
        onclick: (e: Event) => {
          const panel = (e.target as HTMLElement).closest('.panel') as HTMLElement;
          const val = (name: string) => (panel.querySelector(`[name="${name}"]`) as HTMLInputElement).value;
          const workingHours: MemberFile['workingHours'] = {};
          for (const [day] of DAYS) if ((panel.querySelector(`[name="on-${day}"]`) as HTMLInputElement).checked) workingHours[day] = { from: val(`from-${day}`), to: val(`to-${day}`) };
          a.act({ type: 'hours', workingHours }, saved);
        },
      },
      'Save hours',
    ),
  );
  const timeOff = h('div', { class: 'panel' }, h('h3', {}, 'Time off'), h('p', { class: 'small muted' }, 'No reason is asked or kept. Your team sees only that you are off.'));
  const list = h('div', { class: 'list' });
  s.myFile.timeOff.forEach((t, i) => append(list, h('div', { class: 'item' }, h('span', { class: 'grow' }, h('b', {}, `${dateText(t.from)} – ${dateText(new Date(Date.parse(t.to) - 1).toISOString())}`)), h('button', { class: 'btn sm', onclick: () => a.act({ type: 'timeoff:remove', index: i }, saved) }, 'Remove'))));
  if (s.myFile.timeOff.length === 0) append(list, h('p', { class: 'small muted' }, 'None planned.'));
  append(
    timeOff,
    list,
    h(
      'div',
      { class: 'btnrow', style: 'margin-top:8px;align-items:center' },
      h('label', { class: 'line small' }, 'From', h('input', { class: 'field', type: 'date', name: 'off-from', style: 'width:auto' })),
      h('label', { class: 'line small' }, 'to', h('input', { class: 'field', type: 'date', name: 'off-to', style: 'width:auto' })),
      h(
        'button',
        {
          class: 'btn',
          style: 'flex:none',
          disabled: ui.busy !== null,
          onclick: (e: Event) => {
            const panel = (e.target as HTMLElement).closest('.panel') as HTMLElement;
            const from = (panel.querySelector('[name="off-from"]') as HTMLInputElement).value;
            const to = (panel.querySelector('[name="off-to"]') as HTMLInputElement).value || from;
            if (!from) return;
            const end = new Date(Date.parse(`${to}T12:00:00Z`) + 24 * 3600_000).toISOString().slice(0, 10);
            a.act({ type: 'timeoff:add', from: bernMidnight(from), to: bernMidnight(end) }, saved);
          },
        },
        'Add time off',
      ),
    ),
  );
  const av = s.myFile.availability;
  const availability = h(
    'div',
    { class: 'panel' },
    h('h3', {}, 'Availability'),
    h(
      'div',
      { class: 'radio' },
      ...([['available', 'Available'], ['at_capacity', 'At capacity'], ['away', 'Away']] as const).map(([value, label]) => h('label', {}, h('input', { type: 'radio', name: 'availability', value, checked: av.state === value, onchange: () => a.act({ type: 'availability', availability: { state: value, until: null } }, saved) }), h('span', {}, label))),
    ),
    h('p', { class: 'small muted', style: 'margin-top:6px' }, av.state === 'at_capacity' ? 'Balto does not suggest you for new reviews.' : av.state === 'away' ? 'No clock runs and nothing is sent to you.' : 'Balto may suggest you for reviews.'),
  );
  return h('div', { class: 'stack' }, h('h2', {}, 'Days'), hours, timeOff, availability, ui.error ? h('p', { class: 'error', role: 'alert' }, ui.error) : null);
}

function availabilityWords(p: PersonRow): string {
  if (!p.usesBalto) return 'Not yet: gets no reminders';
  if (p.availability === 'away') return p.awayUntil ? `Away until ${dateText(p.awayUntil)}` : 'Away';
  if (p.availability === 'at_capacity') return 'At capacity';
  return 'Available';
}

function team(s: Snapshot): HTMLElement {
  if (s.mode !== 'team') return h('div', { class: 'stack' }, h('h2', {}, 'Team'), h('p', { class: 'banner' }, 'Only my merge requests: there is no team. Add a team space in Settings.'));
  return h(
    'div',
    { class: 'stack' },
    h('h2', {}, 'Team'),
    h('p', { class: 'small muted' }, `The people of ${s.space?.path} in GitLab. Maintainers and owners are Balto's admins.`),
    h(
      'div',
      { class: 'card list' },
      ...s.people.map((p) =>
        h(
          'div',
          { class: 'item' },
          avatar(p),
          h('span', { class: 'grow' }, h('b', {}, `${p.name}${p.username === me(s) ? ' · you' : ''}`), h('span', { class: 'small muted' }, `${p.role === 'admin' ? 'Admin' : p.role === 'developer' ? 'Developer' : 'Cannot review'} · ${p.openReviews} open ${p.openReviews === 1 ? 'review' : 'reviews'}${p.fileError ? ' · their Balto file cannot be read' : ''}`)),
          h('span', { class: `tag ${p.usesBalto ? '' : 'no'}` }, availabilityWords(p)),
        ),
      ),
    ),
    s.base && s.space ? h('a', { class: 'link gitlab-mark', href: `${s.base}/${s.space.path}/-/project_members`, target: '_blank', rel: 'noreferrer' }, 'Manage people in GitLab') : null,
  );
}

function projects(s: Snapshot, ui: UiState, a: AppActions): HTMLElement {
  if (s.mode !== 'team') return h('div', { class: 'stack' }, h('h2', {}, 'Projects'), h('p', { class: 'banner' }, 'Alone, Balto shows the MRs of every project where you review or wrote one.'));
  const tracked = s.teamFile?.projects.map((p) => p.path) ?? [];
  const views = allViews(s);
  const root = h(
    'div',
    { class: 'stack' },
    h('h2', {}, 'Projects'),
    h('div', { class: 'card list' }, ...(tracked.length ? tracked.map((path) => h('div', { class: 'item' }, h('span', { class: 'grow' }, h('b', {}, path), h('span', { class: 'small muted' }, `${views.filter((v) => v.projectPath === path).length} open MRs`)), h('span', { class: 'tag' }, 'Tracked'))) : [h('p', { class: 'item muted' }, 'No project is tracked yet.')])),
  );
  if (!s.space?.admin) return append(root, h('p', { class: 'small muted' }, 'Only admins change this list. It is saved in team.json.'));
  const form = ui.trackForm;
  const panel = h('div', { class: 'panel' }, h('h3', {}, 'Track a project'));
  if (!form.groups) append(panel, h('button', { class: 'btn', onclick: () => a.loadGroups('track') }, 'Choose from my GitLab groups'));
  else {
    append(panel, h('select', { class: 'field', 'aria-label': 'GitLab group', onchange: (e: Event) => a.pickGroup('track', Number((e.target as HTMLSelectElement).value)) }, h('option', { value: '' }, 'Choose a group'), ...form.groups.map((g) => h('option', { value: String(g.id), selected: g.id === form.groupId }, g.fullPath))));
    const chosen = form.chosen ?? tracked;
    for (const p of form.projects ?? []) append(panel, h('label', { class: 'check' }, h('input', { type: 'checkbox', checked: chosen.includes(p.path), onchange: (e: Event) => a.setTrack((e.target as HTMLInputElement).checked ? [...chosen, p.path] : chosen.filter((x) => x !== p.path)) }), p.path));
    if (form.projects) append(panel, h('button', { class: 'btn primary', disabled: ui.busy !== null, onclick: () => a.act({ type: 'team:projects', paths: chosen }, 'Saved for your team') }, 'Save the projects'));
  }
  return append(root, panel, ui.error ? h('p', { class: 'error', role: 'alert' }, ui.error) : null);
}

const THEMES: [UiThemeChoice, string][] = [['system', 'Like the system'], ['light', 'Light'], ['dark', 'Dark']];
type UiThemeChoice = Snapshot['theme'];

function notificationsPanel(s: Snapshot, a: AppActions): HTMLElement {
  const n = s.notifications;
  const denied = n.permission !== 'granted';
  const times = s.teamFile?.agreement ?? { digestTime: s.own.digestTime, preWeekendTime: s.own.preWeekendTime };
  const pref = (key: keyof Snapshot['notifications']['prefs'], label: string, hint?: string) =>
    h('label', { class: 'check' }, h('input', { type: 'checkbox', name: `pref-${key}`, checked: n.prefs[key], onchange: (e: Event) => a.act({ type: 'settings', prefs: { [key]: (e.target as HTMLInputElement).checked } }, 'Saved in this browser') }), h('span', {}, label, hint ? h('span', { class: 'small muted', style: 'display:block' }, hint) : null));
  return h(
    'div',
    { class: 'panel', 'aria-label': 'Notifications' },
    h('h3', {}, 'Notifications on the desktop'),
    h('p', { class: 'small muted' }, 'Balto\'s reminders are your computer\'s own notifications: Chrome hands them to macOS, Windows or Linux. They come while Chrome runs, also with no Chrome window open, and only within your working hours.'),
    denied ? h('p', { class: 'banner late', style: 'margin-top:8px' }, 'Chrome blocks Balto\'s notifications. Allow them for Chrome in your system settings, then reload Balto in chrome://extensions. The icon\'s number and the inbox keep working.') : h('p', { style: 'margin-top:8px' }, h('span', { class: 'tag' }, 'Chrome allows them')),
    h('p', { class: `banner ${n.status.going ? 'going' : ''}`, role: 'status', 'aria-label': 'Right now', style: 'margin-top:8px' }, h('b', {}, 'Right now: '), n.status.words),
    n.status.lastFailure ? h('p', { class: 'banner late', style: 'margin-top:6px' }, `Chrome refused a notification on ${dayAndTime(n.status.lastFailure.at)}: ${n.status.lastFailure.detail} It is in the Inbox.`) : null,
    h('label', { class: 'check', style: 'margin-top:8px' }, h('input', { type: 'checkbox', name: 'notifications', checked: n.enabled, onchange: (e: Event) => a.act({ type: 'settings', notifications: (e.target as HTMLInputElement).checked }, 'Saved in this browser') }), h('b', {}, 'Show reminders on the desktop')),
    h(
      'fieldset',
      { class: 'plain', disabled: !n.enabled },
      h('legend', {}, 'About'),
      pref('reviews', 'Reviews waiting on me', 'Asked for my review, due soon, past the response target, my commitment missed'),
      pref('myMrs', 'My own MRs', 'No reviewer yet, no answer, changes asked, approved'),
      pref('digest', `The daily digest at ${times.digestTime}`),
      pref('weekend', `The list before the weekend at ${times.preWeekendTime}`),
    ),
    h('fieldset', { class: 'plain', disabled: !n.enabled }, h('legend', {}, 'How'), pref('sound', 'Play the system\'s sound', 'On a Mac, also allow sounds for Google Chrome in System Settings, Notifications'), pref('keep', 'Keep each one on screen until I act on it')),
    h('p', { class: 'small muted', style: 'margin-top:6px' }, 'Turned off, a reminder still goes to the Inbox and the icon\'s number. The working agreement caps them at ' + (s.teamFile?.agreement.reminderCapPerDay ?? s.own.reminderCapPerDay) + ' a day; urgent ones pass the cap.'),
    h('div', { class: 'btnrow', style: 'margin-top:8px' }, h('button', { class: 'btn', style: 'flex:none', onclick: () => a.act({ type: 'notify:test' }, 'A test notification was sent') }, 'Show a test notification')),
    h('p', { class: 'small muted', style: 'margin-top:8px' }, 'Nothing appears after the test? On a Mac: System Settings, Notifications, Google Chrome, allow notifications and choose Alerts to keep them on screen. On Windows: Settings, System, Notifications, Google Chrome. Focus or Do Not Disturb also hides them.'),
  );
}

function settings(s: Snapshot, ui: UiState, a: AppActions): HTMLElement {
  const team = s.mode === 'team';
  return h(
    'div',
    { class: 'stack' },
    h('h2', {}, 'Settings'),
    h('p', { class: 'muted' }, 'This browser'),
    h('div', { class: 'panel' }, h('h3', {}, 'GitLab'), h('p', {}, `${hostOf(s.base)} · signed in as @${s.me?.username ?? '?'} `, h('span', { class: 'tag' }, 'Allowed')), h('p', { class: 'small muted', style: 'margin-top:6px' }, `Balto uses your GitLab sign-in${s.tokenSet ? ' and the access token you gave' : ''}. ${s.gitlabVersion ? `GitLab ${s.gitlabVersion}.` : ''}`)),
    h(
      'div',
      { class: 'panel' },
      h('h3', {}, 'Team space'),
      h('p', {}, s.space ? `${s.space.name} · ${s.space.path}${s.space.admin ? ' · you are an admin' : ''}` : 'None: only my merge requests.'),
      h('div', { class: 'btnrow', style: 'margin-top:10px' }, h('button', { class: 'btn', style: 'flex:none', onclick: () => a.act({ type: 'setup:switch' }, 'Click the Balto icon to choose your team') }, 'Switch team'), h('button', { class: 'btn', style: 'flex:none', onclick: () => a.openFull('space') }, 'Set up a team space')),
    ),
    notificationsPanel(s, a),
    h(
      'div',
      { class: 'panel', 'aria-label': 'Way of working' },
      h('h3', {}, 'Way of working'),
      h(
        'div',
        { class: 'list' },
        h('button', { class: 'item', onclick: () => a.go('days') }, h('span', { class: 'grow' }, h('b', {}, 'Working hours, time off, availability'), h('span', { class: 'small muted' }, team ? 'Saved for your team in your member file' : 'Kept in this browser')), '›'),
        h('button', { class: 'item', onclick: () => a.go('agreement') }, h('span', { class: 'grow' }, h('b', {}, team ? 'Working agreement' : 'My way of working'), h('span', { class: 'small muted' }, team ? `Version ${s.teamFile?.agreement.version ?? '?'} · response target ${duration((s.teamFile?.agreement.responseTargetHours ?? 4) * 60)}` : `Response target ${duration(s.own.responseTargetHours * 60)} · at most ${s.own.reminderCapPerDay} reminders a day`)), '›'),
      ),
    ),
    h('div', { class: 'panel', 'aria-label': 'Appearance' }, h('h3', {}, 'Appearance'), h('div', { class: 'radio themes' }, ...THEMES.map(([value, label]) => h('label', {}, h('input', { type: 'radio', name: 'theme', value, checked: s.theme === value, onchange: () => a.act({ type: 'settings', theme: value }, 'Saved in this browser') }), h('span', {}, label))))),
    h(
      'div',
      { class: 'panel' },
      h('h3', {}, 'GitLab access token'),
      h('p', { class: 'small muted' }, 'Only if your GitLab does not accept Balto with your sign-in. Create a personal access token with the scope api, and paste it here. It stays in this browser.'),
      h('div', { class: 'btnrow', style: 'margin-top:8px' }, h('input', { class: 'field', type: 'password', name: 'token', placeholder: s.tokenSet ? 'A token is set' : 'glpat-…', autocomplete: 'off', 'aria-label': 'GitLab access token' }), h('button', { class: 'btn', style: 'flex:none', onclick: (e: Event) => a.act({ type: 'settings', token: ((e.target as HTMLElement).parentElement?.querySelector('input') as HTMLInputElement).value }, 'Saved in this browser') }, 'Use this token'), s.tokenSet ? h('button', { class: 'btn', style: 'flex:none', onclick: () => a.act({ type: 'settings', token: null }, 'The token is removed') }, 'Remove') : null),
    ),
    h('div', { class: 'panel' }, h('h3', {}, 'Data in this browser'), h('p', { class: 'small muted' }, 'A cache of merge request titles, people and states you can already see in GitLab. Nothing leaves your company\'s GitLab.'), h('div', { class: 'btnrow', style: 'margin-top:10px' }, h('button', { class: 'btn', style: 'flex:none', onclick: () => confirm('Forget everything Balto keeps in this browser?') && a.act({ type: 'forget' }, 'Balto forgot everything in this browser') }, 'Forget everything in this browser'))),
    ui.error ? h('p', { class: 'error', role: 'alert' }, ui.error) : null,
  );
}

function spaceSetup(s: Snapshot, ui: UiState, a: AppActions): HTMLElement {
  const f = ui.space;
  const root = h('div', { class: 'stack' }, h('h2', {}, 'Set up a team space'), h('p', { class: 'muted' }, 'One small GitLab project that holds your team\'s Balto settings.'));
  if (f.created) {
    return append(root, h('div', { class: 'panel' }, h('h3', {}, 'Created in GitLab'), h('ul', {}, ...f.created.map((c) => h('li', {}, c))), h('p', { style: 'margin-top:10px' }, h('b', {}, 'Tell your team: '), `add your teammates to ${s.space?.path ?? 'balto-team'} in GitLab. Their Balto finds it by itself.`), h('div', { class: 'btnrow', style: 'margin-top:12px' }, h('button', { class: 'btn primary', style: 'flex:none', onclick: () => a.go('team') }, 'See the team'), s.base && s.space ? h('a', { class: 'btn gitlab-mark', style: 'flex:none', href: `${s.base}/${s.space.path}/-/project_members`, target: '_blank', rel: 'noreferrer' }, 'Add people in GitLab') : null)));
  }
  if (s.spaces && s.spaces.length > 0) append(root, h('p', { class: 'banner' }, `You already belong to ${s.spaces.map((x) => x.path).join(', ')}. Choose it in Settings, Switch team.`));
  if (!f.groups) return append(root, h('button', { class: 'btn', onclick: () => a.loadGroups('space') }, 'Choose a GitLab group'), ui.error ? h('p', { class: 'error', role: 'alert' }, ui.error) : null);
  append(
    root,
    h(
      'div',
      { class: 'panel' },
      h('div', { class: 'kv' }, h('label', { for: 'sp-group' }, 'GitLab group'), h('select', { id: 'sp-group', class: 'field', style: 'width:auto', onchange: (e: Event) => a.pickGroup('space', Number((e.target as HTMLSelectElement).value)) }, h('option', { value: '' }, f.groups.length ? 'Choose' : 'You maintain no group'), ...f.groups.map((g) => h('option', { value: String(g.id), selected: g.id === f.groupId }, g.fullPath))), h('label', { for: 'sp-name' }, 'Team name'), h('input', { id: 'sp-name', class: 'field', style: 'width:auto', value: f.name, oninput: (e: Event) => a.setSpaceForm({ name: (e.target as HTMLInputElement).value }) })),
    ),
  );
  if (f.projects) {
    append(root, h('div', { class: 'panel' }, h('h3', {}, 'Projects this team tracks'), ...f.projects.map((p) => h('label', { class: 'check' }, h('input', { type: 'checkbox', checked: f.chosen.includes(p.path), onchange: (e: Event) => a.setSpaceForm({ chosen: (e.target as HTMLInputElement).checked ? [...f.chosen, p.path] : f.chosen.filter((x) => x !== p.path) }) }), p.path))));
    const group = f.groups.find((g) => g.id === f.groupId);
    append(root, h('button', { class: 'btn primary gitlab-mark', disabled: ui.busy !== null || !f.name.trim() || f.groupId === null, onclick: a.createSpace }, ui.busy ?? 'Create the team space in GitLab'), h('p', { class: 'small muted' }, `Creates the project ${group?.fullPath ?? '…'}/balto-team. Nothing else in GitLab is changed.`));
  }
  return append(root, ui.error ? h('p', { class: 'error', role: 'alert' }, ui.error) : null);
}

function more(s: Snapshot, a: AppActions): HTMLElement {
  const team = s.mode === 'team';
  const items: [Route, string, string][] = [['team', 'Team', 'The people of the team space'], ['projects', 'Projects', 'What the team tracks'], ['agreement', team ? 'Agreement' : 'My way of working', team ? 'The working agreement' : 'Response target, reminders, digest'], ['settings', 'Settings', 'Notifications, appearance, this browser']];
  return h(
    'div',
    { class: 'stack' },
    h('h2', {}, 'More'),
    h('div', { class: 'card list' }, ...items.filter(([r]) => team || r === 'settings' || r === 'agreement').map(([route, label, hint]) => h('button', { class: 'item', onclick: () => a.go(route) }, h('span', { class: 'grow' }, h('b', {}, label), h('span', { class: 'small muted' }, hint)), '›'))),
    s.mode !== 'team' ? h('p', { class: 'small' }, h('button', { class: 'link', onclick: () => a.openFull('space') }, 'Add a team space')) : null,
    h('button', { class: 'link', style: 'align-self:flex-start', onclick: () => a.openFull('home') }, 'Open the full view'),
  );
}

function screen(s: Snapshot, ui: UiState, a: AppActions): HTMLElement {
  switch (ui.route) {
    case 'card':
      return card(s, ui, a);
    case 'inbox':
      return inbox(s, a);
    case 'days':
      return days(s, ui, a);
    case 'more':
      return more(s, a);
    case 'team':
      return team(s);
    case 'projects':
      return projects(s, ui, a);
    case 'agreement':
      return agreementScreen(s, ui, a);
    case 'settings':
      return settings(s, ui, a);
    case 'space':
      return spaceSetup(s, ui, a);
    default:
      return home(s, ui, a);
  }
}

function notReady(s: Snapshot): HTMLElement {
  return h('div', { class: 'setup' }, h('h2', {}, s.setup === 'signin' ? 'You are not signed in to GitLab.' : 'Finish setting up Balto'), h('p', {}, 'Click the Balto icon in Chrome\'s toolbar to continue.'));
}

export function renderApp(root: HTMLElement, s: Snapshot | null, ui: UiState, a: AppActions): void {
  applyTheme(s?.theme);
  if (!s) {
    mount(root, h('div', { class: 'sidepanel balto' }, h('div', { class: 'sp-scroll' }, h('div', { class: 'skeleton' }), h('div', { class: 'skeleton' }))));
    return;
  }
  const ready = s.setup === 'ready' || (ui.route === 'space' && s.me !== null);
  const v = ui.route === 'card' ? allViews(s).find((x) => x.key === ui.cardKey) : undefined;
  const content = ready ? screen(s, ui, a) : notReady(s);
  const toast = ui.toast ? h('p', { class: 'toast', role: 'status' }, ui.toast) : null;
  const sheet = v ? sheetView(s, v, ui, a) : null;
  const nav = NAV.filter((n) => !n.team || s.mode === 'team');
  if (ui.view === 'full') {
    mount(
      root,
      h(
        'div',
        { class: 'fullview balto' },
        h('nav', { class: 'fv-side', 'aria-label': 'Balto' }, h('div', { class: 'fv-brand' }, h('span', { class: 'mark', 'aria-hidden': 'true' }), 'Balto'), h('p', { class: 'small muted', style: 'padding:0 10px 8px' }, s.space?.name ?? 'My merge requests'), ...nav.map((n) => h('button', { class: 'nav-item', 'aria-current': ui.route === n.route || (n.route === 'home' && ui.route === 'card') ? 'page' : null, onclick: () => a.go(n.route) }, h('span', { 'aria-hidden': 'true' }, n.icon), n.route === 'agreement' && s.mode !== 'team' ? 'Way of working' : n.label, n.route === 'inbox' && s.unread > 0 ? h('span', { class: 'tag', style: 'margin-left:auto' }, String(s.unread)) : null)), s.me ? h('div', { class: 'me' }, avatar({ username: s.me.username, name: s.me.name }), h('span', {}, h('b', { style: 'display:block;font-weight:650' }, firstName(s.me.name)), h('span', { class: 'small muted' }, s.myFile.availability.state === 'available' ? 'Available' : s.myFile.availability.state === 'away' ? 'Away' : 'At capacity'))) : null),
        h('main', { class: 'fv-main', style: 'position:relative' }, content, sheet, toast),
      ),
    );
    return;
  }
  const bottom: [Route, string, string][] = [['home', '⌂', 'Home'], ['inbox', '✉', 'Inbox'], ['days', '▦', 'Days'], ['more', '⋯', 'More']];
  mount(
    root,
    h(
      'div',
      { class: 'sidepanel balto' },
      h('div', { class: 'head' }, h('span', { class: 'mark', 'aria-hidden': 'true' }), h('span', { class: 'name' }, s.space?.name ?? 'Balto'), h('span', { class: 'grow' }), h('button', { class: 'icon', title: 'Open the full view', 'aria-label': 'Open the full view', onclick: () => a.openFull(ui.route === 'card' ? 'home' : ui.route) }, '⤢')),
      h('main', { class: 'sp-scroll' }, content, sheet, toast),
      ready ? h('nav', { class: 'sp-nav', 'aria-label': 'Balto' }, ...bottom.map(([route, icon, label]) => h('button', { 'aria-current': ui.route === route || (route === 'home' && ui.route === 'card') || (route === 'more' && ['team', 'projects', 'agreement', 'settings', 'space'].includes(ui.route)) ? 'page' : null, onclick: () => a.go(route) }, h('span', { 'aria-hidden': 'true' }, icon), label, route === 'inbox' && s.unread > 0 ? h('i', { class: 'dot', 'aria-label': 'unread' }) : null))) : null,
    ),
  );
}
