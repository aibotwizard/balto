import { describe, expect, it } from 'vitest';
import { harness, setUp } from '../../test/harness';
import { scenario } from '../../test/scenario';
import { dispatch } from './dispatcher';
import { syncMine } from './sync';

const at = (time: string, day = 23) => `2026-11-${day}T${time}:00.000Z`;

describe('Setup (UC-28, UC-30)', () => {
  it('UC-28: allow, recognised by the GitLab sign-in, then Only my merge requests', async () => {
    const h = harness(scenario(at('09:00')));
    const after = await h.send({ type: 'setup:use', base: 'https://gitlab.company.test/' });
    expect(after.snapshot).toMatchObject({ setup: 'team', base: 'https://gitlab.company.test', me: { username: 'teo', name: 'Teo Eter' }, spaces: [] });
    expect(h.chrome.registered).toEqual([{ id: 'balto-gitlab', matches: ['https://gitlab.company.test/*'] }]);
    const alone = await h.send({ type: 'setup:alone' });
    expect(alone.snapshot.setup).toBe('ready');
    expect(alone.snapshot.mode).toBe('alone');
  });

  it('UC-28 E1: not signed in to GitLab', async () => {
    const h = harness(scenario(at('09:00')));
    h.s.model.signedInAs = null;
    const after = await h.send({ type: 'setup:use', base: 'https://gitlab.company.test' });
    expect(after.snapshot.setup).toBe('signin');
    expect(h.chrome.badge.text).toBe('!');
  });

  it('E1.4 AC4: Forget everything empties the storage and removes the page script', async () => {
    const h = harness(scenario(at('09:00')));
    await setUp(h);
    const after = await h.send({ type: 'forget' });
    expect(after.snapshot.setup).toBe('address');
    expect(h.chrome.registered).toEqual([]);
    expect(Object.keys(h.chrome.store)).toEqual([]);
  });
});

describe('The popup and the icon (E1.6)', () => {
  it('shows what waits on me, and the icon counts it', async () => {
    const h = harness(scenario(at('08:00')));
    const { teo, sam, ben } = h.s.people;
    h.s.model.requestReview(h.s.model.mr(h.s.api, 131, sam, { title: 'Retry failed webhooks', createdAt: at('07:00') }), sam, teo, at('08:00'));
    h.s.model.requestReview(h.s.model.mr(h.s.web, 128, ben, { title: 'Add rate limit headers', createdAt: at('07:00') }), ben, teo, at('07:30'));
    h.s.model.mr(h.s.web, 140, teo, { title: 'Idempotency keys' });
    const { snapshot } = await setUp(h);
    expect(snapshot.waiting.map((v) => v.iid)).toEqual([128, 131]);
    expect(snapshot.mine.map((v) => v.iid)).toEqual([140]);
    expect(h.chrome.badge).toEqual({ text: '2', colour: '#2f5bd3', title: 'Balto: 2 reviews are waiting on you' });
  });

  it('UX section 2: past the target the number takes the late colour', async () => {
    const h = harness(scenario(at('08:00')));
    const { teo, sam } = h.s.people;
    h.s.model.requestReview(h.s.model.mr(h.s.api, 131, sam, { createdAt: at('07:00') }), sam, teo, at('08:00'));
    await setUp(h);
    h.s.clock.set(at('13:00'));
    await h.send({ type: 'refresh' });
    expect(h.chrome.badge).toEqual({ text: '1', colour: '#b42318', title: 'Balto: 1 waiting, 1 past its target' });
  });

  it('E1.4 AC3: unreachable GitLab keeps the cache and records since when', async () => {
    const h = harness(scenario(at('08:00')));
    const { teo, sam } = h.s.people;
    h.s.model.requestReview(h.s.model.mr(h.s.api, 131, sam, { createdAt: at('07:00') }), sam, teo, at('08:00'));
    await setUp(h);
    const handle = h.s.model.handle.bind(h.s.model);
    h.s.model.handle = () => ({ status: 503, body: { message: 'down' } });
    h.s.clock.set(at('08:30'));
    await syncMine(h.deps);
    const { snapshot } = await h.send({ type: 'snapshot' });
    expect(snapshot.waiting.map((v) => v.iid)).toEqual([131]);
    expect(snapshot.unreachableSince).toBe(at('08:30'));
    h.s.model.handle = handle;
    await syncMine(h.deps);
    expect((await h.send({ type: 'snapshot' })).snapshot.unreachableSince).toBeNull();
  });
});

