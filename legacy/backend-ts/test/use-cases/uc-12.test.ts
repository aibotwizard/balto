import { describe, expect, it } from 'vitest';
import { CLIENT, createHarness, observation, user, type Agent } from '../support/harness';

// The harness starts on Monday 23 November 2026 at 09:00 UTC, 10:00 in Bern.
const utc = (day: string, time: string) => `2026-11-${day}T${time}:00.000Z`;

async function setup() {
  const h = await createHarness();
  const team = await h.teamWithProject();
  const teoId: string = (await team.agent.get('/api/app/session')).body.member.id;
  await team.agent.patch(`/api/app/members/${teoId}`).set(CLIENT).send({ gitlabUsername: 'teo' }).expect(200);
  const ana = await h.join(team.invite, 'ana@company.com');
  await ana.agent.patch(`/api/app/members/${ana.memberId}`).set(CLIENT).send({ gitlabUsername: 'ana' }).expect(200);
  return { h, team, teoId, ana };
}

/** An MR by Teo waiting for Ana's review since a moment. */
function waitingForAna(since: string, extra: Partial<Parameters<typeof observation>[0]> = {}) {
  return observation({
    reviewers: [{ user: user('ana', 'Ana Member'), state: 'unreviewed' }],
    activity: [{ kind: 'review_requested', actor: user('teo'), at: since }],
    gitlabUpdatedAt: since,
    ...extra,
  });
}

const addOff = (agent: Agent, body: object) => agent.post('/api/app/calendar/time-off').set(CLIENT).send(body);

