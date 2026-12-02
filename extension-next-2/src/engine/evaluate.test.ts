import { describe, expect, it } from 'vitest';
import { modelHttp } from '../../test/gitlab_model';
import { readAll } from '../../test/read';
import { BASE, scenario, type Scenario } from '../../test/scenario';
import { createGitLab } from '../gitlab/api';
import { isFailure } from '../gitlab/port';
import { emptyMemberFile, type MemberFile } from '../teamspace/schemas';
import { createSpace, readSpace, updateMyFile, updateTeamFile, type SpaceState } from '../teamspace/space';
import { evaluate, isOffToday, mrKey, type EvalInput } from './evaluate';

// Monday 23 November 2026. Bern is UTC+1: 08:00 UTC is 09:00 in Bern.
const at = (time: string, day = 23) => `2026-11-${day}T${time}:00.000Z`;

async function board(s: Scenario, now: string, options: { space?: SpaceState | null; myFile?: MemberFile; me?: 'teo' | 'sam' | 'ben' | 'ana' } = {}) {
  s.clock.set(now);
  const me = s.people[options.me ?? 'teo'];
  const observations = await readAll(s);
  const input: EvalInput = {
    now,
    me: { id: me.id, username: me.username, name: me.name, avatarUrl: null },
    observations,
    mine: new Set(observations.filter((o) => o.author.username === me.username || o.reviewers.some((r) => r.user.username === me.username)).map((o) => mrKey(o.projectPath, o.iid))),
    space: options.space ?? null,
    myFile: options.myFile ?? emptyMemberFile(),
    firstSeen: {},
    snoozes: {},
  };
  return evaluate(input);
}

async function teamSpace(s: Scenario, files: Partial<Record<string, (f: MemberFile) => MemberFile>> = {}) {
  const gitlab = createGitLab({ base: BASE, http: modelHttp(s.model) });
  const created = await createSpace(gitlab, { groupId: s.model.groups[0]!.id, name: 'Payments', me: 'teo', projects: ['payments/api', 'payments/web'], now: s.clock.now });
  if ('kind' in created) throw new Error(created.detail);
  const signedIn = s.model.signedInAs;
  for (const [username, change] of Object.entries(files)) {
    s.model.signedInAs = s.model.users.find((u) => u.username === username)!.id;
    await updateMyFile(gitlab, created.ref, username, change!, s.clock.now);
  }
  s.model.signedInAs = signedIn;
  const space = await readSpace(gitlab, created.ref, null, s.clock.now);
  if (isFailure(space)) throw new Error(space.detail);
  return space;
}

