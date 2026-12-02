// Phase E4b of the plan: projects archived in GitLab, Dismiss and Snoozed, the Inbox's groups, and
// what a click on the toolbar icon opens.
import { describe, expect, it } from 'vitest';
import { harness, setUp } from '../../test/harness';
import { scenario } from '../../test/scenario';
import { emptyMemberFile } from '../teamspace/schemas';
import { dispatch } from './dispatcher';
import { syncMine } from './sync';

const at = (time: string, day = 23) => `2026-11-${day}T${time}:00.000Z`;
const KEY = 'payments/api!131';

/** A review of !131 asked of Teo at 08:05, on a Monday morning in Bern. */
async function waitingOnTeo() {
  const h = harness(scenario(at('08:00')));
  const { teo, sam } = h.s.people;
  const mr = h.s.model.mr(h.s.api, 131, sam, { title: 'Retry failed webhooks', createdAt: at('07:00') });
  await setUp(h);
  h.s.clock.set(at('08:05'));
  h.s.model.requestReview(mr, sam, teo, at('08:05'));
  await h.send({ type: 'refresh' });
  return { h, mr };
}

function teamSpace(h: ReturnType<typeof harness>, projects: string[]) {
  const space = h.s.model.project('payments/balto-team', [], { topics: ['balto-team'] });
  h.s.model.putFile(space, 'main', 'team.json', JSON.stringify({ schema: 1, name: 'Payments', projects: projects.map((path) => ({ path })), agreement: { version: 1, publishedAt: at('07:00'), publishedBy: 'teo', responseTargetHours: 4, escalationBufferHours: 2, reminderCapPerDay: 3, openReviewLimit: 5, sparringLimit: 2, hintSizeLines: 400, digestTime: '09:00', preWeekendTime: '15:00', urgentLabel: 'urgent' }, holidays: [], jiraUrl: null }));
  space.branches.members = {};
  return space;
}

