import { describe, expect, it } from 'vitest';
import { harness, setUp } from '../../test/harness';
import { scenario } from '../../test/scenario';
import { dispatch, noteFor } from './dispatcher';
import { emptyMemberFile } from '../teamspace/schemas';
import { EMPTY_LOG, type Log } from './model';
import type { Snapshot } from './service';
import { syncMine, syncTeam } from './sync';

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

  it('UC-28 A4: a token is for one GitLab: allowing another address drops it, the same address keeps it', async () => {
    const h = harness(scenario(at('09:00')));
    await setUp(h);
    expect((await h.send({ type: 'settings', token: 'glpat-company' })).snapshot.tokenSet).toBe(true);
    expect((await h.send({ type: 'setup:use', base: 'https://gitlab.company.test/' })).snapshot.tokenSet).toBe(true);
    // Moving from the company's GitLab to GitLab.com, or back, never sends one's token to the other.
    expect((await h.send({ type: 'setup:use', base: 'https://gitlab.example.test' })).snapshot.tokenSet).toBe(false);
  });

  it('GitLab.com: every list Balto asks GitLab for is the member\'s own, never one of the whole installation', async () => {
    const h = harness(scenario(at('08:00')));
    const { sam, teo } = h.s.people;
    const mr = h.s.model.mr(h.s.api, 131, sam, { createdAt: at('07:00') });
    h.s.model.requestReview(mr, sam, teo, at('07:10'));
    h.s.model.project('payments/balto-team', [], { topics: ['balto-team'] });
    const space = h.s.model.projects.at(-1)!;
    h.s.model.putFile(space, 'main', 'team.json', JSON.stringify({ schema: 1, name: 'Payments', projects: [{ path: 'payments/api' }], agreement: { version: 1, publishedAt: at('07:00'), publishedBy: 'teo', responseTargetHours: 4, escalationBufferHours: 2, reminderCapPerDay: 3, openReviewLimit: 5, sparringLimit: 2, hintSizeLines: 400, digestTime: '09:00', preWeekendTime: '15:00', urgentLabel: 'urgent' }, holidays: [], jiraUrl: null }));
    space.branches.members = {};
    await setUp(h, 'payments/balto-team');
    await syncMine(h.deps, { force: true });
    await syncTeam(h.deps, { force: true });
    await h.send({ type: 'space:groups' });
    const lists = h.s.model.log.filter((r) => r.method === 'GET').map((r) => r.path).filter((p) => /^\/api\/v4\/(merge_requests|projects|groups|users)\?/.test(p));
    const scoped: [RegExp, RegExp][] = [
      [/^\/api\/v4\/merge_requests\?/, /[?&](author_username|reviewer_username)=/],
      [/^\/api\/v4\/projects\?/, /[?&]membership=true/],
      [/^\/api\/v4\/groups\?/, /[?&]all_available=false/],
      [/^\/api\/v4\/users\?/, /[?&]username=/],
    ];
    expect(lists.some((p) => p.startsWith('/api/v4/merge_requests?'))).toBe(true);
    expect(lists.some((p) => p.startsWith('/api/v4/projects?'))).toBe(true);
    for (const path of lists) expect(scoped.some(([list, filter]) => list.test(path) && filter.test(path)), path).toBe(true);
  });

  it('UC-28 E1: not signed in to GitLab', async () => {
    const h = harness(scenario(at('09:00')));
    h.s.model.signedInAs = null;
    const after = await h.send({ type: 'setup:use', base: 'https://gitlab.company.test' });
    expect(after.snapshot.setup).toBe('signin');
    expect(h.chrome.badge.text).toBe('!');
  });

  it('UC-28 E6: another GitLab user in this browser starts clean: the first user\'s inbox, snoozes, dismissals and hours are forgotten', async () => {
    const h = harness(scenario(at('08:00')));
    const { teo, sam, ben } = h.s.people;
    const [snoozed, dismissed, told] = [131, 132, 133].map((iid) => h.s.model.mr(h.s.api, iid, ben, { createdAt: at('07:00') }));
    await setUp(h);
    // Teo is asked for three reviews. He snoozes one and dismisses one, starts a session and sets his own hours.
    h.s.clock.set(at('08:05'));
    for (const mr of [snoozed, dismissed, told]) h.s.model.requestReview(mr!, ben, teo, at('08:05'));
    // Sam reviews !132 too.
    h.s.model.requestReview(dismissed!, ben, sam, at('08:05'));
    await h.send({ type: 'refresh' });
    await h.send({ type: 'act', act: 'snooze', key: 'payments/api!131', until: at('14:00') });
    await h.send({ type: 'act', act: 'dismiss', key: 'payments/api!132' });
    await h.send({ type: 'session', minutes: 90 });
    const mine = (await h.send({ type: 'hours', workingHours: { mon: { from: '10:00', to: '12:00' } } })).snapshot;
    expect(mine).toMatchObject({ unread: 3, snoozed: [{ iid: 131 }], dismissed: [{ iid: 132 }], session: { until: at('09:35') }, myFile: { workingHours: { mon: { from: '10:00', to: '12:00' } } } });
    expect([...h.chrome.shown.keys()]).toEqual(['balto|payments/api!133']);
    // Sam signs in to GitLab in this browser: Balto is not signed in, and then recognises Sam.
    h.s.model.signedInAs = sam.id;
    expect((await h.send({ type: 'refresh' })).snapshot.setup).toBe('signin');
    const { snapshot } = await h.send({ type: 'setup:signin' });
    expect(snapshot).toMatchObject({ setup: 'team', me: { username: 'sam' }, inbox: [], unread: 0, waiting: [], snoozed: [], dismissed: [], session: null });
    expect(snapshot.myFile).toEqual(emptyMemberFile());
    // Nothing of Teo's is left in storage or on screen.
    expect(h.chrome.store.log).toEqual(EMPTY_LOG);
    expect(h.chrome.store.local ?? null).toBeNull();
    expect(h.chrome.shown.size).toBe(0);
    // Sam's own Balto: the review Teo dismissed waits on Sam, and Sam's hours are the usual ones.
    const alone = (await h.send({ type: 'setup:alone' })).snapshot;
    expect(alone.waiting.map((v) => v.iid)).toEqual([132]);
    expect(alone).toMatchObject({ dismissed: [], snoozed: [], session: null, offUntil: null });
    expect(alone.inbox.flatMap((g) => g.entries).every((e) => e.at >= at('08:05') && e.mr === 'payments/api!132')).toBe(true);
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

  it('UC-09: a reminder is held while the fresh read of its MR fails, and shown once it works', async () => {
    const { h } = await waitingOnTeo();
    const first = 'Sam asks for your review: Retry failed webhooks';
    const log = () => h.chrome.store.log as Log;
    const settled = Object.keys(log().done);
    // 13:10 in Bern: the target has passed. Balto last read the MR hours ago, and GitLab does not answer.
    h.s.clock.set(at('12:10'));
    const handle = h.s.model.handle.bind(h.s.model);
    h.s.model.handle = () => ({ status: 503, body: { message: 'down' } });
    await dispatch(h.deps);
    expect(h.chrome.history.map((n) => n.title)).toEqual([first]);
    // Not signed in to GitLab: the same.
    h.s.model.handle = handle;
    h.s.model.signedInAs = null;
    h.s.clock.set(at('12:11'));
    await dispatch(h.deps);
    expect(h.chrome.history.map((n) => n.title)).toEqual([first]);
    // Held, not settled: no moment was decided and nothing was added to the Inbox.
    expect(Object.keys(log().done)).toEqual(settled);
    expect(log().inbox).toHaveLength(1);
    // GitLab answers again: the reminder is shown at the next pass.
    h.s.model.signedInAs = h.s.people.teo.id;
    h.s.clock.set(at('12:12'));
    await dispatch(h.deps);
    expect(h.chrome.history.map((n) => n.title)).toEqual([first, 'Review waiting 4 h 7 min: Retry failed webhooks']);
    expect(log().inbox).toHaveLength(2);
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

  it('UC-09: with notifications off or blocked, nothing is shown and the Inbox still says it', async () => {
    const h = harness(scenario(at('08:00')));
    const { teo, sam } = h.s.people;
    const a = h.s.model.mr(h.s.api, 131, sam, { createdAt: at('07:00') });
    const b = h.s.model.mr(h.s.api, 132, sam, { createdAt: at('07:00') });
    await setUp(h);
    const inbox = (s: Snapshot) => s.inbox.map((g) => [g.mr, g.entries[0]?.kind, g.entries[0]?.event]);
    // Turned off in Settings.
    await h.send({ type: 'settings', notifications: false });
    h.s.model.requestReview(a, sam, teo, at('08:05'));
    h.s.clock.set(at('08:06'));
    const off = (await h.send({ type: 'refresh' })).snapshot;
    expect(h.chrome.history).toEqual([]);
    expect(inbox(off)).toEqual([['payments/api!131', 'assigned', 'Sam asks for your review']]);
    expect(off.unread).toBe(1);
    // Turned on again: what was settled is not replayed.
    await h.send({ type: 'settings', notifications: true });
    expect(h.chrome.history).toEqual([]);
    // Blocked by the host: the same.
    h.chrome.permission = 'denied';
    h.s.model.requestReview(b, sam, teo, at('08:10'));
    h.s.clock.set(at('08:11'));
    const blocked = (await h.send({ type: 'refresh' })).snapshot;
    expect(h.chrome.history).toEqual([]);
    expect(inbox(blocked)).toEqual([['payments/api!132', 'assigned', 'Sam asks for your review'], ['payments/api!131', 'assigned', 'Sam asks for your review']]);
    // The digest and the list before the weekend too: Friday, 16:05 in Bern.
    h.s.clock.set(at('15:05', 27));
    const friday = (await h.send({ type: 'refresh' })).snapshot;
    expect(h.chrome.history).toEqual([]);
    expect(friday.inbox.map((g) => g.entries[0]?.kind)).toEqual(['weekend', 'digest', 'assigned', 'assigned']);
    // Allowed again: nothing of it comes afterwards.
    h.chrome.permission = 'granted';
    await h.send({ type: 'refresh' });
    expect(h.chrome.history).toEqual([]);
  });

  it('UC-09: one notification counts once against the daily cap, and an urgent one not at all', async () => {
    const h = harness(scenario(at('08:00')));
    const { teo, sam } = h.s.people;
    const [first, second, urgent] = [131, 132, 133].map((iid) => h.s.model.mr(h.s.api, iid, sam, { createdAt: at('07:00'), labels: iid === 133 ? ['urgent'] : [] }));
    await setUp(h);
    const pass = async (time: string) => {
      h.s.clock.set(at(time));
      return (await h.send({ type: 'refresh' })).snapshot.notifications.status;
    };
    h.s.model.requestReview(first!, sam, teo, at('08:05'));
    expect(await pass('08:05')).toMatchObject({ shownToday: 1, cap: 3 });
    // 13:10 in Bern: "due soon" and "past the target" are both due. One notification settles both, and counts once.
    expect(await pass('12:10')).toMatchObject({ shownToday: 2, words: 'Reminders reach your desktop now: 2 of 3 today.' });
    expect(h.chrome.history).toHaveLength(2);
    // An urgent review is shown and does not count, in this pass or in a later one.
    h.s.model.requestReview(urgent!, sam, teo, at('12:11'));
    expect(await pass('12:11')).toMatchObject({ shownToday: 2 });
    expect(await pass('12:12')).toMatchObject({ shownToday: 2 });
    expect(h.chrome.history.at(-1)?.title).toBe('Urgent: Sam asks for your review: MR 133');
    // So the third reminder of the day still reaches the desktop.
    h.s.model.requestReview(second!, sam, teo, at('12:13'));
    expect(await pass('12:13')).toMatchObject({ shownToday: 3, going: false, words: 'Today\'s 3 reminders are used. Urgent ones still come.' });
    expect(h.chrome.history.map((n) => n.title)).toEqual(['Sam asks for your review: MR 131', 'Review waiting 4 h 5 min: MR 131', 'Urgent: Sam asks for your review: MR 133', 'Sam asks for your review: MR 132']);
  });

  it('UC-09: a reminder over the daily cap is in the Inbox, not on the desktop', async () => {
    const h = harness(scenario(at('08:00')));
    const { teo, sam } = h.s.people;
    const mrs = [131, 132, 133, 134].map((iid) => h.s.model.mr(h.s.api, iid, sam, { createdAt: at('07:00') }));
    await setUp(h);
    for (const [i, mr] of mrs.entries()) {
      h.s.clock.set(at(`08:1${i}`));
      h.s.model.requestReview(mr, sam, teo, at(`08:1${i}`));
      await h.send({ type: 'refresh' });
    }
    const { snapshot } = await h.send({ type: 'snapshot' });
    expect(h.chrome.history.map((n) => n.title)).toEqual(['Sam asks for your review: MR 131', 'Sam asks for your review: MR 132', 'Sam asks for your review: MR 133']);
    expect(h.chrome.shown.has('balto|payments/api!134')).toBe(false);
    expect(snapshot.inbox.map((g) => [g.mr, g.entries[0]?.event, g.unread])).toEqual([
      ['payments/api!134', 'Sam asks for your review', true],
      ['payments/api!133', 'Sam asks for your review', true],
      ['payments/api!132', 'Sam asks for your review', true],
      ['payments/api!131', 'Sam asks for your review', true],
    ]);
    expect(snapshot.unread).toBe(4);
    // It is settled: not shown at a later pass, and not the next day when the count starts again.
    h.s.clock.set(at('08:20'));
    await h.send({ type: 'refresh' });
    h.s.clock.set(at('07:05', 24));
    await h.send({ type: 'refresh' });
    expect(h.chrome.history.map((n) => n.title)).not.toContain('Sam asks for your review: MR 134');
    expect((await h.send({ type: 'snapshot' })).snapshot.inbox.find((g) => g.mr === 'payments/api!134')?.entries.filter((e) => e.kind === 'assigned')).toHaveLength(1);
  });

  it('UC-09: "changes requested" names the reviewer who asked, not the author', async () => {
    const h = harness(scenario(at('08:00')));
    const { teo, ben } = h.s.people;
    const mr = h.s.model.mr(h.s.web, 140, teo, { title: 'Idempotency keys', createdAt: at('07:00') });
    h.s.model.requestReview(mr, teo, ben, at('07:30'));
    await setUp(h);
    h.s.clock.set(at('09:00'));
    h.s.model.requestChanges(mr, ben, at('09:00'));
    const { snapshot } = await h.send({ type: 'refresh' });
    expect(h.chrome.history.map((n) => n.title)).toEqual(['Ben asked for changes: Idempotency keys']);
    expect(snapshot.inbox[0]?.entries[0]?.event).toBe('Ben asked for changes');
    // The MR is with its author now: the holder is Teo, and Ben is the one who answered.
    const view = snapshot.mine[0]!;
    expect(view).toMatchObject({ state: 'with_author', holders: [{ username: 'teo' }], answeredBy: [{ username: 'ben' }] });
    // When nobody is known, nobody is named: never the author.
    expect(noteFor('changes_requested', { ...view, answeredBy: [] }, at('09:00'))?.title).toBe('A reviewer asked for changes: Idempotency keys');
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

describe('Comments on my MRs (UC-09 A6, UC-24 A9)', () => {
  const KEY = 'payments/web!140';
  const comments = (s: Snapshot) => s.inbox.filter((g) => g.comments !== null);

  /** Teo's MR !140, in review with Sam since 07:05, and Teo's review of Sam's !131. */
  async function myMr() {
    const h = harness(scenario(at('08:00')));
    const { teo, sam } = h.s.people;
    const mr = h.s.model.mr(h.s.web, 140, teo, { title: 'Idempotency keys', createdAt: at('07:00') });
    h.s.model.requestReview(mr, teo, sam, at('07:05'));
    const review = h.s.model.mr(h.s.api, 131, sam, { title: 'Retry failed webhooks', createdAt: at('07:00') });
    h.s.model.requestReview(review, sam, teo, at('07:10'));
    await setUp(h);
    return { h, mr, review };
  }

  it('UC-09 A6: a comment someone else starts on my MR is one Inbox entry under Comments, never on the desktop, and the Inbox\'s dot does not count it', async () => {
    const { h, mr } = await myMr();
    const before = h.chrome.history.length;
    const unread = (await h.send({ type: 'snapshot' })).snapshot.unread;
    h.s.clock.set(at('08:10'));
    h.s.model.thread(mr, h.s.people.sam, 'SECRET why a new table?', at('08:10'));
    const { snapshot } = await h.send({ type: 'refresh' });
    expect(comments(snapshot)).toMatchObject([{ id: `comments|${KEY}`, mr: KEY, comments: 1, unread: true, settled: false, needsMe: true, view: { key: KEY } }]);
    expect(comments(snapshot)[0]?.entries.map((e) => [e.kind, e.event, e.mrTitle, e.message])).toEqual([['comments', '1 new unresolved comment', 'Idempotency keys', '!140 · Teo · payments/web']]);
    expect(snapshot.comments).toEqual({ open: 1, unread: true });
    // Not shown on the desktop, not counted against the cap, and not in the Inbox's dot.
    expect(h.chrome.history.length).toBe(before);
    expect(snapshot.notifications.status.shownToday).toBe(h.chrome.history.length);
    expect(snapshot.unread).toBe(unread);
  });

  it('UC-09 A6: the number is what is open now; a reply or my own thread is nothing new; when every comment is resolved the entries are read and dimmed; one that opens again is new', async () => {
    const { h, mr } = await myMr();
    const { teo, sam, ana } = h.s.people;
    h.s.clock.set(at('08:10'));
    const why = h.s.model.thread(mr, sam, 'SECRET why?', at('08:10'));
    await h.send({ type: 'refresh' });
    h.s.clock.set(at('08:20'));
    h.s.model.reply(mr, why, teo, 'SECRET because', at('08:15'));
    h.s.model.thread(mr, teo, 'SECRET note to self', at('08:16'));
    const nit = h.s.model.thread(mr, ana, 'SECRET nit', at('08:17'));
    h.s.model.thread(mr, sam, 'SECRET and this?', at('08:18'));
    let { snapshot } = await h.send({ type: 'refresh' });
    expect(comments(snapshot)).toHaveLength(1);
    expect(comments(snapshot)[0]?.comments).toBe(3);
    expect(comments(snapshot)[0]?.entries.map((e) => e.event)).toEqual(['2 new unresolved comments', '1 new unresolved comment']);
    // The same answer read again is nothing new.
    h.s.clock.set(at('08:25'));
    ({ snapshot } = await h.send({ type: 'refresh' }));
    expect(comments(snapshot)[0]?.entries).toHaveLength(2);
    // Resolved one by one: the number follows; when none is open the entries are read and nothing is left to do.
    h.s.model.resolve(mr, why, true, at('08:26'));
    h.s.clock.set(at('08:27'));
    ({ snapshot } = await h.send({ type: 'refresh' }));
    expect(snapshot.comments.open).toBe(2);
    for (const id of h.s.model.mrs.find((m) => m === mr)!.notes.flatMap((n) => (n.discussionId && n.discussionId !== why && n.authorId !== teo.id ? [n.discussionId] : []))) h.s.model.resolve(mr, id, true, at('08:28'));
    h.s.clock.set(at('08:29'));
    ({ snapshot } = await h.send({ type: 'refresh' }));
    expect(snapshot.comments).toEqual({ open: 0, unread: false });
    expect(comments(snapshot)[0]).toMatchObject({ comments: 0, settled: true, needsMe: false, unread: false });
    // Opened again, it is new.
    h.s.model.resolve(mr, nit, false, at('08:30'));
    h.s.clock.set(at('08:31'));
    ({ snapshot } = await h.send({ type: 'refresh' }));
    expect(comments(snapshot)[0]).toMatchObject({ comments: 1, settled: false, unread: true });
    expect(comments(snapshot)[0]?.entries[0]?.event).toBe('1 new unresolved comment');
  });

  it('UC-09 A6: "inbox:read" with comments marks only the entries under Comments read, and without, only the others', async () => {
    const { h, mr } = await myMr();
    h.s.clock.set(at('08:10'));
    h.s.model.thread(mr, h.s.people.sam, 'SECRET why?', at('08:10'));
    await h.send({ type: 'refresh' });
    let { snapshot } = await h.send({ type: 'inbox:read' });
    expect(snapshot.unread).toBe(0);
    expect(snapshot.comments.unread).toBe(true);
    ({ snapshot } = await h.send({ type: 'inbox:read', comments: true }));
    expect(snapshot.comments).toEqual({ open: 1, unread: false });
  });

  it('UC-24 A9: the threads are read only for my own open MRs, and again only when GitLab\'s updated_at moved', async () => {
    const { h, mr } = await myMr();
    const asked = () => h.s.model.log.filter((r) => r.path.includes('/discussions')).map((r) => r.path.split('?')[0]);
    expect(asked()).toEqual(['/api/v4/projects/payments%2Fweb/merge_requests/140/discussions']);
    h.s.clock.set(at('08:10'));
    await h.send({ type: 'refresh' });
    await syncMine(h.deps);
    expect(asked()).toHaveLength(1);
    h.s.model.thread(mr, h.s.people.sam, 'SECRET why?', at('08:10'));
    await syncMine(h.deps);
    expect(asked()).toHaveLength(2);
    // Every read is a GET; nothing is written to a discussion.
    expect(h.s.model.log.every((r) => r.method === 'GET')).toBe(true);
  });

  it('UC-24 A9: an answer that lacks a field is reader out of date, and nothing is counted for that MR', async () => {
    const { h, mr } = await myMr();
    h.s.clock.set(at('08:10'));
    h.s.model.thread(mr, h.s.people.sam, 'SECRET why?', at('08:10'));
    const handle = h.s.model.handle.bind(h.s.model);
    h.s.model.handle = (request) => {
      const answer = handle(request);
      if (!request.path.includes('/discussions')) return answer;
      return { ...answer, body: (answer.body as { notes: Record<string, unknown>[] }[]).map((d) => ({ ...d, notes: d.notes.map(({ resolvable: _r, ...note }) => note) })) };
    };
    const { snapshot } = await h.send({ type: 'refresh' });
    expect(snapshot.failure).toMatchObject({ kind: 'reader_out_of_date', detail: 'Cannot find whether a note can be resolved.' });
    expect(snapshot.comments.open).toBe(0);
    expect(comments(snapshot)).toEqual([]);
  });

  it('rule 2: no comment text reaches storage, only the ids of threads and whether each is resolved', async () => {
    const { h, mr, review } = await myMr();
    h.s.clock.set(at('08:10'));
    h.s.model.thread(mr, h.s.people.sam, 'SECRET why a new table?', at('08:10'));
    h.s.model.thread(review, h.s.people.teo, 'SECRET my question on Sam\'s MR', at('08:10'));
    await h.send({ type: 'refresh' });
    const stored = JSON.stringify(h.chrome.store);
    expect(stored).not.toMatch(/SECRET|new table/);
    const cache = h.chrome.store.cache as { threads: Record<string, { threads: object[] }> };
    expect(Object.keys(cache.threads)).toEqual([KEY]);
    for (const thread of cache.threads[KEY]!.threads) expect(Object.keys(thread).sort()).toEqual(['id', 'resolved']);
  });
});