describe('The evaluator, alone (plan E1.5, UC-30)', () => {
  it('UC-04: a review asked of me waits on me, with its clock in my working hours', async () => {
    const s = scenario(at('08:00'));
    const { teo, sam } = s.people;
    const mr = s.model.mr(s.api, 131, sam, { title: 'Retry failed webhooks', createdAt: at('07:00') });
    s.model.requestReview(mr, sam, teo, at('08:00'));
    const b = await board(s, at('09:00'));
    expect(b.waiting.map((v) => v.key)).toEqual(['payments/api!131']);
    // 09:00 to 10:00 in Bern: one working hour of four. The member's default day starts at 08:00.
    expect(b.waiting[0]).toMatchObject({ state: 'waiting_for_review', onMe: true, role: 'reviewer', clock: { kind: 'left', minutes: 180 } });
    expect(b.waiting[0]?.actions).toEqual(['review', 'commit', 'cant_review', 'snooze', 'dismiss']);
  });

  it('UC-04: past the target the clock says by how much', async () => {
    const s = scenario(at('08:00'));
    const { teo, sam } = s.people;
    s.model.requestReview(s.model.mr(s.api, 131, sam, { createdAt: at('07:00') }), sam, teo, at('08:00'));
    const b = await board(s, at('13:15'));
    expect(b.waiting[0]?.clock).toEqual({ kind: 'late', minutes: 75 });
  });

  it('UC-04 A1: the clock stops outside my working hours', async () => {
    const s = scenario(at('08:00'));
    const { teo, sam } = s.people;
    s.model.requestReview(s.model.mr(s.api, 131, sam, { createdAt: at('07:00') }), sam, teo, at('15:00'));
    // From 16:00 to 17:00 in Bern on Monday, then 08:00 to 09:00 on Tuesday: two hours.
    const b = await board(s, at('08:00', 24));
    expect(b.waiting[0]?.clock).toEqual({ kind: 'left', minutes: 120 });
    const night = await board(s, at('20:00'));
    expect(night.offUntil).toBe(at('07:00', 24));
  });

  it('my own MR without a reviewer is mine to move, with no suggestion when alone', async () => {
    const s = scenario(at('08:00'));
    s.model.mr(s.web, 140, s.people.teo, { title: 'Idempotency keys', createdAt: at('08:00') });
    const b = await board(s, at('09:00'));
    expect(b.mine[0]).toMatchObject({ key: 'payments/web!140', state: 'needs_reviewer', role: 'author', suggestion: null, actions: ['open', 'dismiss'] });
    expect(b.planned).toContainEqual(expect.objectContaining({ step: 'needs_reviewer', mr: 'payments/web!140' }));
  });

  it('the ladder plans my reminders: at once, due soon in the target\'s last hour, at the target', async () => {
    const s = scenario(at('08:00'));
    const { teo, sam } = s.people;
    s.model.requestReview(s.model.mr(s.api, 131, sam, { createdAt: at('07:00') }), sam, teo, at('08:00'));
    const b = await board(s, at('09:00'));
    expect(b.planned.map((p) => [p.step, p.dueAt])).toEqual([
      ['assigned', at('08:00')],
      ['target_missed', at('12:00')],
      ['due_soon', at('11:00')],
    ]);
  });

  it('UC-06 A4: a review I took myself is not announced to me', async () => {
    const s = scenario(at('08:00'));
    const { teo, sam } = s.people;
    s.model.requestReview(s.model.mr(s.api, 131, sam, { createdAt: at('07:00') }), teo, teo, at('08:00'));
    const b = await board(s, at('09:00'));
    expect(b.planned.map((p) => p.step)).toEqual(['target_missed', 'due_soon']);
  });

  it('UC-07 A1: my commitment replaces the target and shows on the row', async () => {
    const s = scenario(at('08:00'));
    const { teo, sam } = s.people;
    s.model.requestReview(s.model.mr(s.api, 131, sam, { createdAt: at('07:00') }), sam, teo, at('08:00'));
    const myFile = { ...emptyMemberFile(), commitments: [{ project: 'payments/api', iid: 131, round: 1, by: at('14:00'), made: at('08:30') }] };
    const b = await board(s, at('09:00'), { myFile });
    expect(b.waiting[0]?.commitment).toBe(at('14:00'));
    expect(b.waiting[0]?.actions).not.toContain('commit');
    expect(b.planned.map((p) => p.step)).toEqual(['assigned', 'commitment_missed']);
  });
});