describe('Projects archived in GitLab (plan E4b.1)', () => {
  it('UC-30 E1: an MR of an archived project is not shown, counted or reminded about', async () => {
    const h = harness(scenario(at('08:00')));
    const { teo, sam } = h.s.people;
    const old = h.s.model.project('payments/legacy', [], { archived: true });
    h.s.model.requestReview(h.s.model.mr(old, 7, sam, { createdAt: at('07:00') }), sam, teo, at('07:30'));
    h.s.model.mr(old, 8, teo, { createdAt: at('07:00') });
    h.s.model.requestReview(h.s.model.mr(h.s.api, 131, sam, { createdAt: at('07:00') }), sam, teo, at('07:30'));
    const { snapshot } = await setUp(h);
    expect(snapshot.waiting.map((v) => v.key)).toEqual([KEY]);
    expect(snapshot.mine).toEqual([]);
    expect(h.chrome.badge.text).toBe('1');
    h.s.clock.set(at('13:00'));
    await h.send({ type: 'refresh' });
    expect(h.chrome.history.every((n) => !n.title.includes('MR 7'))).toBe(true);
  });

  it('UC-30 E1: the project\'s own record is the truth, also when GitLab\'s list still names the MR', async () => {
    const { h } = await waitingOnTeo();
    expect((await h.send({ type: 'snapshot' })).snapshot.waiting).toHaveLength(1);
    // Archived since the last read. A GitLab that ignores `non_archived` would still list the MR.
    h.s.api.archived = true;
    const list = h.s.model.handle.bind(h.s.model);
    h.s.model.handle = (request) => list({ ...request, path: request.path.replace('non_archived=true&', '') });
    h.s.clock.set(at('08:20'));
    const { snapshot } = await h.send({ type: 'refresh' });
    expect(snapshot.waiting).toEqual([]);
    expect(h.chrome.badge.text).toBe('');
    // Its notification on screen is withdrawn.
    expect(h.chrome.shown.size).toBe(0);
  });

  it('UC-30 E1: the project is asked once a day, and again on Refresh', async () => {
    const { h } = await waitingOnTeo();
    const asked = () => h.s.model.log.filter((r) => r.method === 'GET' && r.path === '/api/v4/projects/payments%2Fapi').length;
    const before = asked();
    h.s.clock.set(at('08:30'));
    await syncMine(h.deps);
    await syncMine(h.deps);
    expect(asked()).toBe(before);
    h.s.clock.set(at('08:31', 24));
    await syncMine(h.deps);
    expect(asked()).toBe(before + 1);
    await h.send({ type: 'refresh' });
    expect(asked()).toBe(before + 2);
  });

  it('UC-30 E1: unarchived, its MRs are back at the next read', async () => {
    const { h } = await waitingOnTeo();
    h.s.api.archived = true;
    expect((await h.send({ type: 'refresh' })).snapshot.waiting).toEqual([]);
    h.s.api.archived = false;
    expect((await h.send({ type: 'refresh' })).snapshot.waiting.map((v) => v.key)).toEqual([KEY]);
  });

  it('UC-30 E1: a project record without "archived" is reader out of date, and nothing is guessed', async () => {
    const h = harness(scenario(at('08:00')));
    const { teo, sam } = h.s.people;
    h.s.model.requestReview(h.s.model.mr(h.s.api, 131, sam, { createdAt: at('07:00') }), sam, teo, at('07:30'));
    h.s.model.omitArchived = true;
    const { snapshot } = await setUp(h);
    expect(snapshot.failure).toMatchObject({ kind: 'reader_out_of_date', detail: 'Cannot find whether the project is archived.' });
    expect(snapshot.waiting).toEqual([]);
  });

  it('UC-30 E1: the page of an MR in an archived project adds nothing', async () => {
    const h = harness(scenario(at('08:00')));
    const { teo, sam } = h.s.people;
    const old = h.s.model.project('payments/legacy', [], { archived: true });
    h.s.model.requestReview(h.s.model.mr(old, 7, sam, { createdAt: at('07:00') }), sam, teo, at('07:30'));
    await setUp(h);
    const { snapshot } = await h.send({ type: 'page:mr', projectPath: 'payments/legacy', iid: 7 });
    expect(snapshot.waiting).toEqual([]);
  });

  it('UC-21 A2: a tracked project archived in GitLab is not read, and Projects says so', async () => {
    const h = harness(scenario(at('08:00')));
    const { sam } = h.s.people;
    h.s.model.mr(h.s.api, 131, sam, { createdAt: at('07:00') });
    h.s.model.mr(h.s.web, 128, sam, { createdAt: at('07:00') });
    h.s.web.archived = true;
    teamSpace(h, ['payments/api', 'payments/web']);
    const { snapshot } = await setUp(h, 'payments/balto-team');
    expect(snapshot.needsReviewer.map((v) => v.key)).toEqual([KEY]);
    expect(snapshot.archivedProjects).toEqual(['payments/web']);
    expect(h.s.model.log.some((r) => r.path.startsWith('/api/v4/projects/payments%2Fweb/merge_requests'))).toBe(false);
  });
});

