// The sheets (UX section 5): Commit to a time, Can't review, Reassign, Someone else. A sheet that
// changes GitLab names the change on its button. When the time has passed, the author and the
// reviewer are shown the people who can take the review, not only the next developer.
import type { MrView } from '../../engine/model';
import type { PersonRow, Snapshot } from '../../engine/service';
import { dateText, dayAndTime, firstName } from '../../words';
import { append, h } from '../dom';
import { keptHere } from '../host';
import type { AppActions, UiState } from './types';

export function availabilityWords(p: PersonRow): string {
  if (!p.usesBalto) return 'Not yet: gets no reminders';
  if (p.availability === 'away') return p.awayUntil ? `Away until ${dateText(p.awayUntil)}` : 'Away';
  if (p.off) return 'Off today';
  if (p.availability === 'at_capacity') return 'At capacity';
  return 'Available';
}

/** The people who can take a review: developers of the team, never the author, never whoever holds it now. */
function candidates(s: Snapshot, v: MrView, without: string[]): PersonRow[] {
  const next = v.suggestion?.username;
  return s.people
    .filter((p) => p.role !== 'other' && p.username !== v.author.username && !without.includes(p.username))
    .sort((a, b) => Number(b.username === next) - Number(a.username === next) || Number(a.off) - Number(b.off) || a.openReviews - b.openReviews || (a.name < b.name ? -1 : 1));
}

/** One person to choose: their name, their open reviews (a count, never a speed: rule 3), and whether they are off (rule 17: never why). */
function personOption(p: PersonRow, v: MrView, busy: boolean, onclick: () => void): HTMLElement {
  const next = v.suggestion?.username === p.username && v.suggestion ? ` · next: ${v.suggestion.today} today, ${v.suggestion.week} this week` : '';
  return h('button', { class: 'opt', disabled: busy || p.off, title: p.off ? 'Balto does not assign a review to someone who is off.' : null, onclick }, h('b', {}, p.name), h('span', {}, `${p.openReviews} open · ${availabilityWords(p)}${next}`));
}

export function sheetView(s: Snapshot, v: MrView, ui: UiState, a: AppActions): HTMLElement | null {
  if (!ui.sheet) return null;
  const me = s.me?.username ?? '';
  const busy = ui.busy !== null;
  const saved = s.mode === 'team' ? 'Saved for your team' : keptHere(s);
  const body = h('div', { class: 'sheet', role: 'dialog', 'aria-label': 'Balto' });
  const close = h('button', { class: 'btn', onclick: a.closeSheet }, 'Cancel');
  const next = v.suggestion;
  const holders = v.holders.map((p) => p.username);
  if (ui.sheet === 'commit') {
    append(body, h('h3', {}, `When will you answer !${v.iid}?`), ...s.commitChoices.map((c) => h('button', { class: 'opt', disabled: busy, onclick: () => a.act({ type: 'act', act: 'commit', key: v.key, by: c.by }, saved) }, c.label, h('span', {}, dayAndTime(c.by)))), close);
  } else if (ui.sheet === 'cant') {
    const reasons = h('div', { class: 'radio', role: 'radiogroup', 'aria-label': 'Why, optional' }, ...[['no_capacity', 'No time'], ['wrong_person', 'Wrong person for it'], ['away', 'I am away']].map(([value, label]) => h('label', {}, h('input', { type: 'radio', name: 'reason', value: value ?? '' }), h('span', {}, label ?? ''))));
    const wrong = () => (body.querySelector('input[name="reason"]:checked') as HTMLInputElement | null)?.value === 'wrong_person';
    const others = candidates(s, v, [me, ...holders]);
    append(
      body,
      h('h3', {}, `Hand off !${v.iid}`),
      h('p', { class: 'small muted' }, 'Why, optional. Only "Wrong person" is kept, so Balto does not name you for it again.'),
      reasons,
      others.length > 0 ? h('p', { class: 'small muted' }, 'Hand it off in GitLab to:') : h('p', { class: 'small muted' }, s.mode === 'team' ? 'Nobody else can take it now.' : 'Balto has no team to suggest from.'),
      h('div', { class: 'optlist', role: 'list', 'aria-label': 'Who takes the review' }, ...others.map((p) => personOption(p, v, busy, () => a.act({ type: 'act', act: 'hand_off', key: v.key, username: p.username, wrongPerson: wrong() }, `${firstName(p.name)} is the reviewer of !${v.iid} in GitLab now`)))),
      h('button', { class: 'btn full gitlab-mark', disabled: busy, onclick: () => a.act({ type: 'act', act: 'hand_off', key: v.key, username: null, wrongPerson: wrong() }, `You are no longer a reviewer of !${v.iid}`) }, 'Remove me as reviewer in GitLab'),
      close,
    );
  } else if (ui.sheet === 'reassign') {
    const holder = v.holders[0] ? firstName(v.holders[0].name) : 'The reviewer';
    const people = candidates(s, v, holders);
    append(
      body,
      h('h3', {}, `Reassign !${v.iid}`),
      h('p', {}, `${holder} has not answered. Choose who reviews it; ${holder}'s Balto will show that they took over.`),
      people.length > 0 ? null : h('p', { class: 'small muted' }, 'Nobody else can take it now.'),
      h('div', { class: 'optlist', role: 'list', 'aria-label': 'Who takes the review' }, ...people.map((p) => personOption(p, v, busy, () => a.act({ type: 'act', act: 'reassign', key: v.key, username: p.username }, `${firstName(p.name)} is the reviewer of !${v.iid} in GitLab now`)))),
      h('p', { class: 'small muted gitlab-mark' }, 'A choice sets the reviewer in GitLab'),
      close,
    );
  } else if (ui.sheet === 'someone') {
    // The author chooses: to set the first reviewer, or to move a late review on (UC-05, UC-09).
    const act = v.actions.includes('reassign') ? 'reassign' : 'set_reviewer';
    const people = candidates(s, v, act === 'reassign' ? holders : []);
    append(body, h('h3', {}, `Who reviews !${v.iid}?`), people.length > 0 ? null : h('p', { class: 'small muted' }, next ? null : 'Nobody can take it now.'), h('div', { class: 'optlist', role: 'list', 'aria-label': 'Who takes the review' }, ...people.map((p) => personOption(p, v, busy, () => a.act({ type: 'act', act, key: v.key, username: p.username }, `${firstName(p.name)} is the reviewer of !${v.iid} in GitLab now`)))), h('p', { class: 'small muted gitlab-mark' }, 'A choice sets the reviewer in GitLab'), close);
  } else return null;
  if (ui.error) append(body, h('p', { class: 'error', role: 'alert' }, ui.error));
  return h('div', { class: 'sheet-scrim', onclick: (e: Event) => e.target === e.currentTarget && a.closeSheet() }, body);
}