describe('The evaluator, in a team (plan E4.5, UC-05, UC-06)', () => {
  it('UC-05: the author is offered the next developer, with the reason', async () => {
    const s = scenario(at('08:00'));
    const { teo, sam, ana } = s.people;
    s.model.mr(s.web, 140, teo, { createdAt: at('08:00') });
    // Ana already has a review today; Ben and Sam have none. Ben comes before Sam by name.
    s.model.requestReview(s.model.mr(s.api, 131, sam, { createdAt: at('07:00') }), sam, ana, at('08:00'));
    const space = await teamSpace(s);
    const b = await board(s, at('09:00'), { space });
    const mine = b.mine.find((v) => v.key === 'payments/web!140');
    expect(mine?.suggestion).toEqual({ username: 'ben', name: 'Ben Weber', today: 0, week: 0 });
    expect(mine?.actions).toEqual(['set_reviewer', 'open', 'dismiss']);
  });

  it('E4.5 AC2: two browsers with the same data name the same person, whatever order they read it in', async () => {
    const s = scenario(at('08:00'));
    const { teo, sam, ana, ben } = s.people;
    s.model.mr(s.web, 140, teo, { createdAt: at('08:00') });
    s.model.requestReview(s.model.mr(s.api, 131, sam, { createdAt: at('07:00') }), sam, ana, at('08:00'));
    s.model.requestReview(s.model.mr(s.api, 132, sam, { createdAt: at('07:00') }), sam, ben, at('08:30'));
    const space = await teamSpace(s);
    const observations = await readAll(s);
    const input = (order: typeof observations): EvalInput => ({ now: at('09:00'), me: { id: teo.id, username: 'teo', name: teo.name, avatarUrl: null }, observations: order, mine: new Set(['payments/web!140']), space, myFile: emptyMemberFile(), firstSeen: {}, snoozes: {} });
    const one = evaluate(input(observations)).mine[0]?.suggestion;
    const two = evaluate(input([...observations].reverse())).mine[0]?.suggestion;
    expect(one).toEqual(two);
    expect(one?.username).toBe('lea');
    // Sam's browser offers the same MR to take.
    expect((await board(s, at('09:00'), { space, me: 'sam' })).needsReviewer.map((v) => [v.key, v.actions])).toEqual([['payments/web!140', ['take', 'dismiss']]]);
  });

  it('UC-05 step 3: someone on time off or away is not suggested', async () => {
    const s = scenario(at('08:00'));
    s.model.mr(s.web, 140, s.people.teo, { createdAt: at('08:00') });
    const space = await teamSpace(s, {
      ben: (f) => ({ ...f, timeOff: [{ from: at('00:00'), to: at('00:00', 25) }] }),
      ana: (f) => ({ ...f, availability: { state: 'away', until: null } }),
    });
    const b = await board(s, at('09:00'), { space });
    // Ana is away and Ben is off; of Lea and Sam, Lea comes first by name.
    expect(b.mine[0]?.suggestion?.username).toBe('lea');
  });

  it('UC-05 E6: someone on a team holiday or a day they do not work is not suggested', async () => {
    const s = scenario(at('08:00'));
    const { teo, sam, ben, lea } = s.people;
    s.model.mr(s.web, 140, teo, { createdAt: at('08:00') });
    // Ben, Lea and Sam were each asked for a review today, Ana for none: by load alone Ana is next.
    s.model.requestReview(s.model.mr(s.api, 131, sam, { createdAt: at('07:00') }), sam, ben, at('08:00'));
    s.model.requestReview(s.model.mr(s.api, 132, sam, { createdAt: at('07:00') }), sam, lea, at('08:00'));
    s.model.requestReview(s.model.mr(s.api, 133, ben, { createdAt: at('07:00') }), ben, sam, at('08:00'));
    const same = (f: MemberFile) => f;
    const space = await teamSpace(s, { ana: same, ben: same, lea: same, sam: same });
    const mine = async (state: SpaceState) => (await board(s, at('09:00'), { space: state })).mine.find((v) => v.key === 'payments/web!140');
    expect((await mine(space))?.suggestion?.username).toBe('ana');
    // 23 November 2026 is a Monday, and Ana does not work on Mondays: the write would refuse her, so she is not suggested.
    const { mon: _monday, ...noMonday } = emptyMemberFile().workingHours;
    const partTime: SpaceState = { ...space, members: space.members.map((m) => (m.username === 'ana' && m.file.value ? { ...m, file: { ...m.file, value: { ...m.file.value, workingHours: noMonday } } } : m)) };
    expect(isOffToday(partTime.members.find((m) => m.username === 'ana')!.file.value, [], at('09:00'))).toBe(true);
    expect((await mine(partTime))?.suggestion?.username).toBe('ben');
    // A team holiday: every Developer is off, so nobody is suggested and there is nothing to set (UC-05 E1).
    const gitlab = createGitLab({ base: BASE, http: modelHttp(s.model) });
    const changed = await updateTeamFile(gitlab, space.ref, (t) => ({ ...t, holidays: ['2026-11-23'] }), 'Balto: a holiday');
    if ('kind' in changed) throw new Error(changed.detail);
    const holiday = await readSpace(gitlab, space.ref, null, s.clock.now);
    if (isFailure(holiday)) throw new Error(holiday.detail);
    expect(await mine(holiday)).toMatchObject({ suggestion: null, actions: ['open', 'dismiss'] });
  });

  it('UC-06 A5: a take-over is offered only after the target is missed', async () => {
    const s = scenario(at('08:00'));
    const { sam, ana } = s.people;
    s.model.requestReview(s.model.mr(s.api, 131, sam, { createdAt: at('07:00') }), sam, ana, at('08:00'));
    const space = await teamSpace(s);
    expect((await board(s, at('10:00'), { space })).team[0]?.actions).toEqual(['dismiss']);
    expect((await board(s, at('13:00'), { space })).team[0]?.actions).toEqual(['take', 'dismiss']);
  });

  it('UC-06 A5: never while a commitment stands', async () => {
    const s = scenario(at('08:00'));
    const { sam, ana } = s.people;
    s.model.requestReview(s.model.mr(s.api, 131, sam, { createdAt: at('07:00') }), sam, ana, at('08:00'));
    const space = await teamSpace(s, { ana: (f) => ({ ...f, commitments: [{ project: 'payments/api', iid: 131, round: 1, by: at('15:00'), made: at('09:00') }] }) });
    expect((await board(s, at('13:00'), { space })).team[0]?.actions).toEqual(['dismiss']);
  });

  it('UC-09 step 3: the author is offered to reassign after the target plus the buffer', async () => {
    const s = scenario(at('08:00'));
    const { teo, ana } = s.people;
    s.model.requestReview(s.model.mr(s.web, 140, teo, { createdAt: at('07:00') }), teo, ana, at('08:00'));
    const space = await teamSpace(s);
    expect((await board(s, at('13:00'), { space })).mine[0]?.actions).toEqual(['open', 'dismiss']);
    const late = (await board(s, at('14:30'), { space })).mine[0];
    expect(late?.actions).toEqual(['reassign', 'open', 'dismiss']);
    expect(late?.suggestion?.username).not.toBe('ana');
  });
});