describe('Dismiss (plan E4b.4, UC-31)', () => {
  it('UC-31: a dismissed MR leaves the lists, the number and the reminders', async () => {
    const { h } = await waitingOnTeo();
    expect(h.chrome.shown.size).toBe(1);
    const { snapshot } = await h.send({ type: 'act', act: 'dismiss', key: KEY });
    expect(snapshot.waiting).toEqual([]);
    expect(snapshot.dismissed.map((v) => [v.key, v.dismissedAt, v.actions])).toEqual([[KEY, at('08:05'), ['restore']]]);
    expect(h.chrome.badge.text).toBe('');
    // Its notification on screen is withdrawn, and the target passing brings none.
    expect(h.chrome.shown.size).toBe(0);
    h.s.clock.set(at('12:30'));
    await syncMine(h.deps);
    await dispatch(h.deps);
    expect(h.chrome.history).toHaveLength(1);
  });

  it('UC-31 step 3: nothing is sent to GitLab, and only a key, a time, a number and a flag are kept', async () => {
    const { h } = await waitingOnTeo();
    await h.send({ type: 'act', act: 'dismiss', key: KEY });
    expect(h.s.model.log.filter((r) => r.method !== 'GET')).toEqual([]);
    expect((h.chrome.store.log as { dismissed: unknown }).dismissed).toEqual({ [KEY]: { at: at('08:05'), round: 1, held: true } });
  });

  it('UC-31 A1: Restore puts it back', async () => {
    const { h } = await waitingOnTeo();
    await h.send({ type: 'act', act: 'dismiss', key: KEY });
    const { snapshot } = await h.send({ type: 'act', act: 'restore', key: KEY });
    expect(snapshot.dismissed).toEqual([]);
    expect(snapshot.waiting.map((v) => [v.key, v.returned])).toEqual([[KEY, false]]);
    expect(h.chrome.badge.text).toBe('1');
  });

  it('UC-31 A2: asked to review after dismissing, it returns', async () => {
    const h = harness(scenario(at('08:00')));
    const { teo, sam } = h.s.people;
    const mr = h.s.model.mr(h.s.api, 131, sam, { createdAt: at('07:00') });
    teamSpace(h, ['payments/api']);
    await setUp(h, 'payments/balto-team');
    const dismissed = await h.send({ type: 'act', act: 'dismiss', key: KEY });
    expect(dismissed.snapshot.needsReviewer).toEqual([]);
    expect(dismissed.snapshot.dismissed.map((v) => v.key)).toEqual([KEY]);
    h.s.clock.set(at('08:30'));
    h.s.model.requestReview(mr, sam, teo, at('08:30'));
    const { snapshot } = await h.send({ type: 'refresh' });
    expect(snapshot.dismissed).toEqual([]);
    expect(snapshot.waiting.map((v) => [v.key, v.returned])).toEqual([[KEY, true]]);
    expect((h.chrome.store.log as { dismissed: unknown }).dismissed).toEqual({});
    // It is told like any review newly asked.
    expect(h.chrome.history.map((n) => n.title)).toEqual(['Sam asks for your review: MR 131']);
  });

  it('UC-31 A2: a new round with me as the holder returns it; the same round does not', async () => {
    const { h, mr } = await waitingOnTeo();
    const { teo, sam } = h.s.people;
    await h.send({ type: 'act', act: 'dismiss', key: KEY });
    h.s.clock.set(at('08:40'));
    expect((await h.send({ type: 'refresh' })).snapshot.dismissed.map((v) => v.key)).toEqual([KEY]);
    // Teo asks for changes, Sam pushes and asks again: round 2.
    h.s.model.requestChanges(mr, teo, at('09:00'));
    h.s.model.note(mr, sam, 'added 1 commit', at('09:30'));
    h.s.model.requestReview(mr, sam, teo, at('09:31'));
    h.s.clock.set(at('09:32'));
    const { snapshot } = await h.send({ type: 'refresh' });
    expect(snapshot.dismissed).toEqual([]);
    expect(snapshot.waiting.map((v) => [v.key, v.round, v.returned])).toEqual([[KEY, 2, true]]);
  });

  it('UC-31 A3: merged, it leaves Dismissed', async () => {
    const { h, mr } = await waitingOnTeo();
    await h.send({ type: 'act', act: 'dismiss', key: KEY });
    mr.state = 'merged';
    const { snapshot } = await h.send({ type: 'refresh' });
    expect(snapshot.dismissed).toEqual([]);
    expect((h.chrome.store.log as { dismissed: unknown }).dismissed).toEqual({});
  });

  it('UC-31 E1: I stay the reviewer in GitLab and the author is still offered Reassign', async () => {
    const h = harness(scenario(at('08:00')));
    const { teo, sam } = h.s.people;
    const mr = h.s.model.mr(h.s.api, 131, sam, { createdAt: at('07:00') });
    teamSpace(h, ['payments/api']);
    h.s.model.requestReview(mr, sam, teo, at('08:00'));
    await setUp(h, 'payments/balto-team');
    await h.send({ type: 'act', act: 'dismiss', key: KEY });
    expect(mr.reviewers.map((r) => r.userId)).toEqual([teo.id]);
    // Sam's browser reads the same GitLab: Teo's dismissal is nowhere in it.
    const author = harness(h.s);
    h.s.model.signedInAs = sam.id;
    h.s.clock.set(at('15:30'));
    const { snapshot } = await setUp(author, 'payments/balto-team');
    expect(snapshot.mine.map((v) => [v.key, v.holders.map((p) => p.username), v.actions.includes('reassign')])).toEqual([[KEY, ['teo'], true]]);
  });

  it('UC-07 A2: a snoozed MR is listed with the moment it returns, and can be woken', async () => {
    const { h } = await waitingOnTeo();
    const snoozed = await h.send({ type: 'act', act: 'snooze', key: KEY, until: at('14:00') });
    expect(snoozed.snapshot.waiting).toEqual([]);
    expect(snoozed.snapshot.snoozed.map((v) => [v.key, v.snoozedUntil])).toEqual([[KEY, at('14:00')]]);
    const woken = await h.send({ type: 'act', act: 'snooze', key: KEY, until: null });
    expect(woken.ok).toBe(true);
    expect(woken.snapshot.snoozed).toEqual([]);
    expect(woken.snapshot.waiting.map((v) => v.key)).toEqual([KEY]);
  });
});

