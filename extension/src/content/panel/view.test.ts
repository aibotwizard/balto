// @vitest-environment jsdom
import { describe, expect, it, vi } from 'vitest';
import { GITLAB } from '../../../test/observation.js';
import { CANDIDATES, panelView, type PanelView } from '../../../test/panel_view.js';
import type { PanelState } from '../../background/panel/panel.js';
import { NO_UI, renderPanel, type PanelActions, type Ui } from './view.js';

// 10:05 in Bern on Monday 23 November 2026.
const NOW = '2026-11-23T09:05:00.000Z';
type Shown = Extract<PanelState, { kind: 'shown' }>;

const shown = (view: PanelView, over: Partial<Shown> = {}): Shown => ({
  kind: 'shown',
  view,
  at: NOW,
  now: NOW,
  unreachable: false,
  readerOutOfDate: null,
  baltoUrl: 'https://balto.test',
  gitlab: { base: GITLAB, projectPath: 'payments/api', iid: 12 },
  prefs: { collapsed: false, side: 'right' },
  ...over,
});
const actions = (): PanelActions => ({ savePlan: vi.fn(), act: vi.fn(), setReviewer: vi.fn(), setPrefs: vi.fn(), setUi: vi.fn() });
const draw = (state: PanelState, ui: Partial<Ui> = {}, a: PanelActions = actions()) => {
  const node = renderPanel(document, state, { ...NO_UI, ...ui }, a);
  return { node: node as HTMLElement, a, text: (node?.textContent ?? '').replace(/\s+/g, ' ') };
};
const button = (node: HTMLElement, label: string) => [...node.querySelectorAll('button')].find((b) => b.textContent?.trim() === label) as HTMLButtonElement;
/** Every button by its accessible name. */
const buttons = (node: HTMLElement) => [...node.querySelectorAll('button')].map((b) => b.getAttribute('aria-label') ?? (b.textContent ?? '').trim());
const choice = (people: string[] = [], mode: 'sparring' | 'pool' | 'anyone' = 'anyone', over: Partial<NonNullable<PanelView['planChoice']>> = {}): NonNullable<PanelView['planChoice']> => ({
  scope: 'ticket',
  jiraKey: 'PAY-123',
  projectPath: 'payments/api',
  prefilled: { mode, people },
  candidates: CANDIDATES,
  ...over,
});
const draft = { state: 'draft' as const, draft: true, mine: true, holder: { kind: 'author' as const, names: ['Teo Admin'], memberIds: ['teo'] }, responseMinutesLeft: null, reviewerReason: null };
const OPTIONS: NonNullable<PanelView['reviewOptions']> = {
  commit: {
    made: null,
    choices: [
      { choice: 'within_1_hour', promisedFor: '2026-11-23T10:05:00.000Z' },
      { choice: 'end_of_day', promisedFor: '2026-11-23T16:00:00.000Z' },
      { choice: 'tomorrow_morning', promisedFor: '2026-11-24T08:00:00.000Z' },
    ],
  },
  handOff: {
    handOffs: 0,
    stopped: false,
    proposed: { memberId: 'ben', name: 'Ben Member', workingNow: true, assignedToday: 0, assignedLastFiveWorkingDays: 3 },
    others: [{ memberId: 'mia', name: 'Mia Member', workingNow: true, assignedToday: 1, assignedLastFiveWorkingDays: 4 }],
    notEligible: [],
    canReturn: false,
    sparringOn: null,
  },
  snoozeUntil: null,
};

