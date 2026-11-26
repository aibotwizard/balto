import { describe, expect, it } from 'vitest';
import { fakeArea } from '../../../test/fake_chrome.js';
import { GITLAB } from '../../../test/observation.js';
import { CANDIDATES, panelView, type PanelView } from '../../../test/panel_view.js';
import type { Status } from '../status.js';
import type { CallResult } from '../sync/client.js';
import { createPanelService, isPanelMessage, isPanelSender } from './panel.js';

const TOKEN = 'balto_secret_token_value';
const BALTO = 'https://balto.test';
const AUTH = { server: BALTO, token: TOKEN };
const LINK = `${GITLAB}/payments/api/-/merge_requests/12`;
const CONNECTED: Status = {
  connection: { memberFirstName: 'Teo', teamName: 'Payments', isAdmin: false, gitlabUrl: GITLAB, jiraUrl: null, projectPaths: ['payments/api'] },
  problem: null,
  lastSync: null,
};
const refused = (error: string, message: string): CallResult<never> => ({ ok: false, kind: 'refused', error, message });

function setup(over: { status?: Status; token?: string | null; server?: string | null } = {}) {
  const clock = { now: new Date('2026-11-23T09:05:00.000Z') };
  const state = { status: over.status ?? CONNECTED, view: panelView() as PanelView, panel: null as CallResult<PanelView> | null, plan: null as CallResult<unknown> | null, action: null as CallResult<PanelView> | null };
  const calls: unknown[][] = [];
  const clicked: string[] = [];
  const panel = createPanelService({
    tokens: {
      get: async () => {
        const token = over.token === undefined ? TOKEN : over.token;
        return token === null || over.server === null ? null : { server: over.server ?? BALTO, token };
      },
      server: async () => (over.server === undefined ? BALTO : over.server),
    },
    status: { get: async () => state.status },
    client: {
      panel: async (token, url) => (calls.push(['panel', token, url]), state.panel ?? { ok: true, value: state.view }),
      putReviewPlan: async (token, body) => (calls.push(['plan', token, body]), (state.plan ?? { ok: true, value: {} }) as CallResult<never>),
      panelAction: async (token, id, body) => (calls.push(['action', token, id, body]), state.action ?? { ok: true, value: state.view }),
    },
    area: fakeArea(),
    now: () => clock.now,
    clicked: async (link) => (clicked.push(link), true),
  });
  return { panel, state, calls, clicked, clock };
}