describe('Shortcuts to GitLab (plan E4b.2)', () => {
  it('UC-06 A6: every MR carries its links, and the snapshot the member\'s own list in GitLab', async () => {
    const { h } = await waitingOnTeo();
    const { snapshot } = await h.send({ type: 'snapshot' });
    expect(snapshot.waiting[0]?.links).toEqual({
      overview: 'https://gitlab.company.test/payments/api/-/merge_requests/131',
      changes: 'https://gitlab.company.test/payments/api/-/merge_requests/131/diffs',
      pipeline: 'https://gitlab.company.test/payments/api/-/merge_requests/131/pipelines',
      ticket: null,
      projectMrs: 'https://gitlab.company.test/payments/api/-/merge_requests',
    });
    expect(snapshot.links).toEqual({ myMrs: 'https://gitlab.company.test/dashboard/merge_requests', members: null });
  });
});

describe('The Inbox (plan E4b.11)', () => {
  it('X4 Inbox: three reminders about one MR are one entry with the newest first', async () => {
    const { h } = await waitingOnTeo();
    h.s.clock.set(at('11:10'));
    await syncMine(h.deps);
    await dispatch(h.deps);
    h.s.clock.set(at('12:10'));
    await syncMine(h.deps);
    await dispatch(h.deps);
    const { snapshot } = await h.send({ type: 'snapshot' });
    expect(snapshot.inbox).toHaveLength(1);
    expect(snapshot.inbox[0]?.entries.map((e) => [e.kind, e.event, e.mrTitle])).toEqual([
      ['target_missed', 'Review waiting 4 h 5 min', 'Retry failed webhooks'],
      ['due_soon', 'Review due in 55 min', 'Retry failed webhooks'],
      ['assigned', 'Sam asks for your review', 'Retry failed webhooks'],
    ]);
  });

  it('X4 Inbox: an entry shows the state now and offers what the MR allows now', async () => {
    const { h } = await waitingOnTeo();
    const { snapshot } = await h.send({ type: 'snapshot' });
    expect(snapshot.inbox[0]).toMatchObject({ mr: KEY, settled: false, needsMe: true, unread: true, view: { state: 'waiting_for_review', onMe: true, actions: ['review', 'commit', 'cant_review', 'snooze', 'dismiss'] } });
  });

  it('X4 Inbox: a merged MR\'s entry is settled and has no MR to act on', async () => {
    const { h, mr } = await waitingOnTeo();
    mr.state = 'merged';
    const { snapshot } = await h.send({ type: 'refresh' });
    expect(snapshot.inbox[0]).toMatchObject({ mr: KEY, view: null, settled: true, needsMe: false });
  });

  it('X4 Inbox: an entry kept before the kinds existed is still listed', async () => {
    const { h } = await waitingOnTeo();
    const log = h.chrome.store.log as { inbox: Record<string, unknown>[] };
    log.inbox = log.inbox.map(({ kind: _kind, event: _event, mrTitle: _title, ...old }) => old);
    const { snapshot } = await h.send({ type: 'snapshot' });
    expect(snapshot.inbox[0]?.entries[0]).toMatchObject({ title: 'Sam asks for your review: Retry failed webhooks' });
    expect(snapshot.inbox[0]?.entries[0]?.kind).toBeUndefined();
  });
});