describe('X3: the Balto panel', () => {
  it('UC-25 A5: anyone else sees who holds the MR, since when, the clock, the plan and when it was last seen, and can change nothing', () => {
    const { node, text } = draw(shown(panelView({ summary: { lastSeenAt: '2026-11-23T09:01:00.000Z' }, plan: { label: 'PAY-123', mode: 'sparring', general: false, people: ['Ana'] } })));
    expect(node.getAttribute('aria-label')).toBe('Balto');
    expect(text).toContain('Ana holds it');
    expect(text).toContain('since 10:02');
    expect(text).toContain('4 h left');
    expect(text).toContain('Ana: 0 reviews today, 3 this week');
    expect(text).toContain('Plan: Sparring · Ana');
    expect(text).toContain('Seen 4 min ago');
    expect(buttons(node)).toEqual(['Move to the other side', 'Collapse']);
    expect((node.querySelector('a.open') as HTMLAnchorElement).href).toBe('https://balto.test/mr/mr-12');
  });

  it('UC-25 step 2: the author of a draft is asked who reviews the ticket, prefilled with the general sparring partner', () => {
    const { node, text, a } = draw(shown(panelView({ summary: draft, planChoice: choice(['ana'], 'sparring') })));
    expect(text).toContain('You hold it · Draft');
    expect(text).toContain('No clock while it is a draft');
    expect(text).toContain('Who reviews PAY-123?');
    expect(text).toContain('Then click GitLab\'s "Mark as ready". Balto starts the review.');
    expect((node.querySelector('input[value="sparring"]') as HTMLInputElement).checked).toBe(true);
    expect((node.querySelector('select') as HTMLSelectElement).value).toBe('ana');
    button(node, 'Save review plan').click();
    expect(a.savePlan).toHaveBeenCalledWith('sparring', ['ana']);
  });

  it('UC-25 step 2: with no general sparring partner Anyone is selected', () => {
    const { node, a } = draw(shown(panelView({ summary: draft, planChoice: choice() })));
    expect((node.querySelector('input[value="anyone"]') as HTMLInputElement).checked).toBe(true);
    button(node, 'Save review plan').click();
    expect(a.savePlan).toHaveBeenCalledWith('anyone', []);
  });

  it('UC-25 step 3: a pool is the people ticked in the list of the project\'s members', () => {
    const { node, a } = draw(shown(panelView({ summary: draft, planChoice: choice() })), { plan: { mode: 'pool', people: ['ben', 'mia'] } });
    const ticked = [...node.querySelectorAll<HTMLInputElement>('input[type="checkbox"]')].filter((b) => b.checked).map((b) => b.value);
    expect(ticked).toEqual(['ben', 'mia']);
    button(node, 'Save review plan').click();
    expect(a.savePlan).toHaveBeenCalledWith('pool', ['ben', 'mia']);
    // Choosing a mode is told to the panel, which draws the choice again.
    (node.querySelector('input[value="sparring"]') as HTMLInputElement).click();
    expect(a.setUi).toHaveBeenCalledWith({ plan: { mode: 'sparring', people: ['ana'] } });
  });

  it('UC-25 E4: an MR without a Jira key is planned for this MR only', () => {
    const { text } = draw(shown(panelView({ summary: { ...draft, jiraKey: null }, planChoice: choice([], 'anyone', { scope: 'merge_request', jiraKey: null }) })));
    expect(text).toContain('Who reviews this MR?');
    expect(text).toContain('No Jira ticket. This plan is for this MR only.');
  });

  it('UC-25 A1: a ticket with a plan shows it as one line, with "Change" for this MR only', () => {
    const view = panelView({ summary: draft, plan: { label: 'PAY-123', mode: 'sparring', general: false, people: ['Ana'] }, planChoice: choice(['ana'], 'sparring', { scope: 'merge_request' }) });
    const closed = draw(shown(view));
    expect(closed.text).toContain('Plan: Sparring · Ana');
    expect(closed.text).not.toContain('Who reviews');
    button(closed.node, 'Change').click();
    expect(closed.a.setUi).toHaveBeenCalledWith({ plan: { mode: 'sparring', people: ['ana'] } });
    const open = draw(shown(view), { plan: { mode: 'sparring', people: ['ana'] } });
    expect(open.text).toContain('Who reviews this MR?');
    expect(open.text).toContain('This overrides the plan of PAY-123 for this MR only.');
  });

  it('UC-25 E3: the API\'s reason for refusing a choice stands under it', () => {
    const { node } = draw(shown(panelView({ summary: draft, planChoice: choice() }), { refused: 'Mia Member is not allocated to payments-api.' }));
    expect(node.querySelector('[role="alert"]')?.textContent).toBe('Mia Member is not allocated to payments-api.');
  });

  it('UC-25 E6: someone who may not choose sees the plan without "Change"', () => {
    const { node, text } = draw(shown(panelView({ plan: { label: 'PAY-123', mode: 'pool', general: false, people: ['Ana', 'Mia'] } })));
    expect(text).toContain('Plan: Pool · Ana, Mia');
    expect(button(node, 'Change')).toBeUndefined();
  });

  it('UC-25 step 6 and 7: the author sees who is reviewing and is offered to set them in GitLab', () => {
    const { node, text, a } = draw(shown(panelView({ summary: { mine: true }, setReviewer: { username: 'ana', firstName: 'Ana' } })));
    expect(text).toContain('Ana holds it');
    expect(text).toContain('GitLab does not show Ana as reviewer.');
    button(node, 'Set Ana as reviewer in GitLab').click();
    expect(a.setReviewer).toHaveBeenCalled();
  });

  it('UC-25 E5: when setting the reviewer in GitLab fails the panel says so and offers to try again', () => {
    const { node, text, a } = draw(shown(panelView({ summary: { mine: true }, setReviewer: { username: 'ana', firstName: 'Ana' } })), { setReviewerFailed: true });
    expect(text).toContain('Could not set the reviewer in GitLab. Ana is still the reviewer in Balto and was already told.');
    button(node, 'Try again').click();
    expect(a.setReviewer).toHaveBeenCalled();
  });

  it('UC-25 A4: the reviewer sees "Waiting on you" with the three commitments and "Can\'t review"', () => {
    const { node, text, a } = draw(shown(panelView({ summary: { responseMinutesLeft: 120, reviewerReason: 'You are next.', allowedActions: ['commit', 'cant_review'] }, reviewOptions: OPTIONS })));
    expect(text).toContain('Waiting on you');
    expect(text).toContain('2 h left');
    expect(text).toContain('You are next.');
    button(node, 'By end of day').click();
    expect(a.act).toHaveBeenCalledWith({ action: 'commit', choice: 'end_of_day' });
    button(node, "Can't review").click();
    expect(a.setUi).toHaveBeenCalledWith({ handOff: { reason: null, to: 'ben' } });
  });

  it('UC-25 A4, UC-07 A1: after the commitment no further choice is offered and the clock says by when', () => {
    const made = { ...OPTIONS, commit: { made: { promisedFor: '2026-11-23T10:05:00.000Z' }, choices: [] } };
    const { node, text } = draw(shown(panelView({ summary: { commitment: { by: 'Ana', promisedFor: '2026-11-23T10:05:00.000Z', mine: true }, allowedActions: ['cant_review'] }, reviewOptions: made })));
    expect(text).toContain('You: by 11:05');
    expect(button(node, 'Within 1 hour')).toBeUndefined();
    expect(button(node, "Can't review")).toBeDefined();
  });

  it('UC-07 main flow: "Can\'t review" shows the reason and the proposed next reviewer, and hands off after the click', () => {
    const state = shown(panelView({ summary: { allowedActions: ['commit', 'cant_review'] }, reviewOptions: OPTIONS }));
    const { node, text, a } = draw(state, { handOff: { reason: 'no_capacity', to: 'ben' } });
    expect(text).toContain('Ben: 0 reviews today, 3 this week');
    expect(text).toContain('Ben and Teo will be told.');
    button(node, 'Hand off to Ben').click();
    expect(a.act).toHaveBeenCalledWith({ action: 'hand_off', to: 'ben', reason: 'no_capacity' });
    const other = draw(state, { handOff: { reason: null, to: 'mia' } });
    button(other.node, 'Hand off to Mia').click();
    expect(other.a.act).toHaveBeenCalledWith({ action: 'hand_off', to: 'mia', reason: null });
    button(other.node, 'Back').click();
    expect(other.a.setUi).toHaveBeenCalledWith({ handOff: null });
  });

  it('UC-07 E1: with nobody to hand off to, the API\'s offer to return the MR is the only one', () => {
    const nobody = { ...OPTIONS, handOff: { ...OPTIONS.handOff, proposed: null, others: [], canReturn: true } };
    const { node, text, a } = draw(shown(panelView({ summary: { allowedActions: ['cant_review'] }, reviewOptions: nobody })), { handOff: { reason: null, to: null } });
    expect(text).toContain('Nobody else can take this review now.');
    button(node, 'Return to "Needs reviewer"').click();
    expect(a.act).toHaveBeenCalledWith({ action: 'hand_off', to: null, reason: null });
  });

  it('UC-10 step 3: the author whose move it is sees the next action and "Hand back"', () => {
    const { node, text, a } = draw(
      shown(panelView({ summary: { state: 'with_author', mine: true, holder: { kind: 'author', names: ['Teo Admin'], memberIds: ['teo'] }, responseMinutesLeft: null, answeredBy: ['Ana'], nextAction: 'hand_back', allowedActions: ['hand_back'] } })),
    );
    expect(text).toContain('You hold it');
    button(node, 'Hand back to Ana').click();
    expect(a.act).toHaveBeenCalledWith({ action: 'hand_back' });
  });

  it('UC-16: AI findings appear as counts only', () => {
    const { text } = draw(shown(panelView({ summary: { ...draft, draft: false, state: 'with_author' }, mergeRequest: { aiFindings: { open: 3, answered: 1 } } })));
    expect(text).toContain('You hold it · Answer 3 AI findings');
    expect(text).toContain('AI: 1 answered, 3 open');
  });

  it('UC-25 step 5, UC-05 E1: the pipeline and nobody as holders', () => {
    expect(draw(shown(panelView({ summary: { state: 'automated_checks', holder: { kind: 'automation', names: [], memberIds: [] }, responseMinutesLeft: null } }))).text).toContain('Pipeline holds it · Checks running');
    const nobody = draw(shown(panelView({ summary: { state: 'needs_reviewer', holder: { kind: 'nobody', names: [], memberIds: [] }, responseMinutesLeft: null, nobodyEligible: { backFirstName: 'Ana', backAt: '2026-11-30T08:00:00.000Z' } } })));
    expect(nobody.text).toContain('Nobody holds it · Needs reviewer');
    expect(nobody.text).toContain('Ana is back Mon');
  });

  it('UC-06: an MR past its response target is "past target", never a person who is late', () => {
    const { text } = draw(shown(panelView({ summary: { responseMinutesLeft: -75 } })));
    expect(text).toContain('1 h 15 min past target');
    expect(text).not.toMatch(/late|slow/i);
  });

  it('UC-25 E2: not connected, the panel only offers to connect', () => {
    const { node, text } = draw({ kind: 'not_connected', baltoUrl: 'https://balto.test', prefs: { collapsed: false, side: 'right' } });
    expect(text).toContain('Connect to Balto to see who holds this MR');
    expect((node.querySelector('a.connect') as HTMLAnchorElement).href).toBe('https://balto.test/settings/tokens');
    expect(text).not.toContain('holds it');
  });

  it('ROADMAP R13: before Balto\'s address is set, the panel links nowhere and says where to set it', () => {
    const { node, text } = draw({ kind: 'not_connected', baltoUrl: null, prefs: { collapsed: false, side: 'right' } });
    expect(text).toContain('Connect to Balto to see who holds this MR');
    expect(text).toContain("give it Balto's address");
    expect(node.querySelector('a')).toBeNull();
  });

  it('UC-24 E3: while Balto cannot be reached, the last known holder is shown with its age and actions are disabled', () => {
    const state = shown(panelView({ summary: { allowedActions: ['commit', 'cant_review'] }, reviewOptions: OPTIONS }), { unreachable: true, at: '2026-11-23T08:40:00.000Z' });
    const { node, text } = draw(state);
    expect(text).toContain('Balto cannot be reached. Showing what it knew at 09:40.');
    expect(text).toContain('Waiting on you');
    expect(button(node, 'Within 1 hour').disabled).toBe(true);
    expect(button(node, "Can't review").disabled).toBe(true);
    expect(draw({ kind: 'unreachable', prefs: { collapsed: false, side: 'right' } }).text).toContain('Balto cannot be reached');
  });

  it('UC-24 E2: with the reader out of date the panel says so and shows what Balto knew', () => {
    const { text } = draw(shown(panelView(), { readerOutOfDate: { gitlabVersion: '18.6' }, at: '2026-11-23T08:40:00.000Z' }));
    expect(text).toContain('Balto cannot read this page on GitLab 18.6. Showing what it knew at 09:40.');
  });

  it('foundations 9: a refused action shows the new state and the API\'s words', () => {
    const { node } = draw(shown(panelView(), { refused: 'Approved a moment ago. Nothing was changed.' }));
    expect(node.querySelector('[role="alert"]')?.textContent).toBe('Approved a moment ago. Nothing was changed.');
  });

  it('X3: the collapsed pill shows the holder and the clock, and expands on a click', () => {
    const { node, a } = draw(shown(panelView(), { prefs: { collapsed: true, side: 'left' } }));
    const pill = node.querySelector('button.pill') as HTMLButtonElement;
    expect(pill.textContent?.replace(/\s+/g, ' ')).toContain('Ana · 4 h left');
    expect(pill.getAttribute('aria-expanded')).toBe('false');
    expect(node.dataset.side).toBe('left');
    pill.click();
    expect(a.setPrefs).toHaveBeenCalledWith({ collapsed: false });
  });

  it('X3: collapse and "move to the other side" change only how the panel is shown', () => {
    const { node, a } = draw(shown(panelView()));
    (node.querySelector('button[aria-label="Collapse"]') as HTMLButtonElement).click();
    (node.querySelector('button[aria-label="Move to the other side"]') as HTMLButtonElement).click();
    expect(a.setPrefs).toHaveBeenNthCalledWith(1, { collapsed: true });
    expect(a.setPrefs).toHaveBeenNthCalledWith(2, { side: 'left' });
  });

  it('X3: a narrow window and a merged MR start collapsed until the member chose', () => {
    const merged = panelView({ summary: { state: 'merged', holder: { kind: 'none', names: [], memberIds: [] }, responseMinutesLeft: null } });
    const first = shown(merged, { prefs: { collapsed: null, side: 'right' } });
    expect(draw(first).node.querySelector('button.pill')?.textContent).toContain('Merged');
    expect(draw(shown(panelView(), { prefs: { collapsed: null, side: 'right' } }), { narrow: true }).node.querySelector('button.pill')).not.toBeNull();
    expect(draw(shown(panelView(), { prefs: { collapsed: null, side: 'right' } })).node.querySelector('button.pill')).toBeNull();
    const open = draw(shown(merged));
    expect(open.text).toContain('Merged');
    expect(buttons(open.node)).toEqual(['Move to the other side', 'Collapse']);
  });

  it('UC-24 A1: while Balto has not seen the MR yet the panel says it is reading', () => {
    expect(draw({ kind: 'unknown', prefs: { collapsed: false, side: 'right' } }).text).toContain('Balto is reading this merge request');
  });

  it('UC-24 E5: no panel at all where there is nothing to show', () => {
    expect(renderPanel(document, { kind: 'hidden' }, NO_UI, actions())).toBeNull();
  });

  it('constitution, rule 1: no state of the panel has a control that approves, merges or comments', () => {
    const everything = [
      shown(panelView({ summary: { ...draft }, planChoice: choice(['ana'], 'sparring') })),
      shown(panelView({ summary: { mine: true }, setReviewer: { username: 'ana', firstName: 'Ana' } })),
      shown(panelView({ summary: { allowedActions: ['commit', 'cant_review', 'review_in_gitlab', 'i_reviewed_it'] }, reviewOptions: OPTIONS })),
      shown(panelView({ summary: { state: 'ready_to_merge', mine: true, holder: { kind: 'author', names: ['Teo Admin'], memberIds: ['teo'] }, nextAction: 'merge_in_gitlab', allowedActions: [] } })),
    ];
    for (const state of everything) {
      for (const ui of [{}, { handOff: { reason: null, to: 'ben' } }, { plan: { mode: 'pool' as const, people: [] } }]) {
        const labels = buttons(draw(state, ui).node).join(' | ');
        expect(labels).not.toMatch(/approve|merge|comment/i);
      }
    }
  });
});
