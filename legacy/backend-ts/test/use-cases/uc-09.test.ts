import { describe, expect, it } from 'vitest';
import { C, type FreshLookDoc, type NotificationDoc, type ReminderDoc } from '../../src/core/model';
import type { NotificationChannel, NotificationMessage } from '../../src/core/ports';
import { CLIENT, createHarness, observation, user, type Agent } from '../support/harness';

// The harness starts on Monday 23 November 2026 at 09:00 UTC, 10:00 in Bern. Everyone works 09:00 to 17:00 in Bern.
const utc = (day: string, time: string) => `2026-11-${day}T${time}:00.000Z`;
const AGREEMENT = {
  responseTargetMinutes: 240,
  escalationBufferMinutes: 120,
  dailyReminderCap: 3,
  sparringTicketLimit: 2,
  sparringHintLines: 400,
  openReviewLimit: 5,
  authorOpenMrLimit: null,
  digestTime: '09:00',
  preWeekendCheckTime: '14:00',
  projectResponseTargets: [],
};

type Person = { agent: Agent; memberId: string };
type Activity = NonNullable<Parameters<typeof observation>[0]>['activity'];

/** Teo, the author and admin, with Ana, Ben and Mia in the project and a published agreement. */
async function setup() {
  const h = await createHarness();
  const team = await h.teamWithProject();
  const teoId: string = (await team.agent.get('/api/app/session')).body.member.id;
  await team.agent.patch(`/api/app/members/${teoId}`).set(CLIENT).send({ gitlabUsername: 'teo' }).expect(200);
  const join = async (first: string): Promise<Person> => {
    const username = first.toLowerCase();
    const person = await h.join(team.invite, `${username}@company.com`, [first, 'Member']);
    await person.agent.patch(`/api/app/members/${person.memberId}`).set(CLIENT).send({ gitlabUsername: username }).expect(200);
    return person;
  };
  const ana = await join('Ana');
  const ben = await join('Ben');
  const mia = await join('Mia');
  await team.agent.put('/api/app/agreement/draft').set(CLIENT).send(AGREEMENT).expect(200);
  await team.agent.post('/api/app/agreement/publish').set(CLIENT).send().expect(200);
  const names = new Map([[teoId, 'teo'], [ana.memberId, 'ana'], [ben.memberId, 'ben'], [mia.memberId, 'mia']]);

  let updated = Date.parse(utc('23', '08:00'));
  /** A browser reports the MR. Each report is a new observation, so the MR is fresh afterwards. */
  const see = async (overrides: Parameters<typeof observation>[0] = {}): Promise<string> => {
    updated += 1000;
    const sent = await h.send(team.token.secret, [observation({ gitlabUpdatedAt: new Date(updated).toISOString(), ...overrides })]).expect(200);
    return sent.body.results[0].mergeRequestId as string;
  };
  const reviewer = (username: string, state: 'unreviewed' | 'requested_changes' | 'approved' = 'unreviewed') => [{ user: user(username, username), state }];
  /** An MR on which the author set the reviewer in GitLab. */
  const chosen = (iid: number, username: string, extra: Parameters<typeof observation>[0] = {}) => see({ iid, reviewers: reviewer(username), ...extra });
  const card = async (id: string, agent: Agent = team.agent) => (await agent.get(`/api/app/merge-requests/${id}`).expect(200)).body;
  const notifications = async () => (await h.store.query<NotificationDoc>(C.notifications, [['teamId', '==', team.teamId]])).sort((a, b) => (a.sentAt < b.sentAt ? -1 : a.sentAt > b.sentAt ? 1 : a.id < b.id ? -1 : 1));
  /** What was sent, oldest first: the step and who received it. */
  const sent = async () => (await notifications()).filter((n) => n.status === 'sent').map((n) => `${n.step} to ${names.get(n.memberId)}`);
  const reminders = async (id: string) => h.store.query<ReminderDoc>(C.reminders, [['mergeRequestId', '==', id]]);
  const reminder = async (id: string, step: string) => (await reminders(id)).find((r) => r.step === step);
  return { h, team, teoId, ana, ben, mia, see, chosen, reviewer, card, notifications, sent, reminders, reminder };
}

/** A channel for the tests: it records what it was asked to send. */
function channel(delivers = true): NotificationChannel & { messages: { to: string; message: NotificationMessage }[] } {
  const messages: { to: string; message: NotificationMessage }[] = [];
  return {
    name: 'test',
    messages,
    send: async (to, message) => {
      messages.push({ to, message });
      return delivers ? { delivered: true } : { delivered: false, reason: 'gone' };
    },
  };
}