describe('T1.14: what the background answers the Balto panel', () => {
  it('UC-25 step 1: the panel gets what Balto returns for the MR of its page, and never the token', async () => {
    const { panel, calls } = setup();
    const answer = await panel.handle({ type: 'panel' }, `${LINK}/diffs?tab=1`);
    expect(answer).toMatchObject({ kind: 'shown', unreachable: false, baltoUrl: 'https://balto.test', gitlab: { base: GITLAB, projectPath: 'payments/api', iid: 12 }, at: '2026-11-23T09:05:00.000Z' });
    expect(calls).toEqual([['panel', AUTH, LINK]]);
    expect(JSON.stringify(answer)).not.toContain(TOKEN);
  });

  it('UC-24 A6, E5: no panel on another address, in an untracked project, or on a page that is not an MR', async () => {
    const { panel, calls } = setup();
    for (const link of ['https://gitlab.other.test/payments/api/-/merge_requests/12', `${GITLAB}/infra/x/-/merge_requests/1`, `${GITLAB}/payments/api/-/merge_requests`, `${GITLAB}/payments/api/-/issues/3`]) {
      expect(await panel.handle({ type: 'panel' }, link)).toEqual({ kind: 'hidden' });
    }
    expect(calls).toEqual([]);
  });

  it('UC-25 E2: without a token that Balto accepts, the panel only offers to connect', async () => {
    const expired = setup({ status: { ...CONNECTED, problem: { kind: 'token_refused' } } });
    expect(await expired.panel.handle({ type: 'panel' }, LINK)).toMatchObject({ kind: 'not_connected', baltoUrl: 'https://balto.test' });
    const none = setup({ token: null });
    expect(await none.panel.handle({ type: 'panel' }, LINK)).toMatchObject({ kind: 'not_connected', baltoUrl: BALTO });
    // ROADMAP R13: before the member gave Balto's address, there is nowhere to link to.
    const nowhere = setup({ server: null });
    expect(await nowhere.panel.handle({ type: 'panel' }, LINK)).toMatchObject({ kind: 'not_connected', baltoUrl: null });
    expect(nowhere.calls).toEqual([]);
    expect([...expired.calls, ...none.calls]).toEqual([]);
    const refusedNow = setup();
    refusedNow.state.panel = { ok: false, kind: 'token_refused' };
    expect(await refusedNow.panel.handle({ type: 'panel' }, LINK)).toMatchObject({ kind: 'not_connected' });
  });

  it('UC-24 A1: an MR Balto has not seen yet is "unknown", so the panel asks again', async () => {
    const { panel, state } = setup();
    state.panel = refused('not_found', 'Balto does not know this merge request.');
    expect(await panel.handle({ type: 'panel' }, LINK)).toMatchObject({ kind: 'unknown' });
  });

  it('UC-25 step 3: the choice for a ticket goes to the API with the Jira key and the people', async () => {
    const { panel, state, calls } = setup();
    state.view = panelView({ planChoice: { scope: 'ticket', jiraKey: 'PAY-123', projectPath: 'payments/api', prefilled: { mode: 'anyone', people: [] }, candidates: CANDIDATES } });
    await panel.handle({ type: 'panel' }, LINK);
    const answer = await panel.handle({ type: 'panel_plan', mode: 'sparring', people: ['ana'] }, LINK);
    expect(calls.find((c) => c[0] === 'plan')).toEqual(['plan', AUTH, { projectPath: 'payments/api', jiraKey: 'PAY-123', mode: 'sparring', people: ['ana'] }]);
    expect(answer).toMatchObject({ kind: 'shown' });
    expect(answer).not.toHaveProperty('refused');
  });

  it('UC-25 A1, E4: a change for this MR only, and a plan for an MR without a Jira key, name the MR by its link', async () => {
    const { panel, state, calls } = setup();
    state.view = panelView({ planChoice: { scope: 'merge_request', jiraKey: null, projectPath: 'payments/api', prefilled: { mode: 'anyone', people: [] }, candidates: CANDIDATES } });
    await panel.handle({ type: 'panel_plan', mode: 'pool', people: ['ana', 'ben'] }, LINK);
    expect(calls.find((c) => c[0] === 'plan')).toEqual(['plan', AUTH, { projectPath: 'payments/api', mergeRequestUrl: LINK, mode: 'pool', people: ['ana', 'ben'] }]);
  });

  it('UC-25 E3: a refused plan is shown with the API\'s reason', async () => {
    const { panel, state } = setup();
    state.view = panelView({ planChoice: { scope: 'ticket', jiraKey: 'PAY-123', projectPath: 'payments/api', prefilled: { mode: 'anyone', people: [] }, candidates: CANDIDATES } });
    state.plan = refused('not_in_project', 'Mia Member is not allocated to payments-api.');
    expect(await panel.handle({ type: 'panel_plan', mode: 'sparring', people: ['mia'] }, LINK)).toMatchObject({ kind: 'shown', refused: 'Mia Member is not allocated to payments-api.' });
  });

  it('UC-25 E6: where Balto offers no choice, no plan is sent', async () => {
    const { panel, calls } = setup();
    expect(await panel.handle({ type: 'panel_plan', mode: 'anyone', people: [] }, LINK)).toMatchObject({ kind: 'shown' });
    expect(calls.some((c) => c[0] === 'plan')).toBe(false);
  });

  it('UC-25 A4: the reviewer\'s answer goes to the API for the MR Balto named, and the panel shows the answer', async () => {
    const { panel, state, calls } = setup();
    state.action = { ok: true, value: panelView({ summary: { commitment: { by: 'Ana', promisedFor: '2026-11-23T10:05:00.000Z', mine: true } } }) };
    const answer = await panel.handle({ type: 'panel_action', action: 'commit', choice: 'within_1_hour' }, LINK);
    expect(calls.at(-1)).toEqual(['action', AUTH, 'mr-12', { action: 'commit', choice: 'within_1_hour' }]);
    expect(answer).toMatchObject({ kind: 'shown', view: { mergeRequest: { summary: { commitment: { mine: true } } } } });
  });

  it('UC-25 A4: an action the MR no longer allows shows the new state and the reason', async () => {
    const { panel, state } = setup();
    state.action = refused('changed', 'Approved a moment ago. Nothing was changed.');
    expect(await panel.handle({ type: 'panel_action', action: 'hand_off', to: 'ben', reason: 'no_capacity' }, LINK)).toMatchObject({ kind: 'shown', refused: 'Approved a moment ago. Nothing was changed.' });
  });

  it('UC-24 E3: while Balto cannot be reached the panel shows what it last knew, with its age', async () => {
    const { panel, state, clock } = setup();
    await panel.handle({ type: 'panel' }, LINK);
    state.panel = { ok: false, kind: 'unreachable' };
    clock.now = new Date('2026-11-23T09:45:00.000Z');
    expect(await panel.handle({ type: 'panel' }, LINK)).toMatchObject({ kind: 'shown', unreachable: true, at: '2026-11-23T09:05:00.000Z', now: '2026-11-23T09:45:00.000Z' });
    expect(await panel.handle({ type: 'panel' }, `${GITLAB}/payments/api/-/merge_requests/13`)).toMatchObject({ kind: 'unreachable' });
  });

  it('UC-24 E2: a reader that is out of date is told with the GitLab version', async () => {
    const { panel } = setup({ status: { ...CONNECTED, gitlab: { kind: 'reader_out_of_date', detail: 'reviewers', gitlabVersion: '18.6' } } });
    expect(await panel.handle({ type: 'panel' }, LINK)).toMatchObject({ kind: 'shown', readerOutOfDate: { gitlabVersion: '18.6' } });
  });

  it('UC-24 A2: a click on one of GitLab\'s controls is handed to the scheduler, and the panel shows what Balto says afterwards', async () => {
    const { panel, clicked, calls } = setup();
    expect(await panel.handle({ type: 'panel_clicked' }, LINK)).toMatchObject({ kind: 'shown' });
    expect(clicked).toEqual([LINK]);
    expect(calls).toEqual([['panel', AUTH, LINK]]);
  });

  it('X3: collapsed and the side are remembered in this browser', async () => {
    const { panel } = setup();
    expect(await panel.handle({ type: 'panel' }, LINK)).toMatchObject({ prefs: { collapsed: null, side: 'right' } });
    await panel.handle({ type: 'panel_prefs', collapsed: true, side: 'left' }, LINK);
    expect(await panel.handle({ type: 'panel' }, LINK)).toMatchObject({ prefs: { collapsed: true, side: 'left' } });
  });

  it('only a content script in a tab is answered, and only the panel\'s own messages', () => {
    expect(isPanelSender({ id: 'ext', url: LINK, tab: { id: 3 } }, 'ext')).toBe(true);
    expect(isPanelSender({ id: 'other', url: LINK, tab: { id: 3 } }, 'ext')).toBe(false);
    expect(isPanelSender({ id: 'ext', url: LINK }, 'ext')).toBe(false);
    expect(isPanelMessage({ type: 'panel' })).toBe(true);
    expect(isPanelMessage({ type: 'panel_plan', mode: 'pool', people: ['ana', 'ben'] })).toBe(true);
    expect(isPanelMessage({ type: 'panel_plan', mode: 'everyone', people: [] })).toBe(false);
    expect(isPanelMessage({ type: 'panel_action', action: 'approve' })).toBe(false);
    expect(isPanelMessage({ type: 'panel_action', action: 'merge' })).toBe(false);
    expect(isPanelMessage({ type: 'connect', token: 'x' })).toBe(false);
    expect(isPanelMessage({ type: 'disconnect' })).toBe(false);
  });
});