describe('The dispatcher (E2.2)', () => {
  async function waitingOnTeo(now = at('08:00')) {
    const h = harness(scenario(now));
    const { teo, sam } = h.s.people;
    const mr = h.s.model.mr(h.s.api, 131, sam, { title: 'Retry failed webhooks', createdAt: at('07:00') });
    await setUp(h);
    h.s.clock.set(at('08:05'));
    h.s.model.requestReview(mr, sam, teo, at('08:05'));
    await h.send({ type: 'refresh' });
    return { h, mr };
  }

  it('the ladder: a review requested is told at once, in Chrome, with two buttons', async () => {
    const { h } = await waitingOnTeo();
    expect(h.chrome.history.map((n) => n.title)).toEqual(['Sam asks for your review: Retry failed webhooks']);
    const shown = h.chrome.shown.get('balto|payments/api!131');
    expect(shown?.message).toBe('!131 · Sam · payments/api');
    expect(shown?.buttons).toEqual([{ title: 'Review in GitLab' }, { title: 'Commit to a time' }]);
  });

  it('E2.2 AC3: a newer moment replaces the older; the MR no longer waiting withdraws it', async () => {
    const { h, mr } = await waitingOnTeo();
    h.s.clock.set(at('12:10'));
    await syncMine(h.deps);
    await dispatch(h.deps);
    expect(h.chrome.history.map((n) => n.title)).toEqual(['Sam asks for your review: Retry failed webhooks', 'Review waiting 4 h 5 min: Retry failed webhooks']);
    expect([...h.chrome.shown.keys()]).toEqual(['balto|payments/api!131']);
    h.s.model.approve(mr, h.s.people.teo, at('12:20'));
    h.s.clock.set(at('12:21'));
    await h.send({ type: 'refresh' });
    expect(h.chrome.shown.size).toBe(0);
  });

  it('E2.2 AC1: nothing is shown when the fresh read says the holder changed', async () => {
    const { h, mr } = await waitingOnTeo();
    h.s.clock.set(at('12:10'));
    // GitLab changed after the last sync: Teo is no longer the reviewer.
    h.s.model.handle({ method: 'PUT', path: `/api/v4/projects/${encodeURIComponent('payments/api')}/merge_requests/131`, body: { reviewer_ids: [h.s.people.ben.id] } });
    void mr;
    await dispatch(h.deps);
    expect(h.chrome.history.map((n) => n.title)).toEqual(['Sam asks for your review: Retry failed webhooks']);
  });

  it('E2.2 AC2: held outside working hours, shown when they start', async () => {
    const h = harness(scenario(at('17:00')));
    const { teo, sam } = h.s.people;
    const mr = h.s.model.mr(h.s.api, 131, sam, { createdAt: at('07:00') });
    await setUp(h);
    h.s.model.requestReview(mr, sam, teo, at('17:00'));
    await h.send({ type: 'refresh' });
    expect(h.chrome.history).toEqual([]);
    h.s.clock.set(at('07:01', 24));
    await syncMine(h.deps);
    await dispatch(h.deps);
    expect(h.chrome.history.map((n) => n.title)).toEqual(['Sam asks for your review: MR 131']);
  });

  it('E2.2 AC2: the daily cap holds the fourth reminder', async () => {
    const h = harness(scenario(at('08:00')));
    const { teo, sam } = h.s.people;
    const mrs = [131, 132, 133, 134].map((iid) => h.s.model.mr(h.s.api, iid, sam, { createdAt: at('07:00') }));
    await setUp(h);
    for (const [i, mr] of mrs.entries()) {
      h.s.clock.set(at(`08:1${i}`));
      h.s.model.requestReview(mr, sam, teo, at(`08:1${i}`));
      await h.send({ type: 'refresh' });
    }
    expect(h.chrome.history).toHaveLength(3);
  });

  it('UC-07 A2: a snoozed review is not reminded and leaves the list', async () => {
    const { h } = await waitingOnTeo();
    const answer = await h.send({ type: 'act', act: 'snooze', key: 'payments/api!131', until: at('14:00') });
    expect(answer.snapshot.waiting).toEqual([]);
    h.s.clock.set(at('12:10'));
    await syncMine(h.deps);
    await dispatch(h.deps);
    expect(h.chrome.history).toHaveLength(1);
  });

  it('notifications off: nothing is shown, the icon still counts', async () => {
    const h = harness(scenario(at('08:00')));
    const { teo, sam } = h.s.people;
    const mr = h.s.model.mr(h.s.api, 131, sam, { createdAt: at('07:00') });
    await setUp(h);
    await h.send({ type: 'settings', notifications: false });
    h.s.model.requestReview(mr, sam, teo, at('08:05'));
    h.s.clock.set(at('08:06'));
    await h.send({ type: 'refresh' });
    expect(h.chrome.history).toEqual([]);
    expect(h.chrome.badge.text).toBe('1');
  });
});

