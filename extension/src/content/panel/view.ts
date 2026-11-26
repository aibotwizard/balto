// The Balto panel's view (X3, docs/ux/extension.md). It draws what the background handed over,
// which is what Balto's API returned, and sends the member's choices back. It holds no rule: who
// holds the MR, the clock, who may choose and what may be done all come with the view.
// It has no control that approves, merges or comments (constitution, AGENTS.md rule 1).
import type { PanelPrefs, PanelState } from '../../background/panel/panel.js';
import type { PanelAction, PanelView, PlanInput } from '../../background/sync/client.js';
import { agoWords, clockWords, commitLabel, firstName, holderWords, loadWords, planWords, shortHolder, timeInBern } from './words.js';

type Mode = PlanInput['mode'];
type Reason = NonNullable<PanelAction['reason']>;
type Shown = Extract<PanelState, { kind: 'shown' }>;

/** What the member has open in the panel. It lives in the page and is gone with it. */
export type Ui = {
  /** The choice of who reviews, while it is open. */
  plan: { mode: Mode; people: string[] } | null;
  /** "Can't review", while it is open. */
  handOff: { reason: Reason | null; to: string | null } | null;
  setReviewerFailed: boolean;
  /** An answer from Balto or GitLab is awaited. */
  busy: boolean;
  /** The window is under 900 px wide. */
  narrow: boolean;
};
export const NO_UI: Ui = { plan: null, handOff: null, setReviewerFailed: false, busy: false, narrow: false };

export type PanelActions = {
  savePlan(mode: Mode, people: string[]): void;
  act(action: PanelAction): void;
  /** The one change to GitLab, and only from this click (UC-25 step 7). */
  setReviewer(): void;
  setPrefs(prefs: { collapsed?: boolean; side?: PanelPrefs['side'] }): void;
  setUi(ui: Partial<Ui>): void;
};

const MODES: { mode: Mode; label: string }[] = [
  { mode: 'sparring', label: 'Sparring' },
  { mode: 'pool', label: 'Pool' },
  { mode: 'anyone', label: 'Anyone' },
];
const REASONS: { reason: Reason; label: string }[] = [
  { reason: 'no_capacity', label: 'No capacity' },
  { reason: 'wrong_person', label: 'Wrong person' },
  { reason: 'away', label: 'Away' },
];

