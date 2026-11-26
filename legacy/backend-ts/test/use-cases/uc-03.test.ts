import { describe, expect, it } from 'vitest';
import { agreementAt, DEFAULT_AGREEMENT, previewAgreement, type AgreementValues } from '../../src/core/roster/agreement_rules';
import { C } from '../../src/core/model';
import { CLIENT, createHarness, observation, user, type Agent } from '../support/harness';

// The harness starts on Monday 23 November 2026 at 09:00 UTC, 10:00 in Bern.
const utc = (day: string, time: string) => `2026-11-${day}T${time}:00.000Z`;

const DEFAULTS: AgreementValues = {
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

const saveDraft = (agent: Agent, values: Partial<AgreementValues> = {}) => agent.put('/api/app/agreement/draft').set(CLIENT).send({ ...DEFAULTS, ...values });
const publish = (agent: Agent) => agent.post('/api/app/agreement/publish').set(CLIENT).send();

async function setup() {
  const h = await createHarness();
  const team = await h.teamWithProject();
  const teoId: string = (await team.agent.get('/api/app/session')).body.member.id;
  await team.agent.patch(`/api/app/members/${teoId}`).set(CLIENT).send({ gitlabUsername: 'teo' }).expect(200);
  const ana = await h.join(team.invite, 'ana@company.com');
  await ana.agent.patch(`/api/app/members/${ana.memberId}`).set(CLIENT).send({ gitlabUsername: 'ana' }).expect(200);
  return { h, team, teoId, ana };
}

/** A merged MR whose reviewer first responded one minute before `reviewHours` working hours were over. */
function merged(iid: number, day: string, reviewHours: number, extra: Parameters<typeof observation>[0] = {}) {
  const requested = new Date(`${day}T09:00:00.000Z`);
  const approved = new Date(requested.getTime() + reviewHours * 60 * 60 * 1000);
  const mergedAt = new Date(approved.getTime() + 10 * 60 * 1000);
  return observation({
    iid,
    state: 'merged',
    reviewers: [{ user: user('ana', 'Ana Member'), state: 'approved' }],
    approvedBy: [user('ana', 'Ana Member')],
    approvalsStillRequired: 0,
    gitlabUpdatedAt: mergedAt.toISOString(),
    trigger: 'history_import',
    activity: [
      { kind: 'review_requested', actor: user('teo'), at: requested.toISOString() },
      { kind: 'commented', actor: user('ana'), at: new Date(approved.getTime() - 60_000).toISOString() },
      { kind: 'approved', actor: user('ana'), at: approved.toISOString() },
      { kind: 'merged', actor: user('teo'), at: mergedAt.toISOString() },
    ],
    ...extra,
  });
}

/** Twenty reviews in the two weeks before "now": four each answered after 59, 119, 179, 239 and 299 working minutes. */
const HISTORY_DAYS = ['2026-11-09', '2026-11-10', '2026-11-11', '2026-11-12', '2026-11-13', '2026-11-16', '2026-11-17', '2026-11-18', '2026-11-19', '2026-11-20'];
const history = (count = 20, extra: Parameters<typeof observation>[0] = {}) =>
  Array.from({ length: count }, (_, i) => merged(i + 1, HISTORY_DAYS[i % HISTORY_DAYS.length] as string, 1 + (i % 5), extra));

/** An open MR by Teo whose review by Ana was requested at a moment. */
function requested(iid: number, at: string, extra: Parameters<typeof observation>[0] = {}) {
  return observation({
    iid,
    reviewers: [{ user: user('ana', 'Ana Member'), state: 'unreviewed' }],
    activity: [{ kind: 'review_requested', actor: user('teo'), at }],
    gitlabUpdatedAt: at,
    ...extra,
  });
}

describe('UC-03 Define the working agreement', () => {
  it('UC-03 step 1: before anything is published the agreement shows the defaults as a first draft, with the range of every value', async () => {
    const { team, ana } = await setup();
    const seen = (await team.agent.get('/api/app/agreement').expect(200)).body;
    expect(seen.current).toBeNull();
    expect(seen.draft).toBeNull();
    expect(seen.values).toEqual(DEFAULTS);
    expect(seen.defaults).toEqual(DEFAULTS);
    expect(DEFAULT_AGREEMENT).toEqual(DEFAULTS);
    expect(seen.ranges.responseTargetMinutes).toEqual({ min: 1, max: 2400 });
    expect(seen.ranges.escalationBufferMinutes).toEqual({ min: 0, max: 2400 });
    expect(Object.keys(seen.ranges).sort()).toEqual(['authorOpenMrLimit', 'dailyReminderCap', 'escalationBufferMinutes', 'openReviewLimit', 'responseTargetMinutes', 'sparringHintLines', 'sparringTicketLimit']);
    expect(seen.canEdit).toBe(true);
    expect(seen.memberCount).toBe(2);
    // A member reads the agreement and cannot edit it.
    const asMember = (await ana.agent.get('/api/app/agreement').expect(200)).body;
    expect(asMember.canEdit).toBe(false);
    expect(asMember.values).toEqual(DEFAULTS);
  });

  it('UC-03 step 1: an admin edits the values as a draft, kept on the server until published or discarded; a member cannot', async () => {
    const { h, team, ana } = await setup();
    const saved = (await saveDraft(team.agent, { responseTargetMinutes: 180, dailyReminderCap: 4 }).expect(200)).body;
    expect(saved.draft).toMatchObject({ by: 'Teo Admin', mine: true, since: h.now().toISOString() });
    expect(saved.values.responseTargetMinutes).toBe(180);
    expect(saved.current).toBeNull();
    // Another session of the same admin finds the draft.
    const again = (await (await h.signIn(team.email)).get('/api/app/agreement').expect(200)).body;
    expect(again.values).toMatchObject({ responseTargetMinutes: 180, dailyReminderCap: 4 });
    expect(again.draft.mine).toBe(true);

    const refused = await saveDraft(ana.agent, { responseTargetMinutes: 60 }).expect(403);
    expect(refused.body.error).toBe('admins_only');
    await publish(ana.agent).expect(403);

    const discarded = (await team.agent.delete('/api/app/agreement/draft').set(CLIENT).expect(200)).body;
    expect(discarded.draft).toBeNull();
    expect(discarded.values).toEqual(DEFAULTS);
  });

  it('UC-03 step 1: while one admin holds a draft, it is read only for another admin', async () => {
    const { team, ana } = await setup();
    await team.agent.patch(`/api/app/members/${ana.memberId}`).set(CLIENT).send({ role: 'admin' }).expect(200);
    await saveDraft(team.agent, { responseTargetMinutes: 180 }).expect(200);

    const seen = (await ana.agent.get('/api/app/agreement').expect(200)).body;
    expect(seen.draft).toMatchObject({ by: 'Teo Admin', mine: false });
    expect(seen.canEdit).toBe(false);
    // The draft's values are its admin's own: everyone else sees what is in force.
    expect(seen.values.responseTargetMinutes).toBe(240);
    expect(seen.changes).toEqual([]);
    for (const attempt of [saveDraft(ana.agent, { responseTargetMinutes: 60 }), publish(ana.agent), ana.agent.delete('/api/app/agreement/draft').set(CLIENT)]) {
      const refused = await attempt.expect(409);
      expect(refused.body.error).toBe('draft_by_another_admin');
      expect(refused.body.message).toContain('Teo Admin');
    }
  });

  it('UC-03 step 2: the preview states the share of the last 30 days that would have met the target, and the reminders a day', async () => {
    const { h, team } = await setup();
    await h.send(team.token.secret, history()).expect(200);
    // With the default of 4 working hours: 16 of 20 answered in time, 4 reminders over 20 working days.
    const defaults = (await team.agent.get('/api/app/agreement').expect(200)).body.preview;
    expect(defaults).toEqual({ reviews: 20, enoughHistory: true, shareMet: 0.8, shareMetNow: null, remindersPerDay: 0.2, remindersPerDayNow: null, nobodyEligible: null });

    await saveDraft(team.agent).expect(200);
    await publish(team.agent).expect(200);
    // A draft of 1 hour with a buffer of 1 hour: 4 of 20 in time; 16 reminders at the target and 12 offers to the author after the buffer.
    const draft = (await saveDraft(team.agent, { responseTargetMinutes: 60, escalationBufferMinutes: 60 }).expect(200)).body.preview;
    expect(draft).toEqual({ reviews: 20, enoughHistory: true, shareMet: 0.2, shareMetNow: 0.8, remindersPerDay: 1.4, remindersPerDayNow: 0.2, nobodyEligible: null });
  });

  it('UC-03 step 2: with fewer than 20 reviews in the last 30 days the preview says how many there are and gives no share', async () => {
    const { h, team } = await setup();
    await h.send(team.token.secret, history(12)).expect(200);
    const preview = (await team.agent.get('/api/app/agreement').expect(200)).body.preview;
    expect(preview).toMatchObject({ reviews: 12, enoughHistory: false, shareMet: null, remindersPerDay: null });
  });

  it('UC-03 step 2: a review older than 30 days is not part of the preview, and the reminders never exceed the cap for every member', () => {
    const now = new Date(utc('23', '09:00'));
    const reviews = Array.from({ length: 40 }, (_, i) => ({ projectId: 'p', requestedAt: utc('20', '08:00'), firstResponseMinutes: 600 + i }));
    const old = { projectId: 'p', requestedAt: '2026-10-01T08:00:00.000Z', firstResponseMinutes: 10 };
    const preview = previewAgreement({ ...DEFAULTS, dailyReminderCap: 1 }, null, [...reviews, old], { now, holidays: [], activeMembers: 2 });
    expect(preview.reviews).toBe(40);
    expect(preview.shareMet).toBe(0);
    // 80 reminders over 20 working days would be 4 a day; two members with a cap of 1 receive 2 at most.
    expect(preview.remindersPerDay).toBe(2);
  });

  it('UC-03 step 3: publishing makes the draft the next version, records who published it and what changed, and tells open screens', async () => {
    const { h, team, ana } = await setup();
    const before = (await team.agent.get('/api/app/changes?since=-1').expect(200)).body.version;
    await saveDraft(team.agent).expect(200);
    const first = (await publish(team.agent).expect(200)).body;
    expect(first.current).toMatchObject({ version: 1, publishedBy: 'Teo Admin', publishedAt: h.now().toISOString(), values: DEFAULTS, changes: [] });
    expect(first.draft).toBeNull();
    expect((await team.agent.get(`/api/app/changes?since=${before}`).expect(200)).body.changed).toBe(true);

    h.advance(60);
    const draft = (await saveDraft(team.agent, { responseTargetMinutes: 180, dailyReminderCap: 4 }).expect(200)).body;
    expect(draft.changes).toEqual([
      { field: 'responseTargetMinutes', projectName: null, from: '240', to: '180' },
      { field: 'dailyReminderCap', projectName: null, from: '3', to: '4' },
    ]);
    // Until it is published, the version in force is still the first.
    expect((await ana.agent.get('/api/app/agreement').expect(200)).body.current.version).toBe(1);
    const second = (await publish(team.agent).expect(200)).body;
    expect(second.current).toMatchObject({ version: 2, changes: draft.changes });
    expect(second.current.values.responseTargetMinutes).toBe(180);
    expect(second.changes).toEqual([]);

    const entries = await h.store.query(C.audit, [['teamId', '==', team.teamId], ['action', '==', 'agreement_published']]);
    expect(entries.map((e) => (e.detail as { version: number }).version).sort()).toEqual([1, 2]);
  });

  it('UC-03 step 3: there is nothing to publish without a draft, or with a draft that changes nothing', async () => {
    const { team } = await setup();
    expect((await publish(team.agent).expect(409)).body.error).toBe('no_draft');
    await saveDraft(team.agent).expect(200);
    await publish(team.agent).expect(200);
    await saveDraft(team.agent).expect(200);
    expect((await publish(team.agent).expect(409)).body.error).toBe('nothing_changed');
  });

  it('UC-03 step 4: a new version applies only to reviews requested after it was published', async () => {
    const { h, team } = await setup();
    const targetOf = async (iid: number, at: string) => {
      const sent = await h.send(team.token.secret, [requested(iid, at)]).expect(200);
      return (await team.agent.get(`/api/app/merge-requests/${sent.body.results[0].mergeRequestId}`).expect(200)).body.summary.responseTargetMinutes;
    };
    // Requested before any agreement: no target.
    expect(await targetOf(1, utc('23', '08:30'))).toBeNull();

    await saveDraft(team.agent).expect(200);
    await publish(team.agent).expect(200); // version 1 at 09:00
    h.advance(60);
    expect(await targetOf(2, utc('23', '09:30'))).toBe(240);

    await saveDraft(team.agent, { responseTargetMinutes: 180 }).expect(200);
    await publish(team.agent).expect(200); // version 2 at 10:00
    h.advance(60);
    expect(await targetOf(3, utc('23', '10:30'))).toBe(180);
    // The earlier reviews keep the version they were requested under.
    expect(await targetOf(2, utc('23', '09:30'))).toBe(240);
    expect(await targetOf(1, utc('23', '08:30'))).toBeNull();
  });

  it('UC-03 step 4: the version in force at a moment is the latest one published at or before it', () => {
    const versions = [
      { version: 2, publishedAt: utc('23', '10:00'), values: { ...DEFAULTS, responseTargetMinutes: 180 } },
      { version: 1, publishedAt: utc('23', '09:00'), values: DEFAULTS },
    ];
    expect(agreementAt(versions, utc('23', '08:59'))).toBeNull();
    expect(agreementAt(versions, utc('23', '09:00'))?.version).toBe(1);
    expect(agreementAt(versions, utc('23', '09:59'))?.version).toBe(1);
    expect(agreementAt(versions, utc('23', '10:00'))?.version).toBe(2);
    expect(agreementAt(versions, null)).toBeNull();
  });

  it('UC-03 step 4: the history lists every version, newest first, with its date, its admin and its changes', async () => {
    const { h, team, ana } = await setup();
    await saveDraft(team.agent).expect(200);
    await publish(team.agent).expect(200);
    h.advance(30);
    await saveDraft(team.agent, { escalationBufferMinutes: 60 }).expect(200);
    await publish(team.agent).expect(200);
    const versions = (await ana.agent.get('/api/app/agreement/history').expect(200)).body.versions;
    expect(versions.map((v: { version: number }) => v.version)).toEqual([2, 1]);
    expect(versions[0]).toMatchObject({ publishedBy: 'Teo Admin', changes: [{ field: 'escalationBufferMinutes', projectName: null, from: '120', to: '60' }] });
    expect(versions[1].changes).toEqual([]);
  });

  it('UC-03 A1: the limit on open MRs awaiting review per author is off by default and can be switched on', async () => {
    const { team } = await setup();
    expect((await team.agent.get('/api/app/agreement').expect(200)).body.values.authorOpenMrLimit).toBeNull();
    await saveDraft(team.agent).expect(200);
    await publish(team.agent).expect(200);
    const draft = (await saveDraft(team.agent, { authorOpenMrLimit: 4 }).expect(200)).body;
    expect(draft.changes).toEqual([{ field: 'authorOpenMrLimit', projectName: null, from: null, to: '4' }]);
    expect((await publish(team.agent).expect(200)).body.current.values.authorOpenMrLimit).toBe(4);
    const refused = await saveDraft(team.agent, { authorOpenMrLimit: 0 }).expect(400);
    expect(refused.body).toMatchObject({ error: 'out_of_range', field: 'authorOpenMrLimit' });
  });

  it('UC-03 A2: a project can have its own response target, which governs its reviews and the preview', async () => {
    const { h, team } = await setup();
    const archive = (await team.agent.post('/api/app/projects').set(CLIENT).send({ gitlabPath: 'payments/archive' }).expect(200)).body.id as string;
    await h.send(team.token.secret, history(20, { projectPath: 'payments/archive' })).expect(200);

    // A slower target of 8 hours for the archive: all 20 of its reviews meet it, where 16 met the team's 4 hours.
    const draft = (await saveDraft(team.agent, { projectResponseTargets: [{ projectId: archive, responseTargetMinutes: 480 }] }).expect(200)).body;
    expect(draft.preview.shareMet).toBe(1);
    expect(draft.changes).toEqual([]); // nothing is published yet to compare with
    await publish(team.agent).expect(200);
    h.advance(60);

    const sent = await h.send(team.token.secret, [requested(101, utc('23', '09:30'), { projectPath: 'payments/archive' }), requested(102, utc('23', '09:30'))]).expect(200);
    const target = async (i: number) => (await team.agent.get(`/api/app/merge-requests/${sent.body.results[i].mergeRequestId}`).expect(200)).body.summary.responseTargetMinutes;
    expect(await target(0)).toBe(480);
    expect(await target(1)).toBe(240);

    // Removing the override is a change like any other, named with the project.
    const removed = (await saveDraft(team.agent).expect(200)).body;
    expect(removed.changes).toEqual([{ field: 'projectResponseTarget', projectName: 'archive', from: '480', to: null }]);

    const unknown = await saveDraft(team.agent, { projectResponseTargets: [{ projectId: 'nope', responseTargetMinutes: 480 }] }).expect(400);
    expect(unknown.body.error).toBe('unknown_project');
    const invalid = await saveDraft(team.agent, { projectResponseTargets: [{ projectId: archive, responseTargetMinutes: 0 }] }).expect(400);
    expect(invalid.body).toMatchObject({ error: 'out_of_range', field: 'projectResponseTargets' });
  });

  it('UC-03 E1: an invalid value is refused with the allowed range', async () => {
    const { team } = await setup();
    const zero = await saveDraft(team.agent, { responseTargetMinutes: 0 }).expect(400);
    expect(zero.body).toMatchObject({ error: 'out_of_range', field: 'responseTargetMinutes' });
    expect(zero.body.message).toBe('The response target must be more than 0 and at most 40 working hours.');
    const longBuffer = await saveDraft(team.agent, { escalationBufferMinutes: 2401 }).expect(400);
    expect(longBuffer.body).toMatchObject({ error: 'out_of_range', field: 'escalationBufferMinutes' });
    expect(longBuffer.body.message).toBe('The escalation buffer must be at most one week: 40 working hours.');
    const cap = await saveDraft(team.agent, { dailyReminderCap: 99 }).expect(400);
    expect(cap.body.message).toBe('The reminder cap must be between 1 and 20.');
    const time = await saveDraft(team.agent, { digestTime: '25:00' }).expect(400);
    expect(time.body).toMatchObject({ error: 'invalid_time', field: 'digestTime' });
    // Nothing of this was kept.
    expect((await team.agent.get('/api/app/agreement').expect(200)).body.draft).toBeNull();
  });

  it('UC-03 E2: rules that leave nobody eligible are not published, and Balto names the rule', async () => {
    const { team } = await setup();
    const draft = (await saveDraft(team.agent, { openReviewLimit: 0 }).expect(200)).body;
    expect(draft.preview.nobodyEligible).toBe('With at most 0 open reviews per person, nobody can be assigned.');
    const refused = await publish(team.agent).expect(409);
    expect(refused.body).toMatchObject({ error: 'nobody_eligible', field: 'openReviewLimit', message: 'With at most 0 open reviews per person, nobody can be assigned.' });
    expect((await team.agent.get('/api/app/agreement').expect(200)).body.current).toBeNull();
  });

  it('UC-03: one team never reads or changes the agreement of another (constitution article 14)', async () => {
    const { h, team } = await setup();
    await saveDraft(team.agent, { responseTargetMinutes: 180 }).expect(200);
    await publish(team.agent).expect(200);
    const other = await h.createTeam({ email: 'ops@other.com', name: 'Ops', domains: ['other.com'] });
    const seen = (await other.agent.get('/api/app/agreement').expect(200)).body;
    expect(seen.current).toBeNull();
    expect(seen.values).toEqual(DEFAULTS);
    expect((await other.agent.get('/api/app/agreement/history').expect(200)).body.versions).toEqual([]);
  });
});