describe('Actions that change GitLab (E3.4)', () => {
  it('UC-07 A1: a commitment is kept, shows on the row, and the target reminder gives way', async () => {
    const h = harness(scenario(at('08:00')));
    const { teo, sam } = h.s.people;
    const mr = h.s.model.mr(h.s.api, 131, sam, { createdAt: at('07:00') });
    await setUp(h);
    h.s.model.requestReview(mr, sam, teo, at('08:05'));
    await h.send({ type: 'refresh' });
    const answer = await h.send({ type: 'act', act: 'commit', key: 'payments/api!131', by: at('14:00') });
    expect(answer.snapshot.waiting[0]?.commitment).toBe(at('14:00'));
    h.s.clock.set(at('12:30'));
    await syncMine(h.deps);
    await dispatch(h.deps);
    expect(h.chrome.history.map((n) => n.title)).toEqual(['Sam asks for your review: MR 131']);
    h.s.clock.set(at('14:01'));
    await dispatch(h.deps);
    expect(h.chrome.history.at(-1)?.title).toBe('You said by 15:00: MR 131');
  });

  it('UC-06 A4: Take it sets me as reviewer in GitLab; the card changes when GitLab answered', async () => {
    const h = harness(scenario(at('08:00')));
    const { sam } = h.s.people;
    h.s.model.mr(h.s.api, 131, sam, { createdAt: at('07:00') });
    h.s.model.project('payments/balto-team', [], { topics: ['balto-team'] });
    const space = h.s.model.projects.at(-1)!;
    h.s.model.putFile(space, 'main', 'team.json', JSON.stringify({ schema: 1, name: 'Payments', projects: [{ path: 'payments/api' }], agreement: { version: 1, publishedAt: at('07:00'), publishedBy: 'teo', responseTargetHours: 4, escalationBufferHours: 2, reminderCapPerDay: 3, openReviewLimit: 5, sparringLimit: 2, hintSizeLines: 400, digestTime: '09:00', preWeekendTime: '15:00', urgentLabel: 'urgent' }, holidays: [], jiraUrl: null }));
    space.branches.members = {};
    await setUp(h, 'payments/balto-team');
    const before = await h.send({ type: 'snapshot' });
    expect(before.snapshot.needsReviewer.map((v) => [v.iid, v.actions])).toEqual([[131, ['take', 'dismiss']]]);
    const answer = await h.send({ type: 'act', act: 'take', key: 'payments/api!131', username: 'teo' });
    expect(answer.ok).toBe(true);
    expect(answer.snapshot.waiting.map((v) => v.iid)).toEqual([131]);
    // UC-06 A4: whoever took it is not told that it was assigned.
    expect(h.chrome.history).toEqual([]);
  });

  it('a refused write changes nothing and says it in GitLab\'s words', async () => {
    const h = harness(scenario(at('08:00')));
    const { sam, ben, teo } = h.s.people;
    const mr = h.s.model.mr(h.s.api, 131, sam, { createdAt: at('07:00') });
    h.s.model.requestReview(mr, sam, teo, at('08:00'));
    await setUp(h);
    h.s.model.groups[0]!.members = h.s.model.groups[0]!.members.map((m) => (m.userId === teo.id ? { ...m, accessLevel: 20 } : m));
    const answer = await h.send({ type: 'act', act: 'hand_off', key: 'payments/api!131', username: 'ben', wrongPerson: false });
    expect(answer).toMatchObject({ ok: false, error: 'GitLab did not accept this: You are not allowed to change reviewers of this merge request.' });
    expect(mr.reviewers.map((r) => r.userId)).toEqual([teo.id]);
    void ben;
  });
});

describe('Settings', () => {
  it('Switch team goes back to Setup\'s step 3 and keeps my own MRs', async () => {
    const h = harness(scenario(at('09:00')));
    await setUp(h);
    const answer = await h.send({ type: 'setup:switch' });
    expect(answer.snapshot.setup).toBe('team');
    expect(answer.snapshot.me?.username).toBe('teo');
  });

  it('UX section 4: when Chrome no longer allows the address, Setup asks again', async () => {
    const h = harness(scenario(at('09:00')));
    await setUp(h);
    h.chrome.permissions.contains = async () => false;
    expect((await h.send({ type: 'snapshot' })).snapshot.setup).toBe('address');
  });
});