export function renderPanel(doc: Document, state: PanelState, ui: Ui, actions: PanelActions): HTMLElement | null {
  if (state.kind === 'hidden') return null;

  function el<K extends keyof HTMLElementTagNameMap>(tag: K, text?: string, className?: string): HTMLElementTagNameMap[K] {
    const node = doc.createElement(tag);
    if (text !== undefined) node.textContent = text;
    if (className) node.className = className;
    return node;
  }
  function button(label: string, onClick: () => void, className = '', disabled = false): HTMLButtonElement {
    const b = el('button', label, className);
    b.type = 'button';
    b.disabled = disabled;
    b.addEventListener('click', onClick);
    return b;
  }
  function link(label: string, href: string, className: string): HTMLAnchorElement {
    const a = el('a', label, className);
    a.href = href;
    a.target = '_blank';
    a.rel = 'noopener noreferrer';
    return a;
  }
  function radio(name: string, value: string, label: string, checked: boolean, onChoose: () => void): HTMLLabelElement {
    const wrap = el('label', undefined, 'option');
    const input = el('input');
    input.type = 'radio';
    input.name = name;
    input.value = value;
    input.checked = checked;
    input.addEventListener('click', onChoose);
    wrap.append(input, el('span', label));
    return wrap;
  }

  const root = el('section', undefined, 'panel');
  root.setAttribute('aria-label', 'Balto');
  root.dataset.side = state.prefs.side;

  const view = state.kind === 'shown' ? state.view : null;
  const summary = view?.mergeRequest.summary ?? null;
  const over = summary?.state === 'merged' || summary?.state === 'closed';
  const collapsed = state.prefs.collapsed ?? (ui.narrow || over);

  if (collapsed) {
    const short = view ? [shortHolder(view), clockWords(view)].filter(Boolean).join(' · ') : state.kind === 'not_connected' ? 'Connect to Balto' : 'Balto';
    const pill = button('', () => actions.setPrefs({ collapsed: false }), 'pill');
    pill.append(el('span', '◖', 'mark'), el('span', ` ${short}`));
    pill.setAttribute('aria-expanded', 'false');
    pill.setAttribute('aria-label', `Balto: ${short}. Expand`);
    root.append(pill);
    return root;
  }

  const header = el('header');
  const title = el('span', undefined, 'title');
  title.append(el('span', '◖', 'mark'), el('span', ' Balto'));
  const other = state.prefs.side === 'left' ? 'right' : 'left';
  const move = button('⇄', () => actions.setPrefs({ side: other }), 'icon');
  move.setAttribute('aria-label', 'Move to the other side');
  const collapse = button('–', () => actions.setPrefs({ collapsed: true }), 'icon');
  collapse.setAttribute('aria-label', 'Collapse');
  collapse.setAttribute('aria-expanded', 'true');
  header.append(title, move, collapse);
  if (state.kind === 'shown') {
    const open = link('↗', `${state.baltoUrl}/mr/${encodeURIComponent(state.view.mergeRequest.summary.id)}`, 'open icon');
    open.setAttribute('aria-label', 'Open in Balto');
    header.append(open);
  }
  const body = el('div', undefined, 'body');
  root.append(header, body);

  if (state.kind === 'not_connected') {
    body.append(el('p', 'Connect to Balto to see who holds this MR'));
    // Without Balto's address there is nowhere to link to: the popup asks for it (ROADMAP R13).
    if (state.baltoUrl) body.append(link('Connect to Balto', `${state.baltoUrl}/settings/tokens`, 'connect primary'));
    else body.append(el('p', 'Open the Balto extension from Chrome\'s toolbar and give it Balto\'s address.', 'muted'));
    return root;
  }
  if (state.kind === 'unknown') {
    body.append(el('p', 'Balto is reading this merge request…', 'muted'));
    return root;
  }
  if (state.kind === 'unreachable') {
    body.append(el('p', 'Balto cannot be reached', 'warn'));
    return root;
  }

  drawShown(state, state.view);
  return root;

  function drawShown(shown: Shown, v: PanelView): void {
    const s = v.mergeRequest.summary;
    const off = shown.unreachable || ui.busy;

    if (shown.unreachable) body.append(el('p', `Balto cannot be reached. Showing what it knew at ${timeInBern(shown.at)}.`, 'warn'));
    else if (shown.readerOutOfDate) body.append(el('p', `Balto cannot read this page on GitLab${shown.readerOutOfDate.gitlabVersion ? ` ${shown.readerOutOfDate.gitlabVersion}` : ''}. Showing what it knew at ${timeInBern(shown.at)}.`, 'warn'));

    body.append(el('p', holderWords(v), 'holder'));
    const waitingOnMe = v.reviewOptions !== null;
    const since = v.heldSince !== null && !waitingOnMe && s.holder.kind !== 'author' && s.holder.kind !== 'none' ? `since ${timeInBern(v.heldSince)}` : null;
    const clock = [since, clockWords(v)].filter(Boolean).join(' · ');
    if (clock) body.append(el('p', clock, 'clock'));
    if (s.reviewerReason) body.append(el('p', s.reviewerReason, 'muted'));
    if (v.mergeRequest.aiFindings) body.append(el('p', `AI: ${v.mergeRequest.aiFindings.answered} answered, ${v.mergeRequest.aiFindings.open} open`, 'muted'));

    if (ui.handOff && v.reviewOptions) {
      drawHandOff(v, v.reviewOptions, ui.handOff, off);
    } else {
      if (v.setReviewer) drawSetReviewer(v.setReviewer, off);
      if (v.reviewOptions) drawReviewer(v.reviewOptions, s.allowedActions, off);
      if (s.allowedActions.includes('hand_back')) {
        const to = s.answeredBy[0];
        body.append(button(to ? `Hand back to ${to}` : 'Hand back', () => actions.act({ action: 'hand_back' }), 'primary', off));
      }
      drawPlan(v, off);
    }

    if (shown.refused) {
      const alert = el('p', shown.refused, 'warn');
      alert.setAttribute('role', 'alert');
      body.append(alert);
    }
    body.append(el('p', `Seen ${agoWords(s.lastSeenAt, shown.now)}`, 'muted seen'));
  }

  function drawSetReviewer(target: NonNullable<PanelView['setReviewer']>, off: boolean): void {
    const box = el('div', undefined, 'box');
    if (ui.setReviewerFailed) {
      box.append(el('p', `Could not set the reviewer in GitLab. ${target.firstName} is still the reviewer in Balto and was already told.`, 'warn'), button('Try again', () => actions.setReviewer(), '', off));
    } else {
      box.append(el('p', `GitLab does not show ${target.firstName} as reviewer.`), button(`Set ${target.firstName} as reviewer in GitLab`, () => actions.setReviewer(), 'primary', off));
    }
    body.append(box);
  }

  function drawReviewer(options: NonNullable<PanelView['reviewOptions']>, allowed: string[], off: boolean): void {
    if (options.commit.choices.length > 0 && allowed.includes('commit')) {
      body.append(el('p', "I'll review", 'label'));
      const row = el('div', undefined, 'row');
      for (const c of options.commit.choices) row.append(button(commitLabel(c.choice), () => actions.act({ action: 'commit', choice: c.choice }), '', off));
      body.append(row);
    }
    if (allowed.includes('cant_review')) {
      body.append(button("Can't review", () => actions.setUi({ handOff: { reason: null, to: options.handOff.proposed?.memberId ?? null } }), 'wide', off));
    }
  }

  function drawHandOff(v: PanelView, options: NonNullable<PanelView['reviewOptions']>, open: NonNullable<Ui['handOff']>, off: boolean): void {
    const box = el('div', undefined, 'box');
    box.append(el('p', "Can't review", 'label'));
    const people = [...(options.handOff.proposed ? [options.handOff.proposed] : []), ...options.handOff.others];
    const to = people.find((p) => p.memberId === open.to) ?? null;

    const reasons = el('fieldset');
    reasons.append(el('legend', 'Reason (optional)'));
    for (const r of REASONS) reasons.append(radio('balto-reason', r.reason, r.label, open.reason === r.reason, () => actions.setUi({ handOff: { reason: r.reason, to: open.to } })));
    box.append(reasons);

    if (to) {
      box.append(el('p', `${firstName(to.name)}: ${loadWords(to.assignedToday, to.assignedLastFiveWorkingDays)}`, 'muted'));
      if (people.length > 1) {
        const pick = el('label', undefined, 'field');
        const select = el('select');
        for (const p of people) {
          const option = el('option', p.name);
          option.value = p.memberId;
          option.selected = p.memberId === to.memberId;
          select.append(option);
        }
        select.addEventListener('change', () => actions.setUi({ handOff: { reason: open.reason, to: select.value } }));
        pick.append(el('span', 'Pick someone else'), select);
        box.append(pick);
      }
      box.append(el('p', `${firstName(to.name)} and ${firstName(v.mergeRequest.summary.authorName)} will be told.`, 'muted'));
      box.append(button(`Hand off to ${firstName(to.name)}`, () => actions.act({ action: 'hand_off', to: to.memberId, reason: open.reason }), 'primary', off));
    } else {
      box.append(el('p', 'Nobody else can take this review now.'));
      if (options.handOff.canReturn) box.append(button('Return to "Needs reviewer"', () => actions.act({ action: 'hand_off', to: null, reason: open.reason }), 'primary', off));
    }
    box.append(button('Back', () => actions.setUi({ handOff: null }), 'link'));
    body.append(box);
  }

  function drawPlan(v: PanelView, off: boolean): void {
    const choice = v.planChoice;
    const chosen = v.plan !== null && !v.plan.general;
    if (v.plan && (chosen || !choice)) {
      const line = el('p', planWords(v.plan), 'plan');
      if (choice && ui.plan === null) line.append(' ', button('Change', () => actions.setUi({ plan: { mode: choice.prefilled.mode, people: [...choice.prefilled.people] } }), 'link', off));
      body.append(line);
    }
    if (!choice || (chosen && ui.plan === null)) return;

    const now = ui.plan ?? choice.prefilled;
    const form = el('form', undefined, 'box');
    form.addEventListener('submit', (event) => event.preventDefault());
    form.append(el('p', choice.scope === 'ticket' && choice.jiraKey ? `Who reviews ${choice.jiraKey}?` : 'Who reviews this MR?', 'label'));
    if (chosen && v.plan?.label) form.append(el('p', `This overrides the plan of ${v.plan.label} for this MR only.`, 'muted'));
    else if (choice.jiraKey === null) form.append(el('p', 'No Jira ticket. This plan is for this MR only.', 'muted'));

    const proposed = choice.candidates.find((c) => c.proposed) ?? choice.candidates[0];
    const startOf = (mode: Mode): string[] => {
      if (mode === 'anyone') return [];
      if (mode === now.mode) return [...now.people];
      if (mode === 'sparring') return choice.prefilled.mode === 'sparring' && choice.prefilled.people[0] ? [choice.prefilled.people[0]] : proposed ? [proposed.username] : [];
      return choice.prefilled.mode === 'pool' ? [...choice.prefilled.people] : [];
    };
    const describe = (c: (typeof choice.candidates)[number]): string => `${c.name}${c.off ? ` (off ${c.off.from} to ${c.off.until})` : c.atLimit ? ' (at the limit of tickets)' : ''}`;

    for (const { mode, label } of MODES) {
      form.append(radio('balto-mode', mode, label, now.mode === mode, () => actions.setUi({ plan: { mode, people: startOf(mode) } })));
      if (mode !== now.mode) continue;
      if (mode === 'sparring') {
        const select = el('select');
        select.setAttribute('aria-label', 'Sparring partner');
        for (const c of choice.candidates) {
          const option = el('option', describe(c));
          option.value = c.username;
          option.selected = now.people[0] === c.username;
          select.append(option);
        }
        select.addEventListener('change', () => actions.setUi({ plan: { mode: 'sparring', people: [select.value] } }));
        form.append(select);
        if (choice.prefilled.mode === 'sparring' && !chosen && now.people[0] === choice.prefilled.people[0]) form.append(el('p', 'Your general sparring partner', 'muted'));
      }
      if (mode === 'pool') {
        const list = el('div', undefined, 'list');
        for (const c of choice.candidates) {
          const wrap = el('label', undefined, 'option');
          const box = el('input');
          box.type = 'checkbox';
          box.value = c.username;
          box.checked = now.people.includes(c.username);
          box.addEventListener('change', () => actions.setUi({ plan: { mode: 'pool', people: choice.candidates.map((x) => x.username).filter((u) => (u === c.username ? box.checked : now.people.includes(u))) } }));
          wrap.append(box, el('span', describe(c)));
          list.append(wrap);
        }
        form.append(list);
      }
    }
    form.append(button('Save review plan', () => actions.savePlan(now.mode, now.mode === 'anyone' ? [] : now.mode === 'sparring' ? now.people.slice(0, 1) : [...now.people]), 'primary', off));
    if (ui.plan !== null && chosen) form.append(button('Cancel', () => actions.setUi({ plan: null }), 'link'));
    if (v.mergeRequest.summary.draft) form.append(el('p', 'Then click GitLab\'s "Mark as ready". Balto starts the review.', 'muted'));
    body.append(form);
  }
}