describe('UC-12 Set working days, time off and availability', () => {
  it('UC-12 step 1: the calendar shows working days and hours in Bern time, Monday to Friday 09:00 to 17:00 until changed', async () => {
    const { ana } = await setup();
    const cal = await ana.agent.get('/api/app/calendar/me?from=2026-11-23&days=7').expect(200);
    expect(cal.body.pattern).toEqual({ mon: { from: '09:00', to: '17:00' }, tue: { from: '09:00', to: '17:00' }, wed: { from: '09:00', to: '17:00' }, thu: { from: '09:00', to: '17:00' }, fri: { from: '09:00', to: '17:00' } });
    expect(cal.body.days[0]).toEqual({ day: '2026-11-23', kind: 'working', from: '09:00', to: '17:00' });
    expect(cal.body.days[5]).toEqual({ day: '2026-11-28', kind: 'not_working' });
    expect(cal.body.availability.kind).toBe('available');
  });

  it('UC-12 step 2: the member sets the days they work; a day left out is no longer worked', async () => {
    const { ana } = await setup();
    const fourDays = { mon: { from: '08:00', to: '16:00' }, tue: { from: '08:00', to: '16:00' }, wed: { from: '08:00', to: '16:00' }, thu: { from: '08:00', to: '16:00' } };
    const cal = await ana.agent.put('/api/app/calendar/me/schedule').set(CLIENT).send({ pattern: fourDays, reviewWindows: [] }).expect(200);
    expect(cal.body.pattern).toEqual(fourDays);
    const days = (await ana.agent.get('/api/app/calendar/me?from=2026-11-26&days=2').expect(200)).body.days;
    expect(days).toEqual([
      { day: '2026-11-26', kind: 'working', from: '08:00', to: '16:00' },
      { day: '2026-11-27', kind: 'not_working' },
    ]);
  });

  it('UC-12 step 2: a changed pattern applies from today, so the clocks of earlier days keep the hours that applied then', async () => {
    const { h, team, ana } = await setup();
    // Waiting for Ana since Friday 20 November 09:00 in Bern: a full Friday, then one hour on Monday.
    const sent = await h.send(team.token.secret, [waitingForAna(utc('20', '08:00'))]).expect(200);
    const id = sent.body.results[0].mergeRequestId;
    const before = await team.agent.get(`/api/app/merge-requests/${id}`).expect(200);
    expect(before.body.summary.heldWorkingMinutes).toBe(480 + 60);

    // Ana stops working on Fridays and Mondays from today.
    const pattern = { tue: { from: '09:00', to: '17:00' }, wed: { from: '09:00', to: '17:00' }, thu: { from: '09:00', to: '17:00' } };
    await ana.agent.put('/api/app/calendar/me/schedule').set(CLIENT).send({ pattern, reviewWindows: [] }).expect(200);
    const after = await team.agent.get(`/api/app/merge-requests/${id}`).expect(200);
    // Last Friday keeps its eight hours; today is no longer a working day for Ana.
    expect(after.body.summary.heldWorkingMinutes).toBe(480);
  });

  it('UC-12 step 2: a working day whose end is before its start, or no working day at all, is refused', async () => {
    const { ana } = await setup();
    const reversed = await ana.agent.put('/api/app/calendar/me/schedule').set(CLIENT).send({ pattern: { mon: { from: '17:00', to: '09:00' } }, reviewWindows: [] }).expect(400);
    expect(reversed.body).toMatchObject({ error: 'end_before_start', field: 'pattern.mon' });
    const none = await ana.agent.put('/api/app/calendar/me/schedule').set(CLIENT).send({ pattern: {}, reviewWindows: [] }).expect(400);
    expect(none.body.error).toBe('no_working_day');
  });

  it('UC-12 step 3: time off for whole days or part of a day, with a reason only its owner sees', async () => {
    const { team, ana } = await setup();
    const saved = await addOff(ana.agent, { startDate: '2026-11-25', endDate: '2026-11-26', privateNote: 'Dentist' }).expect(200);
    expect(saved.body.entry).toMatchObject({ startDate: '2026-11-25', endDate: '2026-11-26', startTime: null, endTime: null, workingDays: 2, privateNote: 'Dentist' });
    await addOff(ana.agent, { startDate: '2026-11-30', endDate: '2026-11-30', startTime: '13:00', endTime: '15:00' }).expect(200);

    const mine = await ana.agent.get('/api/app/calendar/me?from=2026-11-25&days=6').expect(200);
    expect(mine.body.timeOff.map((t: { privateNote: string | null }) => t.privateNote)).toEqual(['Dentist', null]);
    expect(mine.body.days[0].kind).toBe('time_off');
    expect(mine.body.days[5]).toEqual({ day: '2026-11-30', kind: 'part_time_off', from: '09:00', to: '17:00', offFrom: '13:00', offTo: '15:00' });

    // Teammates see dates only (constitution article 5).
    const teamView = await team.agent.get('/api/app/calendar/team?from=2026-11-23&days=14').expect(200);
    expect(JSON.stringify(teamView.body)).not.toContain('Dentist');
    const anaRow = teamView.body.people.find((p: { memberId: string }) => p.memberId === ana.memberId);
    expect(anaRow.cells.find((c: { day: string }) => c.day === '2026-11-25')).toEqual({ day: '2026-11-25', kind: 'time_off' });
  });

  it("UC-12 step 3: nobody else can read, change or delete a member's time off", async () => {
    const { h, team, ana } = await setup();
    const saved = await addOff(ana.agent, { startDate: '2026-11-25', endDate: '2026-11-25', privateNote: 'Private' }).expect(200);
    const id = saved.body.entry.id;
    await team.agent.put(`/api/app/calendar/time-off/${id}`).set(CLIENT).send({ startDate: '2026-11-26', endDate: '2026-11-26' }).expect(404);
    await team.agent.delete(`/api/app/calendar/time-off/${id}`).set(CLIENT).expect(404);
    const mine = await team.agent.get('/api/app/calendar/me').expect(200);
    expect(mine.body.timeOff).toEqual([]);
    const other = await h.createTeam({ email: 'eve@other.com', name: 'Other', domains: [] });
    await other.agent.delete(`/api/app/calendar/time-off/${id}`).set(CLIENT).expect(404);
    const otherTeam = await other.agent.get('/api/app/calendar/team?from=2026-11-23&days=7').expect(200);
    expect(otherTeam.body.people.map((p: { name: string }) => p.name)).toEqual(['Teo Admin']);
  });

  it('UC-12 step 4: before saving, Balto shows the reviews the member holds and what the entry leaves of each project', async () => {
    const { h, team, ana } = await setup();
    await h.send(team.token.secret, [waitingForAna(utc('23', '08:30'))]).expect(200);
    const effect = await ana.agent.post('/api/app/calendar/time-off/preview').set(CLIENT).send({ startDate: '2026-11-24', endDate: '2026-11-25' }).expect(200);
    expect(effect.body.workingDays).toBe(2);
    expect(effect.body.backfill).toBe(false);
    // Back on Thursday at 09:00 in Bern.
    expect(effect.body.backAt).toBe(utc('26', '08:00'));
    expect(effect.body.heldReviews.map((mr: { reference: string }) => mr.reference)).toEqual(['!7']);
    expect(effect.body.sparringTickets).toEqual([]);
    // Teo and Ana review payments/api; with Ana off, one reviewer is left on both days.
    expect(effect.body.thinCover).toEqual([
      { projectId: team.projectId, projectName: 'api', day: '2026-11-24', reviewers: 1 },
      { projectId: team.projectId, projectName: 'api', day: '2026-11-25', reviewers: 1 },
    ]);
    // A preview saves nothing.
    expect((await ana.agent.get('/api/app/calendar/me').expect(200)).body.timeOff).toEqual([]);
  });

  it('UC-12 step 5: clocks pause while the holder is on time off', async () => {
    const { h, team, ana } = await setup();
    const sent = await h.send(team.token.secret, [waitingForAna(utc('23', '08:00'))]).expect(200);
    const id = sent.body.results[0].mergeRequestId;
    await addOff(ana.agent, { startDate: '2026-11-24', endDate: '2026-11-24' }).expect(200);
    h.setNow(utc('24', '15:00'));
    const card = await team.agent.get(`/api/app/merge-requests/${id}`).expect(200);
    // Monday 09:00 to 17:00 counts; Tuesday is time off.
    expect(card.body.summary.heldWorkingMinutes).toBe(480);
  });

  it('UC-12 step 6: the team calendar shows who is off, per project, and how many can review each day', async () => {
    const { team, ana } = await setup();
    await addOff(ana.agent, { startDate: '2026-11-25', endDate: '2026-11-25' }).expect(200);
    const cal = await team.agent.get(`/api/app/calendar/team?from=2026-11-23&days=7&projects=${team.projectId}`).expect(200);
    // The weekend is worked by nobody and left out.
    expect(cal.body.days).toEqual(['2026-11-23', '2026-11-24', '2026-11-25', '2026-11-26', '2026-11-27']);
    expect(cal.body.people.map((p: { name: string; isMe: boolean }) => [p.name, p.isMe])).toEqual([
      ['Ana Member', false],
      ['Teo Admin', true],
    ]);
    expect(cal.body.projects).toEqual([{ projectId: team.projectId, name: 'api', reviewers: [2, 2, 1, 2, 2], fewReviewers: [false, false, true, false, false] }]);
  });

  it('UC-12 A2: "Away until" a date starts time off now, and the member is away until then', async () => {
    const { ana } = await setup();
    const saved = await ana.agent.post('/api/app/calendar/away').set(CLIENT).send({ until: '2026-11-25' }).expect(200);
    expect(saved.body.entry).toMatchObject({ startsAt: utc('23', '09:00'), startDate: '2026-11-23', endDate: '2026-11-25', startTime: '10:00' });
    const availability = await ana.agent.get('/api/app/calendar/availability').expect(200);
    expect(availability.body).toMatchObject({ kind: 'away', awayUntil: '2026-11-25', backAt: utc('26', '08:00'), currentTimeOffId: saved.body.entry.id });
  });

  it('UC-12 A2: the effect of "Away until" is shown from now, so nothing in the past is recomputed', async () => {
    const { ana } = await setup();
    const effect = await ana.agent.post('/api/app/calendar/time-off/preview').set(CLIENT).send({ startDate: '2026-11-23', endDate: '2026-11-24', fromNow: true }).expect(200);
    expect(effect.body).toMatchObject({ backfill: false, workingDays: 2, backAt: utc('25', '08:00') });
  });

  it('UC-12 A3: At capacity is a status, not a calendar entry, and ends when the member is available again', async () => {
    const { ana } = await setup();
    const set = await ana.agent.put('/api/app/calendar/capacity').set(CLIENT).send({ atCapacity: true }).expect(200);
    expect(set.body).toMatchObject({ kind: 'at_capacity', atCapacitySince: utc('23', '09:00'), confirmCapacity: false });
    expect((await ana.agent.get('/api/app/calendar/me').expect(200)).body.timeOff).toEqual([]);
    const cleared = await ana.agent.put('/api/app/calendar/capacity').set(CLIENT).send({ atCapacity: false }).expect(200);
    expect(cleared.body).toMatchObject({ kind: 'available', atCapacitySince: null });
  });

  it('UC-12 A4: review windows are saved in Bern time, up to six', async () => {
    const { ana } = await setup();
    const pattern = (await ana.agent.get('/api/app/calendar/me').expect(200)).body.pattern;
    const saved = await ana.agent.put('/api/app/calendar/me/schedule').set(CLIENT).send({ pattern, reviewWindows: ['16:30', '09:30', '13:30'] }).expect(200);
    expect(saved.body.reviewWindows).toEqual(['09:30', '13:30', '16:30']);
    expect(saved.body.maxReviewWindows).toBe(6);
    const tooMany = ['08:00', '09:00', '10:00', '11:00', '12:00', '13:00', '14:00'];
    await ana.agent.put('/api/app/calendar/me/schedule').set(CLIENT).send({ pattern, reviewWindows: tooMany }).expect(400);
  });

  it('UC-12 A5: an admin adds a team holiday; clocks pause for everyone and the day shows its name', async () => {
    const { h, team, ana } = await setup();
    const sent = await h.send(team.token.secret, [waitingForAna(utc('23', '08:00'))]).expect(200);
    const id = sent.body.results[0].mergeRequestId;
    await ana.agent.put('/api/app/calendar/holidays/2026-11-24').set(CLIENT).send({ name: 'Company day' }).expect(403);
    const list = await team.agent.put('/api/app/calendar/holidays/2026-11-24').set(CLIENT).send({ name: 'Company day' }).expect(200);
    expect(list.body.holidays).toEqual([{ day: '2026-11-24', name: 'Company day' }]);
    const day = (await ana.agent.get('/api/app/calendar/me?from=2026-11-24&days=1').expect(200)).body.days[0];
    expect(day).toEqual({ day: '2026-11-24', kind: 'holiday', holidayName: 'Company day' });
    h.setNow(utc('25', '09:00'));
    // Monday counts in full, Tuesday is the holiday, then one hour on Wednesday.
    expect((await team.agent.get(`/api/app/merge-requests/${id}`).expect(200)).body.summary.heldWorkingMinutes).toBe(480 + 60);
    const removed = await team.agent.delete('/api/app/calendar/holidays/2026-11-24').set(CLIENT).expect(200);
    expect(removed.body.holidays).toEqual([]);
  });

  it('UC-12 A6: time off entered afterwards for the last two working days recomputes the clocks of those days', async () => {
    const { h, team, ana } = await setup();
    // Review requested on Thursday 19 November at 09:00 Bern; Ana approves on Monday at 10:00.
    const requested = { kind: 'review_requested' as const, actor: user('teo'), at: utc('19', '08:00') };
    const sent = await h.send(team.token.secret, [
      observation({
        reviewers: [{ user: user('ana', 'Ana Member'), state: 'approved' }],
        approvedBy: [user('ana', 'Ana Member')],
        approvalsStillRequired: 0,
        activity: [requested, { kind: 'approved', actor: user('ana'), at: utc('23', '09:00') }],
        gitlabUpdatedAt: utc('23', '09:00'),
      }),
    ]).expect(200);
    const id = sent.body.results[0].mergeRequestId;
    const waited = async () => (await team.agent.get(`/api/app/merge-requests/${id}`).expect(200)).body.timeline.find((i: { state: string }) => i.state === 'waiting_for_review').workingMinutes;
    expect(await waited()).toBe(480 + 480 + 60);

    // Back on Monday, Ana enters Thursday and Friday as sick days.
    const saved = await addOff(ana.agent, { startDate: '2026-11-19', endDate: '2026-11-20' }).expect(200);
    expect(saved.body.recomputed).toBe(true);
    expect(await waited()).toBe(60);

    // Wednesday is three working days back: refused.
    const tooFar = await addOff(ana.agent, { startDate: '2026-11-18', endDate: '2026-11-18' }).expect(400);
    expect(tooFar.body).toMatchObject({ error: 'too_far_back', field: 'startDate' });
    expect((await ana.agent.get('/api/app/calendar/me').expect(200)).body.earliestStart).toBe('2026-11-19');
  });

  it('UC-12 A8: time off changed or cancelled; "I am back" ends the time off running now', async () => {
    const { h, ana } = await setup();
    const saved = await addOff(ana.agent, { startDate: '2026-11-25', endDate: '2026-11-27' }).expect(200);
    const changed = await ana.agent.put(`/api/app/calendar/time-off/${saved.body.entry.id}`).set(CLIENT).send({ startDate: '2026-11-25', endDate: '2026-11-25' }).expect(200);
    expect(changed.body.entry).toMatchObject({ id: saved.body.entry.id, endDate: '2026-11-25', workingDays: 1 });
    await ana.agent.delete(`/api/app/calendar/time-off/${saved.body.entry.id}`).set(CLIENT).expect(200);
    expect((await ana.agent.get('/api/app/calendar/me').expect(200)).body.timeOff).toEqual([]);

    await ana.agent.post('/api/app/calendar/away').set(CLIENT).send({ until: '2026-11-27' }).expect(200);
    h.advance(60);
    const back = await ana.agent.post('/api/app/calendar/back').set(CLIENT).expect(200);
    expect(back.body).toMatchObject({ kind: 'available', currentTimeOffId: null });
    const mine = await ana.agent.get('/api/app/calendar/me').expect(200);
    expect(mine.body.timeOff[0]).toMatchObject({ startsAt: utc('23', '09:00'), endsAt: utc('23', '10:00') });
  });

  it('UC-12 E1: an entry that leaves nobody to review in a project is allowed, and the admin sees the days', async () => {
    const { team, ana } = await setup();
    await addOff(ana.agent, { startDate: '2026-11-25', endDate: '2026-11-25' }).expect(200);
    const effect = await team.agent.post('/api/app/calendar/time-off/preview').set(CLIENT).send({ startDate: '2026-11-25', endDate: '2026-11-25' }).expect(200);
    expect(effect.body.thinCover).toEqual([{ projectId: team.projectId, projectName: 'api', day: '2026-11-25', reviewers: 0 }]);
    await addOff(team.agent, { startDate: '2026-11-25', endDate: '2026-11-25' }).expect(200);
    const attention = await team.agent.get('/api/app/attention').expect(200);
    expect(attention.body.nobodyToReview).toEqual([{ projectId: team.projectId, projectName: 'api', day: '2026-11-25', reviewers: 0 }]);
    const cal = await team.agent.get('/api/app/calendar/team?from=2026-11-25&days=1').expect(200);
    expect(cal.body.projects[0].reviewers).toEqual([0]);
  });

  it('UC-12 E2: overlapping entries are merged into one', async () => {
    const { ana } = await setup();
    await addOff(ana.agent, { startDate: '2026-11-25', endDate: '2026-11-26', privateNote: 'Trip' }).expect(200);
    const preview = await ana.agent.post('/api/app/calendar/time-off/preview').set(CLIENT).send({ startDate: '2026-11-26', endDate: '2026-11-27' }).expect(200);
    expect(preview.body.mergesWith).toEqual(['2026-11-25']);
    const saved = await addOff(ana.agent, { startDate: '2026-11-26', endDate: '2026-11-27' }).expect(200);
    expect(saved.body.mergedWith).toEqual(['2026-11-25']);
    expect(saved.body.entry).toMatchObject({ startDate: '2026-11-25', endDate: '2026-11-27', workingDays: 3, privateNote: 'Trip' });
    expect((await ana.agent.get('/api/app/calendar/me').expect(200)).body.timeOff).toHaveLength(1);
  });

  it('UC-12 E3: At capacity for more than 5 working days asks the member to confirm it', async () => {
    const { h, ana } = await setup();
    await ana.agent.put('/api/app/calendar/capacity').set(CLIENT).send({ atCapacity: true }).expect(200);
    h.setNow('2026-11-30T09:00:00.000Z');
    expect((await ana.agent.get('/api/app/calendar/availability').expect(200)).body.confirmCapacity).toBe(false);
    h.setNow('2026-12-01T09:00:00.000Z');
    expect((await ana.agent.get('/api/app/calendar/availability').expect(200)).body.confirmCapacity).toBe(true);
    // "Yes, keep it" confirms, and keeps the original start.
    const kept = await ana.agent.put('/api/app/calendar/capacity').set(CLIENT).send({ atCapacity: true }).expect(200);
    expect(kept.body).toMatchObject({ kind: 'at_capacity', atCapacitySince: utc('23', '09:00'), confirmCapacity: false });
  });

  it('UC-12 E4: an end before the start is rejected', async () => {
    const { ana } = await setup();
    const days = await addOff(ana.agent, { startDate: '2026-11-26', endDate: '2026-11-25' }).expect(400);
    expect(days.body).toMatchObject({ error: 'end_before_start', field: 'endDate' });
    const hours = await addOff(ana.agent, { startDate: '2026-11-26', endDate: '2026-11-26', startTime: '15:00', endTime: '13:00' }).expect(400);
    expect(hours.body).toMatchObject({ error: 'end_before_start', field: 'endTime' });
    await ana.agent.post('/api/app/calendar/away').set(CLIENT).send({ until: '2026-11-20' }).expect(400);
  });

  it('UC-12 E5: when time off ends, the member is available from their first working hour', async () => {
    const { h, ana } = await setup();
    await addOff(ana.agent, { startDate: '2026-11-24', endDate: '2026-11-24' }).expect(200);
    h.setNow(utc('24', '12:00'));
    expect((await ana.agent.get('/api/app/calendar/availability').expect(200)).body).toMatchObject({ kind: 'away', backAt: utc('25', '08:00') });
    h.setNow(utc('25', '08:00'));
    expect((await ana.agent.get('/api/app/calendar/availability').expect(200)).body.kind).toBe('available');
  });
});