describe('What the toolbar icon opens (plan E4b.10)', () => {
  it('UC-28: once set up, the icon opens the side panel', async () => {
    const h = harness(scenario(at('08:00')));
    await h.send({ type: 'setup:use', base: 'https://gitlab.company.test' });
    // Setup is not finished: the popup holds it.
    expect(h.chrome.iconClick).toEqual({ popup: 'ui/popup/popup.html', panel: false });
    const { snapshot } = await h.send({ type: 'setup:alone' });
    expect(snapshot.iconOpens).toBe('panel');
    expect(h.chrome.iconClick).toEqual({ popup: '', panel: true });
  });

  it('UC-28 A1: with the popup chosen in Settings, the icon opens the popup', async () => {
    const h = harness(scenario(at('08:00')));
    await setUp(h);
    const { snapshot } = await h.send({ type: 'settings', iconOpens: 'popup' });
    expect(snapshot.iconOpens).toBe('popup');
    expect(h.chrome.iconClick).toEqual({ popup: 'ui/popup/popup.html', panel: false });
    await h.send({ type: 'settings', iconOpens: 'panel' });
    expect(h.chrome.iconClick).toEqual({ popup: '', panel: true });
  });

  it('UC-28 E1: not signed in, the icon opens the popup', async () => {
    const h = harness(scenario(at('08:00')));
    await setUp(h);
    h.s.model.signedInAs = null;
    await h.send({ type: 'refresh' });
    expect(h.chrome.iconClick).toEqual({ popup: 'ui/popup/popup.html', panel: false });
    h.s.model.signedInAs = h.s.people.teo.id;
    await h.send({ type: 'refresh' });
    expect(h.chrome.iconClick).toEqual({ popup: '', panel: true });
  });

  it('Forget everything: the icon opens the popup again, for Setup', async () => {
    const h = harness(scenario(at('08:00')));
    await setUp(h);
    await h.send({ type: 'forget' });
    expect(h.chrome.iconClick).toEqual({ popup: 'ui/popup/popup.html', panel: false });
  });
});

describe('Reassigning when the time has passed', () => {
  async function lateForSam() {
    const h = harness(scenario(at('08:00')));
    const { teo, sam, ana } = h.s.people;
    const mr = h.s.model.mr(h.s.web, 140, teo, { title: 'Idempotency keys', createdAt: at('07:00') });
    teamSpace(h, ['payments/api', 'payments/web']);
    h.s.model.requestReview(mr, teo, sam, at('08:00'));
    await setUp(h, 'payments/balto-team');
    return { h, mr, teo, sam, ana };
  }

  it('UC-09: past the target plus the buffer the author is told, and can reassign to the next developer or choose someone', async () => {
    const { h } = await lateForSam();
    h.s.clock.set(at('15:30'));
    const { snapshot } = await h.send({ type: 'refresh' });
    expect(snapshot.mine[0]?.actions).toContain('reassign');
    const shown = h.chrome.shown.get('balto|payments/web!140');
    expect(shown?.title).toMatch(/^Sam has not answered in .*: Idempotency keys$/);
    expect(shown?.buttons?.map((b) => b.title)).toEqual([expect.stringMatching(/^Reassign to /), 'Choose someone']);
    // The list to choose from: everyone who can review, with who is off.
    expect(snapshot.people.filter((p) => p.role !== 'other').map((p) => [p.username, p.off])).toEqual(expect.arrayContaining([['ana', false], ['ben', false], ['lea', false]]));
  });

  it('UC-09: the author reassigns to a person they chose from the list', async () => {
    const { h, mr, ana } = await lateForSam();
    h.s.clock.set(at('15:30'));
    await h.send({ type: 'refresh' });
    const answer = await h.send({ type: 'act', act: 'reassign', key: 'payments/web!140', username: 'ana' });
    expect(answer.ok).toBe(true);
    expect(mr.reviewers.map((r) => r.userId)).toEqual([ana.id]);
    expect(answer.snapshot.mine[0]?.holders.map((p) => p.username)).toEqual(['ana']);
  });

  it('rule 17: a review is not reassigned to someone who is off, and the list says who is', async () => {
    const { h, mr, sam } = await lateForSam();
    // Ana set herself away, in her own member file.
    const space = h.s.model.projects.find((p) => p.path === 'payments/balto-team')!;
    h.s.model.putFile(space, 'members', 'members/ana.json', JSON.stringify({ ...emptyMemberFile(), availability: { state: 'away', until: null } }));
    h.s.clock.set(at('15:30'));
    const { snapshot } = await h.send({ type: 'refresh' });
    expect(snapshot.people.find((p) => p.username === 'ana')?.off).toBe(true);
    const answer = await h.send({ type: 'act', act: 'reassign', key: 'payments/web!140', username: 'ana' });
    expect(answer).toMatchObject({ ok: false, error: 'Ana Rossi is off. Balto does not assign a review to someone who is off.' });
    expect(mr.reviewers.map((r) => r.userId)).toEqual([sam.id]);
  });
});

