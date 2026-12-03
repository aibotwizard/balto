// X2 Side panel and X5 Full view (UX sections 5, 8 and 12): one set of screens at two widths. The
// side panel shows them Compact with a bottom bar; the full view Expanded with a sidebar. Home, the
// Overview, the Inbox and the sheets have their own files.
import type { Snapshot } from '../../engine/service';
import type { MemberFile } from '../../teamspace/schemas';
import { dateText, dayAndTime, duration, firstName, hostOf } from '../../words';
import { append, applyTheme, avatar, gitlabLink, h, iconButton, mount } from '../dom';
import { appName, here, inVsCode, keptHere, savedHere } from '../host';
import { icon, type IconName } from '../icons';
import { agreementScreen } from './agreement';
import { claudeScreen } from './claude';
import { home, keysHelp, myMrsLink, undoLine } from './home';
import { inbox } from './inbox';
import { setupScreen, TOKEN_KEPT } from './setup';
import { availabilityWords, sheetView } from './sheets';
import { treeScreen } from './tree';
import type { AppActions, Route, UiState } from './types';

export type { AppActions, Route, Sheet, SpaceForm, UiState } from './types';

const NAV: { route: Route; icon: IconName; label: string; team?: boolean; claude?: boolean }[] = [
  { route: 'home', icon: 'home', label: 'Home' },
  { route: 'tree', icon: 'merge', label: 'Overview' },
  { route: 'inbox', icon: 'inbox', label: 'Inbox' },
  { route: 'days', icon: 'calendar', label: 'Days' },
  // UC-37: Claude Code in the member's workspace. In VS Code, Claude Code is beside Balto.
  { route: 'claude', icon: 'chat', label: 'Claude', claude: true },
  { route: 'team', icon: 'people', label: 'Team', team: true },
  { route: 'projects', icon: 'folder', label: 'Projects', team: true },
  { route: 'agreement', icon: 'doc', label: 'Agreement' },
  { route: 'settings', icon: 'gear', label: 'Settings' },
];

/** UC-37 A10: the Claude tab is Chrome's, and only once the member turned it on in Settings. */
const claudeShown = (s: Snapshot): boolean => !inVsCode(s) && s.claudeTab;

const allViews = (s: Snapshot) => [...s.waiting, ...s.mine, ...s.needsReviewer, ...s.team, ...s.snoozed, ...s.dismissed];
const me = (s: Snapshot) => s.me?.username ?? '';

const DAYS: [keyof MemberFile['workingHours'], string][] = [['mon', 'Mon'], ['tue', 'Tue'], ['wed', 'Wed'], ['thu', 'Thu'], ['fri', 'Fri'], ['sat', 'Sat'], ['sun', 'Sun']];