describe('UC-09 Escalate overdue reviews', () => {
  it('UC-09 main flow steps 2 and 3: the reviewer is told of the review, reminded once at the target, and the author is offered a reassignment after the buffer', async () => {
    const { h, chosen, sent, card } = await setup();
    const id = await chosen(1, 'ana');
    await h.runWorker();
    expect(await sent()).toEqual(['assigned to ana']);

    h.advance(239);
    await chosen(1, 'ana');
    await h.runWorker();
    expect(await sent()).toEqual(['assigned to ana']);

    h.advance(2);
    await chosen(1, 'ana');
    await h.runWorker();
    await h.runWorker();
    expect(await sent()).toEqual(['assigned to ana', 'target_missed to ana']);

    h.advance(120);
    await chosen(1, 'ana');
    await h.runWorker();
    expect(await sent()).toEqual(['assigned to ana', 'target_missed to ana', 'reassign_offer to teo']);
    expect((await card(id)).summary.nextAction).toBe('reassign');
  });

  it('UC-09 main flow: a notification says which MR it is about and opens it, and carries no text from GitLab but the title', async () => {
    const { h, ana, chosen } = await setup();
    const push = channel();
    h.deps.channels = [push];
    const id = await chosen(1, 'ana');
    await h.runWorker();
    expect(push.messages).toHaveLength(1);
    expect(push.messages[0]?.to).toBe(ana.memberId);
    expect(push.messages[0]?.message).toMatchObject({ step: 'assigned', urgent: false, title: 'Review: PAY-123 Retry failed payouts', link: `https://balto.test/merge-requests/${id}` });
  });

  it('UC-09 A1: while the author holds the MR, the author is reminded after 24 working hours without activity, and the reviewer is not', async () => {
    const { h, see, chosen, reviewer, sent } = await setup();
    await chosen(3, 'ana');
    await h.runWorker();
    h.advance(20);
    const asked: Activity = [{ kind: 'changes_requested', actor: user('ana', 'ana'), at: h.now().toISOString() }];
    await see({ iid: 3, reviewers: reviewer('ana', 'requested_changes'), activity: asked });
    // Three working days later, less a minute.
    h.setNow(utc('26', '09:19'));
    await see({ iid: 3, reviewers: reviewer('ana', 'requested_changes'), activity: asked });
    await h.runWorker();
    expect(await sent()).toEqual(['assigned to ana']);
    h.advance(2);
    await h.runWorker();
    expect(await sent()).toEqual(['assigned to ana', 'author_idle to teo']);
  });

  it('UC-09 A2: a reminder is skipped when the MR had a comment or a push in the last 2 working hours', async () => {
    const { h, see, chosen, reviewer, sent, reminder } = await setup();
    const id = await chosen(4, 'ana');
    await h.runWorker();
    h.advance(200);
    const commented: Activity = [{ kind: 'commented', actor: user('ana', 'ana'), at: h.now().toISOString() }];
    await see({ iid: 4, reviewers: reviewer('ana'), activity: commented });
    h.advance(41);
    await see({ iid: 4, reviewers: reviewer('ana'), activity: commented });
    await h.runWorker();
    expect(await sent()).toEqual(['assigned to ana']);
    expect((await reminder(id, 'target_missed'))?.status).toBe('skipped');
  });

  it('UC-09 A4: when the holder\'s time off starts after the assignment, nobody is reminded: Balto reassigns the review at once and tells the author', async () => {
    const { h, ana, ben, mia, chosen, card, sent } = await setup();
    const id = await chosen(5, 'ana');
    await h.runWorker();
    h.advance(30);
    await ana.agent.post('/api/app/calendar/away').set(CLIENT).send({ until: '2026-11-24' }).expect(200);
    await h.runWorker();
    const summary = (await card(id)).summary;
    expect(summary.state).toBe('waiting_for_review');
    const next: string[] = summary.holder.memberIds;
    expect(next).toHaveLength(1);
    expect([ben.memberId, mia.memberId]).toContain(next[0]);

    await h.runWorker();
    const told = await sent();
    expect(told).toContain('away_reassigned to teo');
    expect(told.filter((t) => t.startsWith('assigned to'))).toHaveLength(2);
    h.advance(300);
    await chosen(5, 'ana');
    await h.runWorker();
    expect((await sent()).filter((t) => t.endsWith('to ana'))).toEqual(['assigned to ana']);
  });

  it('UC-09 A5: an approved MR that sits unmerged for 24 working hours reminds its author', async () => {
    const { h, see, chosen, reviewer, sent } = await setup();
    await chosen(6, 'ben');
    h.advance(10);
    const approval = { reviewers: reviewer('ben', 'approved'), approvedBy: [user('ben', 'ben')], approvalsStillRequired: 0, activity: [{ kind: 'approved' as const, actor: user('ben', 'ben'), at: h.now().toISOString() }] };
    await see({ iid: 6, ...approval });
    await h.runWorker();
    h.setNow(utc('26', '09:11'));
    await see({ iid: 6, ...approval });
    await h.runWorker();
    expect(await sent()).toContain('unmerged to teo');
  });

  it('UC-09 E1: when delivery fails on every channel the reminder is retried, then marked undelivered, and the author sees "Couldn\'t reach Ana" with the reassign offer', async () => {
    const { h, team, chosen, card, sent, reminder, notifications } = await setup();
    const failing = channel(false);
    h.deps.channels = [failing];
    const id = await chosen(7, 'ana');
    await h.runWorker();
    expect((await reminder(id, 'assigned'))?.status).toBe('scheduled');
    for (let i = 0; i < 3; i += 1) {
      h.advance(5);
      await h.runWorker();
    }
    expect(failing.messages).toHaveLength(3);
    expect((await reminder(id, 'assigned'))?.status).toBe('undelivered');
    expect(await sent()).toEqual([]);
    expect((await notifications()).map((n) => n.status)).toEqual(['undelivered']);
    const summary = (await card(id, team.agent)).summary;
    expect(summary.couldNotReach).toBe('Ana');
    expect(summary.allowedActions).toContain('reassign');
    expect(summary.nextAction).toBe('reassign');
  });

  it('UC-09 E1: one channel that delivers is enough', async () => {
    const { h, chosen, sent, card } = await setup();
    const failing = channel(false);
    const working = channel();
    h.deps.channels = [failing, working];
    const id = await chosen(7, 'ana');
    await h.runWorker();
    expect(await sent()).toEqual(['assigned to ana']);
    expect(working.messages).toHaveLength(1);
    expect((await card(id)).summary.couldNotReach).toBeNull();
  });

  it('UC-09 E2: no reminder goes out on an MR last seen more than 30 minutes ago: a fresh look is asked first, and the reminder is sent once a browser has answered', async () => {
    const { h, chosen, card, sent } = await setup();
    const id = await chosen(8, 'ana');
    await h.runWorker();
    h.advance(241);
    await h.runWorker();
    expect(await sent()).toEqual(['assigned to ana']);
    const look = await h.store.get<FreshLookDoc>(C.freshLooks, id);
    expect(look).toMatchObject({ reason: 'before_reminder', answeredAt: null });
    expect((await card(id)).summary.reminderHeld).toBe(true);

    h.advance(3);
    await chosen(8, 'ana');
    expect((await card(id)).summary.reminderHeld).toBe(false);
    h.advance(5);
    await h.runWorker();
    expect(await sent()).toEqual(['assigned to ana', 'target_missed to ana']);
  });

  it('UC-09 E3: a reminder for an MR that was merged between scheduling and sending is cancelled', async () => {
    const { h, see, chosen, reviewer, sent, reminders } = await setup();
    const id = await chosen(9, 'ana');
    await h.runWorker();
    expect((await reminders(id)).filter((r) => r.status === 'scheduled').map((r) => r.step).sort()).toEqual(['reassign_offer', 'target_missed']);
    h.advance(241);
    await see({ iid: 9, reviewers: reviewer('ana'), state: 'merged' });
    await h.runWorker();
    expect(await sent()).toEqual(['assigned to ana']);
    expect((await reminders(id)).filter((r) => r.status === 'scheduled')).toEqual([]);
    expect((await reminders(id)).filter((r) => r.status === 'cancelled').map((r) => r.step).sort()).toEqual(['reassign_offer', 'target_missed']);
  });

  it('The ladder, daily cap: a person gets at most the agreed number of notifications a day; the rest wait for their next working day, and an urgent one is exempt and counted apart', async () => {
    const { h, team, chosen, sent, notifications } = await setup();
    for (const iid of [1, 2, 3, 4]) await chosen(iid, 'ana');
    await h.runWorker();
    expect(await sent()).toHaveLength(3);

    // Teo marks the fourth urgent: it goes out at once, in place of the notification that was waiting.
    const all = await team.agent.get('/api/app/home').expect(200);
    const fourth = (all.body.open as { id: string; reference: string }[]).find((m) => m.reference === '!4');
    await team.agent.post(`/api/app/merge-requests/${fourth?.id}/urgent`).set(CLIENT).send({ reason: 'incident' }).expect(200);
    await h.runWorker();
    expect((await sent()).filter((s) => s === 'urgent to ana')).toHaveLength(1);
    expect((await notifications()).filter((n) => n.urgent)).toHaveLength(1);

    // A fifth review, late on Monday afternoon: over the cap, so it waits.
    h.setNow(utc('23', '15:30'));
    await chosen(5, 'ana');
    await h.runWorker();
    expect(await sent()).toHaveLength(4);

    // Tuesday at 09:00 in Bern.
    h.setNow(utc('24', '08:00'));
    await chosen(5, 'ana');
    await h.runWorker();
    expect(await sent()).toHaveLength(5);
    expect((await notifications()).filter((n) => n.day === '2026-11-24').map((n) => n.step)).toEqual(['assigned']);
  });

  it('The ladder, working hours: nothing is sent outside the recipient\'s working hours, and with review windows only at a window, unless it is urgent', async () => {
    const { h, team, ana, chosen, sent } = await setup();
    // Monday at 18:30 in Bern.
    h.setNow(utc('23', '17:30'));
    const evening = await chosen(1, 'ana');
    await h.runWorker();
    expect(await sent()).toEqual([]);
    // An urgent one goes out at once.
    await chosen(2, 'ana');
    const all = await team.agent.get('/api/app/home').expect(200);
    const second = (all.body.open as { id: string; reference: string }[]).find((m) => m.reference === '!2');
    await team.agent.post(`/api/app/merge-requests/${second?.id}/urgent`).set(CLIENT).send({ reason: 'blocks_several' }).expect(200);
    await h.runWorker();
    expect(await sent()).toEqual(['urgent to ana']);

    // Tuesday at 09:00 in Bern, the start of Ana's day.
    h.setNow(utc('24', '08:00'));
    await chosen(1, 'ana');
    await h.runWorker();
    expect(await sent()).toEqual(['urgent to ana', 'assigned to ana']);
    expect(evening).toBeTruthy();

    // With review windows at 11:00 and 15:00, a notification of 09:05 waits for 11:00.
    const pattern = Object.fromEntries(['mon', 'tue', 'wed', 'thu', 'fri'].map((d) => [d, { from: '09:00', to: '17:00' }]));
    await ana.agent.put('/api/app/calendar/me/schedule').set(CLIENT).send({ pattern, reviewWindows: ['11:00', '15:00'] }).expect(200);
    h.advance(5);
    await chosen(3, 'ana');
    await h.runWorker();
    expect(await sent()).toHaveLength(2);
    h.setNow(utc('24', '10:00'));
    await chosen(3, 'ana');
    await h.runWorker();
    expect(await sent()).toHaveLength(3);
  });

  it('The job queue: a reminder taken by two runs at the same moment is sent once', async () => {
    const { h, chosen, sent } = await setup();
    const push = channel();
    h.deps.channels = [push];
    await chosen(1, 'ana');
    await Promise.all([h.runWorker(), h.runWorker()]);
    await h.runWorker();
    expect(await sent()).toEqual(['assigned to ana']);
    expect(push.messages).toHaveLength(1);
  });

  it('The job queue: reminders that came due while the worker did not run are sent once, and only the latest for a person and MR', async () => {
    const { h, chosen, sent, reminder } = await setup();
    const id = await chosen(1, 'ana');
    // No run of the worker until Tuesday morning: the assignment and the missed target are both due.
    h.setNow(utc('24', '08:30'));
    await chosen(1, 'ana');
    await h.runWorker();
    await h.runWorker();
    expect((await sent()).sort()).toEqual(['reassign_offer to teo', 'target_missed to ana']);
    expect((await reminder(id, 'assigned'))?.status).toBe('superseded');
  });

  it('Constitution, rule 3: another team sees nothing of this team\'s reminders on its own MRs', async () => {
    const { h, chosen, card, team } = await setup();
    const id = await chosen(1, 'ana');
    await h.runWorker();
    const other = await h.createTeam({ email: 'zoe@other.com', name: 'Other', domains: ['other.com'], firstName: 'Zoe', lastName: 'Other' });
    await other.agent.get(`/api/app/merge-requests/${id}`).expect(404);
    expect((await card(id, team.agent)).summary.reminderHeld).toBe(false);
  });
});