describe('The Overview: MRs as a tree under their Jira ticket', () => {
  async function stack() {
    const h = harness(scenario(at('08:00')));
    const { teo, sam } = h.s.people;
    const m = h.s.model;
    m.mr(h.s.api, 1, teo, { title: 'Retry', sourceBranch: 'feat/ATK-102-retry', createdAt: at('07:00') });
    m.mr(h.s.api, 2, teo, { title: 'Retry, the tests', sourceBranch: 'feat/ATK-102-tests', targetBranch: 'feat/ATK-102-retry', createdAt: at('07:10') });
    m.mr(h.s.api, 3, teo, { title: 'Typo', sourceBranch: 'fix/ATK-102-typo', createdAt: at('07:20') });
    m.mr(h.s.web, 4, teo, { title: 'Headers', sourceBranch: 'feat/ATK-7-headers', createdAt: at('07:30') });
    m.requestReview(m.mr(h.s.web, 5, sam, { title: 'Tidy up', sourceBranch: 'chore/tidy', createdAt: at('07:00') }), sam, teo, at('07:40'));
    await setUp(h);
    return h;
  }
  const shape = (nodes: { view: { iid: number }; children: unknown[] }[]): unknown[] => nodes.map((n) => (n.children.length ? [n.view.iid, shape(n.children as never)] : n.view.iid));

  it('a branch that follows another branch hangs under it, and branches of one ticket are bound together', async () => {
    const h = await stack();
    const { snapshot } = await h.send({ type: 'snapshot' });
    // Only the member's own MRs: !5 is Sam's and waits on Teo, so it is on Home, not here.
    expect(snapshot.waiting.map((v) => v.iid)).toEqual([5]);
    expect(snapshot.tree.map((g) => [g.ticket, g.count, shape(g.nodes)])).toEqual([
      ['ATK-7', 1, [4]],
      ['ATK-102', 3, [[1, [2]], 3]],
    ]);
  });

  it('an MR of mine whose branch follows a colleague\'s branch is a root: the colleague\'s MR is not listed', async () => {
    const h = harness(scenario(at('08:00')));
    const { teo, sam } = h.s.people;
    h.s.model.mr(h.s.api, 7, sam, { title: 'Base', sourceBranch: 'feat/ATK-5-base', createdAt: at('07:00') });
    h.s.model.mr(h.s.api, 8, teo, { title: 'On top', sourceBranch: 'feat/ATK-5-top', targetBranch: 'feat/ATK-5-base', createdAt: at('07:00') });
    const { snapshot } = await setUp(h);
    expect(snapshot.tree.map((g) => [g.ticket, g.count, shape(g.nodes)])).toEqual([['ATK-5', 1, [8]]]);
  });

  it('each MR says what state it is in and how long, in working time', async () => {
    const h = await stack();
    h.s.clock.set(at('09:40'));
    const { snapshot } = await h.send({ type: 'refresh' });
    const headers = snapshot.tree[0]?.nodes[0]?.view;
    expect(headers).toMatchObject({ iid: 4, state: 'needs_reviewer', role: 'author', heldMinutes: 130 });
  });

  it('UC-32 A1: each MR and each ticket say where they stand in the lifecycle', async () => {
    const h = harness(scenario(at('08:00')));
    const { teo, sam } = h.s.people;
    const m = h.s.model;
    m.mr(h.s.api, 1, teo, { title: 'Retry', sourceBranch: 'feat/ATK-102-retry', createdAt: at('07:00'), pipeline: 'running' });
    m.mr(h.s.api, 2, teo, { title: 'Retry, the tests', sourceBranch: 'feat/ATK-102-tests', targetBranch: 'feat/ATK-102-retry', createdAt: at('07:10'), draft: true });
    m.requestReview(m.mr(h.s.api, 3, teo, { title: 'Typo', sourceBranch: 'fix/ATK-102-typo', createdAt: at('07:00') }), teo, sam, at('07:40'));
    m.requestReview(m.mr(h.s.api, 4, teo, { title: 'Typo, again', sourceBranch: 'fix/ATK-102-typo-2', createdAt: at('07:00') }), teo, sam, at('07:40'));
    await setUp(h);
    const { snapshot } = await h.send({ type: 'snapshot' });
    const group = snapshot.tree[0]!;
    const short = (steps: { stage: string; at: string; count: number }[]) => steps.map((s) => `${s.stage}:${s.at}:${s.count}`);
    // The stages, always the same five in the same order.
    expect(group.steps.map((s) => s.stage)).toEqual(['draft', 'checks', 'review', 'author', 'ready']);
    // One MR: the stages behind it, the one it is in, the ones ahead.
    const [retry, typo] = group.nodes;
    expect(retry?.view.state).toBe('automated_checks');
    expect(short(retry!.steps)).toEqual(['draft:behind:0', 'checks:now:1', 'review:ahead:0', 'author:ahead:0', 'ready:ahead:0']);
    expect(short(retry!.children[0]!.steps)).toEqual(['draft:now:1', 'checks:ahead:0', 'review:ahead:0', 'author:ahead:0', 'ready:ahead:0']);
    expect(short(typo!.steps)).toEqual(['draft:behind:0', 'checks:behind:0', 'review:now:1', 'author:ahead:0', 'ready:ahead:0']);
    // The ticket: how many of its MRs are in each stage, at every depth.
    expect(short(group.steps)).toEqual(['draft:now:1', 'checks:now:1', 'review:now:2', 'author:ahead:0', 'ready:ahead:0']);
  });

  it('UC-32 A1: a stage carries the most pressing clock of its MRs', async () => {
    const h = harness(scenario(at('08:00')));
    const { teo, sam } = h.s.people;
    h.s.model.requestReview(h.s.model.mr(h.s.api, 3, teo, { title: 'Typo', sourceBranch: 'fix/ATK-102-typo', createdAt: at('07:00') }), teo, sam, at('08:00'));
    await setUp(h);
    h.s.clock.set(at('14:00'));
    const { snapshot } = await h.send({ type: 'refresh' });
    expect(snapshot.tree[0]?.steps.find((s) => s.at === 'now')).toEqual({ stage: 'review', at: 'now', count: 1, level: 'late' });
  });

  it('rule 21: a ticket is a link only once a Jira address is set in Settings, and then to that address', async () => {
    const h = await stack();
    expect((await h.send({ type: 'snapshot' })).snapshot.tree[0]?.url).toBeNull();
    const refused = await h.send({ type: 'settings', jiraUrl: 'jira.company.test' });
    expect(refused).toMatchObject({ ok: false, error: 'A Jira address starts with https:// or http://.' });
    const { snapshot } = await h.send({ type: 'settings', jiraUrl: 'https://jira.company.test/' });
    expect(snapshot.jira).toEqual({ url: 'https://jira.company.test', own: true });
    expect(snapshot.tree.map((g) => g.url)).toEqual(['https://jira.company.test/browse/ATK-7', 'https://jira.company.test/browse/ATK-102']);
    expect(snapshot.mine.find((v) => v.iid === 1)?.links.ticket).toBe('https://jira.company.test/browse/ATK-102');
  });
});