function bernMidnight(date: string): string {
  // A date typed in the form, at 00:00 in Bern. Bern is UTC+1 in winter and UTC+2 in summer.
  const guess = new Date(`${date}T00:00:00+01:00`);
  const hour = Number(new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/Zurich', hour: '2-digit', hour12: false }).format(guess));
  return new Date(guess.getTime() - (hour % 24) * 3600_000).toISOString();
}

function days(s: Snapshot, ui: UiState, a: AppActions): HTMLElement {
  const saved = s.mode === 'team' ? 'Saved for your team' : keptHere(s);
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

function team(s: Snapshot, a: AppActions): HTMLElement {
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
    s.links?.members ? gitlabLink(s.links.members, { class: 'link gitlab-mark' }, a.openUrl, 'Manage people in GitLab') : null,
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
    h('div', { class: 'card list' }, ...(tracked.length ? tracked.map((path) => h('div', { class: 'item' }, h('span', { class: 'grow' }, h('b', {}, path), h('span', { class: 'small muted' }, s.archivedProjects.includes(path) ? 'Archived in GitLab · not read' : `${views.filter((v) => v.projectPath === path).length} open MRs`)), s.archivedProjects.includes(path) ? h('span', { class: 'tag no' }, 'Archived in GitLab') : h('span', { class: 'tag' }, 'Tracked'), s.archivedProjects.includes(path) && s.space?.admin ? h('button', { class: 'btn sm', disabled: ui.busy !== null, onclick: () => a.act({ type: 'team:projects', paths: tracked.filter((x) => x !== path) }, 'Saved for your team') }, 'Stop tracking') : null)) : [h('p', { class: 'item muted' }, 'No project is tracked yet.')])),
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
  const vscode = inVsCode(s);
  const denied = n.permission !== 'granted';
  const times = s.teamFile?.agreement ?? { digestTime: s.own.digestTime, preWeekendTime: s.own.preWeekendTime };
  const pref = (key: keyof Snapshot['notifications']['prefs'], label: string, hint?: string) =>
    h('label', { class: 'check' }, h('input', { type: 'checkbox', name: `pref-${key}`, checked: n.prefs[key], onchange: (e: Event) => a.act({ type: 'settings', prefs: { [key]: (e.target as HTMLInputElement).checked } }, savedHere(s)) }), h('span', {}, label, hint ? h('span', { class: 'small muted', style: 'display:block' }, hint) : null));
  return h(
    'div',
    { class: 'panel', 'aria-label': 'Notifications' },
    h('h3', {}, vscode ? 'Notifications in VS Code' : 'Notifications on the desktop'),
    vscode
      ? h('p', { class: 'small muted' }, 'Balto\'s reminders are VS Code\'s own notifications: they appear in this window, bottom right, and stay in the bell\'s list. They come while VS Code runs, and only within your working hours.')
      : h('p', { class: 'small muted' }, 'Balto\'s reminders are your computer\'s own notifications: Chrome hands them to macOS, Windows or Linux. They come while Chrome runs, also with no Chrome window open, and only within your working hours.'),
    vscode ? null : denied ? h('p', { class: 'banner late', style: 'margin-top:8px' }, 'Chrome blocks Balto\'s notifications. Allow them for Chrome in your system settings, then reload Balto in chrome://extensions. The icon\'s number and the inbox keep working.') : h('p', { style: 'margin-top:8px' }, h('span', { class: 'tag' }, 'Chrome allows them')),
    h('p', { class: `banner ${n.status.going ? 'going' : ''}`, role: 'status', 'aria-label': 'Right now', style: 'margin-top:8px' }, h('b', {}, 'Right now: '), n.status.words),
    n.status.lastFailure ? h('p', { class: 'banner late', style: 'margin-top:6px' }, `${appName(s)} refused a notification on ${dayAndTime(n.status.lastFailure.at)}: ${n.status.lastFailure.detail} It is in the Inbox.`) : null,
    h('label', { class: 'check', style: 'margin-top:8px' }, h('input', { type: 'checkbox', name: 'notifications', checked: n.enabled, onchange: (e: Event) => a.act({ type: 'settings', notifications: (e.target as HTMLInputElement).checked }, savedHere(s)) }), h('b', {}, vscode ? 'Show reminders as notifications' : 'Show reminders on the desktop')),
    h(
      'fieldset',
      { class: 'plain', disabled: !n.enabled },
      h('legend', {}, 'About'),
      pref('reviews', 'Reviews waiting on me', 'Asked for my review, due soon, past the response target, my commitment missed'),
      pref('myMrs', 'My own MRs', 'No reviewer yet, no answer, changes asked, approved'),
      pref('digest', `The daily digest at ${times.digestTime}`),
      pref('weekend', `The list before the weekend at ${times.preWeekendTime}`),
    ),
    // VS Code's notifications have no sound of their own and stay in the bell's list.
    vscode ? null : h('fieldset', { class: 'plain', disabled: !n.enabled }, h('legend', {}, 'How'), pref('sound', 'Play the system\'s sound', 'On a Mac, also allow sounds for Google Chrome in System Settings, Notifications'), pref('keep', 'Keep each one on screen until I act on it')),
    h('p', { class: 'small muted', style: 'margin-top:6px' }, `Turned off, a reminder still goes to the Inbox and ${vscode ? 'the number in the status bar' : 'the icon\'s number'}. The working agreement caps them at ` + (s.teamFile?.agreement.reminderCapPerDay ?? s.own.reminderCapPerDay) + ' a day; urgent ones pass the cap.'),
    h('div', { class: 'btnrow', style: 'margin-top:8px' }, h('button', { class: 'btn', style: 'flex:none', onclick: () => a.act({ type: 'notify:test' }, 'A test notification was sent') }, 'Show a test notification')),
    h('p', { class: 'small muted', style: 'margin-top:8px' }, vscode ? 'Nothing appears after the test? VS Code\'s Do Not Disturb hides notifications: click the bell at the right end of the status bar.' : 'Nothing appears after the test? On a Mac: System Settings, Notifications, Google Chrome, allow notifications and choose Alerts to keep them on screen. On Windows: Settings, System, Notifications, Google Chrome. Focus or Do Not Disturb also hides them.'),
  );
}

/** Settings, GitLab, in VS Code: no sign-in, or the access token VS Code keeps (UC-36 A5). The token is never in the view. */
function vscodeGitLab(s: Snapshot, a: AppActions): HTMLElement {
  const host = hostOf(s.base);
  const version = s.gitlabVersion ? ` GitLab ${s.gitlabVersion}.` : '';
  return h(
    'div',
    { class: 'panel', 'aria-label': 'GitLab' },
    h('h3', {}, 'GitLab'),
    h('p', {}, `${host} · you are @${s.me?.username ?? '?'} `, h('span', { class: 'tag' }, s.tokenSet ? 'Access token' : 'No sign-in needed')),
    s.tokenSet
      ? h('p', { class: 'small muted', style: 'margin-top:6px' }, `Balto calls GitLab from this workspace with your access token, kept in VS Code's secret storage and sent only to ${host}. To use another address, set balto.gitlabUrl in VS Code's settings.${version}`)
      : h('p', { class: 'small muted', style: 'margin-top:6px' }, `Balto calls GitLab from this workspace and keeps no token and no password. GitLab.com, and a GitLab that asks for a sign-in, need an access token. To use another address, set balto.gitlabUrl in VS Code's settings.${version}`),
    h(
      'div',
      { class: 'btnrow', style: 'margin-top:10px' },
      h('button', { class: 'btn', style: 'flex:none', 'data-fid': 'token-set', onclick: () => a.gitlabToken('set', TOKEN_KEPT) }, s.tokenSet ? 'Use another token…' : 'Use an access token…'),
      s.tokenSet ? h('button', { class: 'btn', style: 'flex:none', 'data-fid': 'token-remove', onclick: () => a.gitlabToken('remove', 'The token is removed') }, 'Remove the token') : null,
    ),
  );
}

/**
 * X2: the side panel draws no bar of its own, since Chrome's side panel (and VS Code's title bar)
 * already names Balto above it. What that bar held is here, at the top of Settings. The full view
 * has neither: its sidebar holds "My MRs in GitLab", and it is the full view.
 */
function actionBar(s: Snapshot, ui: UiState, a: AppActions): HTMLElement | null {
  if (ui.view === 'full') return null;
  return h(
    'div',
    { class: 'actionbar', role: 'group', 'aria-label': 'Actions' },
    h('h3', {}, 'Actions'),
    h('div', { class: 'icons' }, myMrsLink(s, a.openUrl), iconButton('expand', 'Open the full view', { 'data-fid': 'full', onclick: () => a.openFull('home') })),
  );
}

function settings(s: Snapshot, ui: UiState, a: AppActions): HTMLElement {
  const team = s.mode === 'team';
  const vscode = inVsCode(s);
  const place = here(s);
  return h(
    'div',
    { class: 'stack' },
    h('h2', {}, 'Settings'),
    actionBar(s, ui, a),
    h('p', { class: 'muted' }, `${place[0]?.toUpperCase()}${place.slice(1)}`),
    vscode
      ? vscodeGitLab(s, a)
      : h('div', { class: 'panel' }, h('h3', {}, 'GitLab'), h('p', {}, `${hostOf(s.base)} · signed in as @${s.me?.username ?? '?'} `, h('span', { class: 'tag' }, 'Allowed')), h('p', { class: 'small muted', style: 'margin-top:6px' }, `Balto uses your GitLab sign-in${s.tokenSet ? ' and the access token you gave' : ''}. ${s.gitlabVersion ? `GitLab ${s.gitlabVersion}.` : ''}`)),
    h(
      'div',
      { class: 'panel' },
      h('h3', {}, 'Team space'),
      h('p', {}, s.space ? `${s.space.name} · ${s.space.path}${s.space.admin ? ' · you are an admin' : ''}` : 'None: only my merge requests.'),
      h('div', { class: 'btnrow', style: 'margin-top:10px' }, h('button', { class: 'btn', style: 'flex:none', onclick: () => a.act({ type: 'setup:switch' }, vscode ? 'Choose your team' : 'Click the Balto icon to choose your team') }, 'Switch team'), h('button', { class: 'btn', style: 'flex:none', onclick: () => a.openFull('space') }, 'Set up a team space')),
    ),
    // VS Code has no popup: the icon in the activity bar opens the view.
    vscode ? null : h(
      'div',
      { class: 'panel', 'aria-label': 'The Balto icon opens' },
      h('h3', {}, 'The Balto icon opens'),
      h('div', { class: 'radio' }, ...([['panel', 'The side panel'], ['popup', 'The popup']] as const).map(([value, label]) => h('label', {}, h('input', { type: 'radio', name: 'iconOpens', value, checked: s.iconOpens === value, onchange: () => a.act({ type: 'settings', iconOpens: value }, savedHere(s)) }), h('span', {}, label)))),
      h('p', { class: 'small muted', style: 'margin-top:6px' }, 'Chrome shows its side panel on the right. To move it: Chrome\'s settings, Appearance, Side panel position.'),
    ),
    h(
      'div',
      { class: 'panel', 'aria-label': 'Jira' },
      h('h3', {}, 'Jira'),
      h('p', { class: 'small muted' }, `Where a ticket such as ATK-102 opens. Balto only opens the page; it reads nothing from Jira.${!s.jira.own && s.jira.url ? ` Your team set ${hostOf(s.jira.url)}.` : ''}`),
      h('div', { class: 'btnrow', style: 'margin-top:8px' }, h('input', { class: 'field', type: 'url', name: 'jira', placeholder: 'https://your-jira.example', value: s.jira.own ? (s.jira.url ?? '') : '', autocomplete: 'off', 'aria-label': 'Jira address', 'data-fid': 'jira' }), h('button', { class: 'btn', style: 'flex:none', onclick: (e: Event) => a.act({ type: 'settings', jiraUrl: ((e.target as HTMLElement).parentElement?.querySelector('input') as HTMLInputElement).value }, savedHere(s)) }, 'Use this address'), s.jira.own ? h('button', { class: 'btn', style: 'flex:none', onclick: () => a.act({ type: 'settings', jiraUrl: null }, 'The address is removed') }, 'Remove') : null),
    ),
    notificationsPanel(s, a),
    h(
      'div',
      { class: 'panel', 'aria-label': 'Way of working' },
      h('h3', {}, 'Way of working'),
      h(
        'div',
        { class: 'list' },
        h('button', { class: 'item', onclick: () => a.go('days') }, h('span', { class: 'grow' }, h('b', {}, 'Working hours, time off, availability'), h('span', { class: 'small muted' }, team ? 'Saved for your team in your member file' : keptHere(s))), '›'),
        h('button', { class: 'item', onclick: () => a.go('agreement') }, h('span', { class: 'grow' }, h('b', {}, team ? 'Working agreement' : 'My way of working'), h('span', { class: 'small muted' }, team ? `Version ${s.teamFile?.agreement.version ?? '?'} · response target ${duration((s.teamFile?.agreement.responseTargetHours ?? 4) * 60)}` : `Response target ${duration(s.own.responseTargetHours * 60)} · at most ${s.own.reminderCapPerDay} reminders a day`)), '›'),
      ),
    ),
    // In VS Code the view follows VS Code's colour theme, and a token is given in VS Code's own box, not in a field here (UC-36 A5).
    vscode ? null : h('div', { class: 'panel', 'aria-label': 'Appearance' }, h('h3', {}, 'Appearance'), h('div', { class: 'radio themes' }, ...THEMES.map(([value, label]) => h('label', {}, h('input', { type: 'radio', name: 'theme', value, checked: s.theme === value, onchange: () => a.act({ type: 'settings', theme: value }, savedHere(s)) }), h('span', {}, label))))),
    vscode ? null : h(
      'div',
      { class: 'panel' },
      h('h3', {}, 'GitLab access token'),
      h('p', { class: 'small muted' }, 'Only if your GitLab does not accept Balto with your sign-in. Create a personal access token with the scope api, and paste it here. It stays in this browser.'),
      h('div', { class: 'btnrow', style: 'margin-top:8px' }, h('input', { class: 'field', type: 'password', name: 'token', placeholder: s.tokenSet ? 'A token is set' : 'glpat-…', autocomplete: 'off', 'aria-label': 'GitLab access token' }), h('button', { class: 'btn', style: 'flex:none', onclick: (e: Event) => a.act({ type: 'settings', token: ((e.target as HTMLElement).parentElement?.querySelector('input') as HTMLInputElement).value }, savedHere(s)) }, 'Use this token'), s.tokenSet ? h('button', { class: 'btn', style: 'flex:none', onclick: () => a.act({ type: 'settings', token: null }, 'The token is removed') }, 'Remove') : null),
    ),
    // UC-37 A10: only Chrome has the Claude tab; in VS Code, Claude Code is beside Balto.
    vscode ? null : h(
      'div',
      { class: 'panel', 'aria-label': 'Claude Code' },
      h('h3', {}, 'Claude Code'),
      h('label', { class: 'check' }, h('input', { type: 'checkbox', name: 'claudeTab', checked: s.claudeTab, 'data-fid': 'claude-tab', onchange: (e: Event) => a.act({ type: 'settings', claudeTab: (e.target as HTMLInputElement).checked }, savedHere(s)) }), h('b', {}, 'Show the Claude tab')),
      h('p', { class: 'small muted', style: 'margin-top:6px' }, 'The Claude tab sends prompts to Claude Code in your workspace in VS Code and shows its answers. While it is off, Balto asks nothing of this computer, and the connection to VS Code is forgotten.'),
    ),
    h('div', { class: 'panel', 'aria-label': 'Data' }, h('h3', {}, `Data in ${place}`), h('p', { class: 'small muted' }, `A cache of merge request titles, people and states you can already see in GitLab. Nothing leaves your GitLab.${vscode ? ' In a dev container it is kept inside the container: rebuilding the container forgets it, unless balto.dataFolder names a folder that stays.' : ''}`), h('div', { class: 'btnrow', style: 'margin-top:10px' }, h('button', { class: 'btn', style: 'flex:none', 'data-fid': 'forget', onclick: () => a.forget(`Forget everything Balto keeps in ${place}?`, `Balto forgot everything in ${place}`) }, `Forget everything in ${place}`))),
    ui.error ? h('p', { class: 'error', role: 'alert' }, ui.error) : null,
  );
}

function spaceSetup(s: Snapshot, ui: UiState, a: AppActions): HTMLElement {
  const f = ui.space;
  const root = h('div', { class: 'stack' }, h('h2', {}, 'Set up a team space'), h('p', { class: 'muted' }, 'One small GitLab project that holds your team\'s Balto settings.'));
  if (f.created) {
    return append(root, h('div', { class: 'panel' }, h('h3', {}, 'Created in GitLab'), h('ul', {}, ...f.created.map((c) => h('li', {}, c))), h('p', { style: 'margin-top:10px' }, h('b', {}, 'Tell your team: '), `add your teammates to ${s.space?.path ?? 'balto-team'} in GitLab. Their Balto finds it by itself.`), h('div', { class: 'btnrow', style: 'margin-top:12px' }, h('button', { class: 'btn primary', style: 'flex:none', onclick: () => a.go('team') }, 'See the team'), s.links?.members ? gitlabLink(s.links.members, { class: 'btn gitlab-mark', style: 'flex:none' }, a.openUrl, 'Add people in GitLab') : null)));
  }
  if (s.spaces && s.spaces.length > 0) append(root, h('p', { class: 'banner' }, `You already belong to ${s.spaces.map((x) => x.path).join(', ')}. Choose it in Settings, Switch team.`));
  if (!f.groups) return append(root, h('button', { class: 'btn', onclick: () => a.loadGroups('space') }, 'Choose a GitLab group'), ui.error ? h('p', { class: 'error', role: 'alert' }, ui.error) : null);
  append(
    root,
    h(
      'div',
      { class: 'panel' },
      h('div', { class: 'kv' }, h('label', { for: 'sp-group' }, 'GitLab group'), h('select', { id: 'sp-group', class: 'field', style: 'width:auto', onchange: (e: Event) => a.pickGroup('space', Number((e.target as HTMLSelectElement).value)) }, h('option', { value: '' }, f.groups.length ? 'Choose' : 'You maintain no group'), ...f.groups.map((g) => h('option', { value: String(g.id), selected: g.id === f.groupId }, g.fullPath))), h('label', { for: 'sp-name' }, 'Team name'), h('input', { id: 'sp-name', class: 'field', style: 'width:auto', value: f.name, 'data-fid': 'sp-name', oninput: (e: Event) => a.setSpaceForm({ name: (e.target as HTMLInputElement).value }) })),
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
  const items: [Route, string, string][] = [['team', 'Team', 'The people of the team space'], ['projects', 'Projects', 'What the team tracks'], ['agreement', team ? 'Agreement' : 'My way of working', team ? 'The working agreement' : 'Response target, reminders, digest'], ['settings', 'Settings', inVsCode(s) ? 'Notifications, Jira, this VS Code' : 'Notifications, appearance, this browser']];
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
    case 'tree':
      return treeScreen(s, ui, a);
    case 'inbox':
      return inbox(s, ui, a);
    case 'days':
      return days(s, ui, a);
    case 'claude':
      return claudeShown(s) ? claudeScreen(s, ui, a) : home(s, ui, a);
    case 'more':
      return more(s, a);
    case 'team':
      return team(s, a);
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

/** In the side panel, the screens reached from More start with the way back. */
const UNDER_MORE: Route[] = ['team', 'projects', 'agreement', 'settings', 'space'];

export function renderApp(root: HTMLElement, s: Snapshot | null, ui: UiState, a: AppActions): void {
  applyTheme(s?.theme);
  if (!s) {
    mount(root, h('div', { class: 'sidepanel balto' }, h('div', { class: 'sp-scroll' }, h('div', { class: 'skeleton' }), h('div', { class: 'skeleton' }))));
    return;
  }
  const ready = s.setup === 'ready' || (ui.route === 'space' && s.me !== null);
  const v = ui.sheet && ui.sheetKey ? allViews(s).find((x) => x.key === ui.sheetKey) : undefined;
  const back = ready && ui.view === 'panel' && UNDER_MORE.includes(ui.route) ? h('button', { class: 'link backline', 'data-fid': 'back-more', onclick: () => a.go('more') }, icon('left', { size: 14 }), 'More') : null;
  const content = ready ? screen(s, ui, a) : inVsCode(s) ? setupScreen(s, ui, a) : notReady(s);
  const toast = ui.toast ? h('p', { class: 'toast', role: 'status' }, ui.toast) : null;
  const sheet = v ? sheetView(s, v, ui, a) : ui.keysHelp ? keysHelp(a) : null;
  const undo = undoLine(ui, a);
  const nav = NAV.filter((n) => (!n.team || s.mode === 'team') && (!n.claude || claudeShown(s)));
  if (ui.view === 'full') {
    mount(
      root,
      h(
        'div',
        { class: 'fullview balto' },
        h(
          'nav',
          { class: 'fv-side', 'aria-label': 'Balto' },
          h('div', { class: 'fv-brand' }, h('span', { class: 'mark', 'aria-hidden': 'true' }), 'Balto'),
          h('p', { class: 'small muted', style: 'padding:0 10px 8px' }, s.space?.name ?? 'My merge requests'),
          ...nav.map((n) => h('button', { class: 'nav-item', 'aria-current': ui.route === n.route ? 'page' : null, 'data-fid': `nav-${n.route}`, onclick: () => a.go(n.route) }, icon(n.icon), n.route === 'agreement' && s.mode !== 'team' ? 'Way of working' : n.label, n.route === 'inbox' && s.unread > 0 ? h('span', { class: 'tag', style: 'margin-left:auto' }, String(s.unread)) : null)),
          s.links ? gitlabLink(s.links.myMrs, { class: 'nav-item navlink', 'data-fid': 'my-mrs' }, a.openUrl, icon('external'), 'My MRs in GitLab') : null,
          s.me ? h('div', { class: 'me' }, avatar({ username: s.me.username, name: s.me.name }), h('span', {}, h('b', { style: 'display:block;font-weight:650' }, firstName(s.me.name)), h('span', { class: 'small muted' }, s.myFile.availability.state === 'available' ? 'Available' : s.myFile.availability.state === 'away' ? 'Away' : 'At capacity'))) : null,
        ),
        h('main', { class: 'fv-main', style: 'position:relative' }, content, undo, sheet, toast),
      ),
    );
    return;
  }
  const bottom: [Route, IconName, string][] = [['home', 'home', 'Home'], ['tree', 'merge', 'Overview'], ['inbox', 'inbox', 'Inbox'], ['days', 'calendar', 'Days'], ...(claudeShown(s) ? [['claude', 'chat', 'Claude'] as [Route, IconName, string]] : []), ['more', 'more', 'More']];
  mount(
    root,
    h(
      'div',
      { class: 'sidepanel balto' },
      h('main', { class: 'sp-scroll', 'data-scroll': 'main' }, back, content, undo, toast),
      sheet,
      ready ? h('nav', { class: 'sp-nav', 'aria-label': 'Balto' }, ...bottom.map(([route, name, label]) => h('button', { 'aria-current': ui.route === route || (route === 'more' && UNDER_MORE.includes(ui.route)) ? 'page' : null, 'data-fid': `nav-${route}`, onclick: () => a.go(route) }, icon(name, { size: 18 }), h('span', {}, label), route === 'inbox' && s.unread > 0 ? h('i', { class: 'dot', role: 'img', 'aria-label': 'unread' }) : null))) : null,
    ),
  );
}