describe('The human in the loop: decisions, stages and tickets (UX section 13)', () => {
  /** !10 and !11 wait on Teo; !12 is Teo's without a reviewer; !13 is Teo's draft; !14 is Teo's and waits on Sam. */
  async function day() {
    const h = harness(scenario(at('08:00')));
    const { teo, sam } = h.s.people;
    const m = h.s.model;
    m.requestReview(m.mr(h.s.api, 10, sam, { title: 'Retry', sourceBranch: 'feat/ATK-102-retry', createdAt: at('07:00') }), sam, teo, at('08:00'));
    const fresh = m.mr(h.s.api, 11, sam, { title: 'Retry, the tests', sourceBranch: 'feat/ATK-102-tests', createdAt: at('07:00') });
    m.mr(h.s.api, 12, teo, { title: 'Typo', sourceBranch: 'fix/ATK-7-typo', createdAt: at('07:00') });
    m.mr(h.s.api, 13, teo, { title: 'Sketch', sourceBranch: 'feat/ATK-7-sketch', createdAt: at('07:00'), draft: true });
    m.requestReview(m.mr(h.s.api, 14, teo, { title: 'Headers', sourceBranch: 'feat/ATK-9-headers', createdAt: at('07:00') }), teo, sam, at('08:00'));
    await setUp(h);
    m.requestReview(fresh, sam, teo, at('13:30'));
    h.s.clock.set(at('14:00'));
    await h.send({ type: 'refresh' });
    return h;
  }
  const counts = (steps: { stage: string; count: number }[]) => Object.fromEntries(steps.filter((s) => s.count > 0).map((s) => [s.stage, s.count]));

  it('UC-33: the most pressing decision is first; a draft and an MR that waits on someone else are not decisions', async () => {
    const h = await day();
    const { snapshot } = await h.send({ type: 'snapshot' });
    expect(snapshot.queue.decisions.map((v) => [v.iid, v.level])).toEqual([[10, 'late'], [11, 'ok'], [12, 'none']]);
  });

  it('UC-34: the stages count every MR of the scope once, and what is not my move is counted apart', async () => {
    const h = await day();
    const { queue } = (await h.send({ type: 'snapshot' })).snapshot;
    expect(counts(queue.stages.needs)).toEqual({ review: 3 });
    expect(counts(queue.stages.mine)).toEqual({ draft: 1, review: 2 });
    expect(counts(queue.stages.team)).toEqual({ draft: 1, review: 4 });
    expect(counts(queue.elsewhere)).toEqual({ draft: 1, review: 1 });
  });

  it('UC-31 A4: a ticket is dismissed and restored as one', async () => {
    const h = await day();
    const keys = ['payments/api!10', 'payments/api!11'];
    const gone = (await h.send({ type: 'ticket', act: 'dismiss', keys })).snapshot;
    expect(gone.queue.decisions.map((v) => v.iid)).toEqual([12]);
    expect(gone.dismissed.map((v) => v.iid).sort()).toEqual([10, 11]);
    const back = (await h.send({ type: 'ticket', act: 'restore', keys })).snapshot;
    expect(back.queue.decisions.map((v) => v.iid)).toEqual([10, 11, 12]);
  });

  it('UC-31 A4: a ticket is snoozed and woken as one; only reviews that wait on me are hidden', async () => {
    const h = await day();
    const keys = ['payments/api!10', 'payments/api!11'];
    const hidden = (await h.send({ type: 'ticket', act: 'snooze', keys, until: at('16:00') })).snapshot;
    expect(hidden.snoozed.map((v) => v.iid).sort()).toEqual([10, 11]);
    expect(hidden.queue.decisions.map((v) => v.iid)).toEqual([12]);
    const awake = (await h.send({ type: 'ticket', act: 'snooze', keys, until: null })).snapshot;
    expect(awake.queue.decisions.map((v) => v.iid)).toEqual([10, 11, 12]);
  });

  it('UC-35: an MR opened by an agent says so; the tag changes no order and no clock', async () => {
    const h = harness(scenario(at('08:00')));
    const { teo, sam } = h.s.people;
    const m = h.s.model;
    const agent = m.user('coder-bot', 'Coder', { bot: true });
    m.requestReview(m.mr(h.s.api, 40, agent, { title: 'By the agent', assigneeIds: [sam.id], createdAt: at('07:00') }), sam, teo, at('08:00'));
    m.requestReview(m.mr(h.s.api, 41, sam, { title: 'By Sam', createdAt: at('07:00') }), sam, teo, at('08:00'));
    await setUp(h);
    h.s.clock.set(at('09:00'));
    const { decisions } = (await h.send({ type: 'refresh' })).snapshot.queue;
    // The accountable person is the assignee, as before: the tag is beside them, not instead of them.
    expect(decisions.map((v) => [v.iid, v.byAgent, v.author.username, v.level, v.clock])).toEqual([
      [40, true, 'sam', 'ok', { kind: 'left', minutes: 180 }],
      [41, false, 'sam', 'ok', { kind: 'left', minutes: 180 }],
    ]);
    expect(decisions.map((v) => v.actions)).toEqual([decisions[1]!.actions, decisions[1]!.actions]);
  });

  it('UC-31 A4: a ticket act names at least one MR, and an unknown MR is refused', async () => {
    const h = await day();
    expect(await h.send({ type: 'ticket', act: 'dismiss', keys: [] })).toMatchObject({ ok: false });
    expect(await h.send({ type: 'ticket', act: 'dismiss', keys: ['payments/api!999'] })).toMatchObject({ ok: false });
  });
});

