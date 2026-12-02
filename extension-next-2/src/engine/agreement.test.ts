import { describe, expect, it } from 'vitest';
import { harness, setUp } from '../../test/harness';
import { scenario } from '../../test/scenario';
import { defaultAgreement, parseFile, serialise, teamSchema, type TeamAgreement } from '../teamspace/schemas';
import { agreementValues, changesBetween, checkAgreement, checkOwn, type AgreementInput } from './agreement';
import { dispatch } from './dispatcher';
import { DEFAULT_OWN, type NotificationPrefs } from './model';
import type { AgreementCheck } from './service';
import { syncMine } from './sync';

const at = (time: string, day = 23) => `2026-11-${day}T${time}:00.000Z`;

const V1: TeamAgreement = defaultAgreement('teo', at('07:00'));
const input = (change: Partial<AgreementInput> = {}): AgreementInput => {
  const { version, publishedAt, publishedBy, ...values } = V1;
  void [version, publishedAt, publishedBy];
  return { ...values, authorOpenMrLimit: null, projectTargets: [], ...change };
};

/** A team space with team.json, as an admin made it in GitLab. */
function withSpace(h: ReturnType<typeof harness>, agreement: Partial<TeamAgreement> = {}) {
  h.s.model.project('payments/balto-team', [], { topics: ['balto-team'] });
  const space = h.s.model.projects.at(-1)!;
  h.s.model.putFile(space, 'main', 'team.json', serialise({ schema: 1, name: 'Payments', projects: [{ path: 'payments/api' }, { path: 'payments/web' }], agreement: { ...V1, ...agreement }, holidays: [], jiraUrl: null }));
  space.branches.members = {};
  return space;
}

describe('The agreement as the core reads it', () => {
  it('UC-03 A1, A2: the author limit and each project\'s target come from team.json', () => {
    const values = agreementValues({ ...V1, authorOpenMrLimit: 3, projectTargets: [{ path: 'payments/web', responseTargetHours: 8 }] });
    expect(values).toMatchObject({ responseTargetMinutes: 240, authorOpenMrLimit: 3, projectResponseTargets: [{ projectId: 'payments/web', responseTargetMinutes: 480 }] });
  });

  it('a team.json written before these fields existed reads as no limit and no project targets', () => {
    const parsed = parseFile(teamSchema, serialise({ schema: 1, name: 'P', projects: [], agreement: V1, holidays: [], jiraUrl: null }));
    expect(parsed.ok).toBe(true);
    expect(agreementValues(parsed.ok ? parsed.value.agreement : null)).toMatchObject({ authorOpenMrLimit: null, projectResponseTargets: [] });
  });

  it('team.json stays closed: a field that is not named is refused', () => {
    const parsed = parseFile(teamSchema, serialise({ schema: 1, name: 'P', projects: [], agreement: { ...V1, note: 'free text' }, holidays: [], jiraUrl: null }));
    expect(parsed).toEqual({ ok: false, error: 'agreement: the field "note" is not allowed' });
  });

  it('UC-30 step 2: alone, my way of working replaces the defaults; a team\'s agreement replaces mine', () => {
    expect(agreementValues(null)).toMatchObject({ responseTargetMinutes: 240, dailyReminderCap: 3, digestTime: '09:00', preWeekendCheckTime: '15:00' });
    expect(agreementValues(null, { ...DEFAULT_OWN, responseTargetHours: 2, reminderCapPerDay: 5 })).toMatchObject({ responseTargetMinutes: 120, dailyReminderCap: 5 });
    expect(agreementValues(V1, { ...DEFAULT_OWN, responseTargetHours: 2 })).toMatchObject({ responseTargetMinutes: 240 });
  });
});

describe('UC-03 E1, E2: the check before publishing', () => {
  it('E1: a value out of range is refused with the range', () => {
    expect(checkAgreement(input({ responseTargetHours: 0 }))).toEqual({ field: 'responseTargetHours', message: 'The response target must be more than 0 and at most 40 working hours.' });
    expect(checkAgreement(input({ escalationBufferHours: 41 }))).toEqual({ field: 'escalationBufferHours', message: 'The escalation buffer must be at most one week: 40 working hours.' });
    expect(checkAgreement(input({ reminderCapPerDay: 2.5 }))?.message).toBe('The reminder cap must be a whole number from 1 to 20.');
    expect(checkAgreement(input({ authorOpenMrLimit: 0 }))?.field).toBe('authorOpenMrLimit');
    expect(checkAgreement(input({ projectTargets: [{ path: 'payments/web', responseTargetHours: 0 }] }))?.message).toBe('payments/web: the response target must be more than 0 and at most 40 working hours.');
    expect(checkAgreement(input({ digestTime: '25:00' }))?.message).toBe('Enter a time of day, for example 09:00.');
    expect(checkAgreement(input({ urgentLabel: ' ' }))?.field).toBe('urgentLabel');
    expect(checkAgreement(input())).toBeNull();
  });

  it('E2: a limit of 0 open reviews leaves nobody, and says so', () => {
    expect(checkAgreement(input({ openReviewLimit: 0 }))).toEqual({ field: 'openReviewLimit', message: 'With at most 0 open reviews per person, nobody can be assigned.' });
  });

  it('my way of working is checked the same way', () => {
    expect(checkOwn({ ...DEFAULT_OWN, reminderCapPerDay: 0 })?.message).toBe('The reminder cap must be a whole number from 1 to 20.');
    expect(checkOwn(DEFAULT_OWN)).toBeNull();
  });

  it('what a version changes, in words', () => {
    expect(changesBetween(V1, { ...V1, responseTargetHours: 3, authorOpenMrLimit: 4, urgentLabel: 'hotfix', projectTargets: [{ path: 'payments/web', responseTargetHours: 8 }] })).toEqual([
      'Response target 4 h → 3 h',
      'Open MRs awaiting review per author, at most off → 4',
      'payments/web: response target the team target → 8 h',
      'Urgent label "urgent" → "hotfix"',
    ]);
  });
});

describe('UC-03 in the team space', () => {
  it('step 3: an admin publishes a new version; team.json keeps it, with who and when', async () => {
    const h = harness(scenario(at('09:00')));
    const space = withSpace(h);
    await setUp(h, 'payments/balto-team');
    const agreement = input({ responseTargetHours: 3, authorOpenMrLimit: 4, projectTargets: [{ path: 'payments/web', responseTargetHours: 8 }] });
    const check = await h.send({ type: 'agreement:check', agreement });
    expect(check.ok && (check.data as AgreementCheck)).toEqual({ refusal: null, changes: ['Response target 4 h → 3 h', 'Open MRs awaiting review per author, at most off → 4', 'payments/web: response target the team target → 8 h'] });
    const answer = await h.send({ type: 'team:agreement', agreement });
    expect(answer).toMatchObject({ ok: true, data: { version: 2 } });
    expect(answer.snapshot.teamFile?.agreement).toMatchObject({ version: 2, publishedBy: 'teo', publishedAt: at('09:00'), responseTargetHours: 3, authorOpenMrLimit: 4, projectTargets: [{ path: 'payments/web', responseTargetHours: 8 }] });
    expect(JSON.parse(space.branches.main!['team.json']!.content).agreement.version).toBe(2);
  });

  it('E1, E2 and a version that changes nothing are not written to GitLab', async () => {
    const h = harness(scenario(at('09:00')));
    const space = withSpace(h);
    await setUp(h, 'payments/balto-team');
    const before = space.branches.main!['team.json']!.commitId;
    expect(await h.send({ type: 'team:agreement', agreement: input({ openReviewLimit: 0 }) })).toMatchObject({ ok: false, error: 'With at most 0 open reviews per person, nobody can be assigned.' });
    expect(await h.send({ type: 'team:agreement', agreement: input({ responseTargetHours: 50 }) })).toMatchObject({ ok: false });
    expect(await h.send({ type: 'team:agreement', agreement: input() })).toMatchObject({ ok: false, error: 'Nothing changes against version 1.' });
    expect(space.branches.main!['team.json']!.commitId).toBe(before);
  });

  it('step 4: the history is read from the commits of team.json, newest first, with what each version changed', async () => {
    const h = harness(scenario(at('09:00')));
    withSpace(h);
    await setUp(h, 'payments/balto-team');
    await h.send({ type: 'team:agreement', agreement: input({ responseTargetHours: 3 }) });
    // A change of the projects only is a commit of team.json, not a version.
    await h.send({ type: 'team:projects', paths: ['payments/api'] });
    h.s.clock.set(at('10:00'));
    await h.send({ type: 'team:agreement', agreement: input({ responseTargetHours: 3, reminderCapPerDay: 5 }) });
    const answer = await h.send({ type: 'agreement:history' });
    expect(answer.ok && answer.data).toEqual([
      { version: 3, publishedAt: at('10:00'), publishedBy: 'teo', changes: ['Reminder cap 3 a day → 5 a day'], first: false },
      { version: 2, publishedAt: at('09:00'), publishedBy: 'teo', changes: ['Response target 4 h → 3 h'], first: false },
      { version: 1, publishedAt: at('07:00'), publishedBy: 'teo', changes: [], first: true },
    ]);
  });

  it('a developer reads the agreement; GitLab refuses their version and nothing changes', async () => {
    const h = harness(scenario(at('09:00')));
    withSpace(h);
    h.s.model.signedInAs = h.s.people.sam.id;
    await setUp(h, 'payments/balto-team');
    const answer = await h.send({ type: 'team:agreement', agreement: input({ responseTargetHours: 3 }) });
    expect(answer.ok).toBe(false);
    expect(answer.snapshot.space?.admin).toBe(false);
    expect(answer.snapshot.teamFile?.agreement.version).toBe(1);
  });

  it('A2: a project\'s own target sets the clock of its MRs', async () => {
    const h = harness(scenario(at('08:00')));
    const { teo, sam } = h.s.people;
    withSpace(h, { projectTargets: [{ path: 'payments/web', responseTargetHours: 8 }] });
    h.s.model.requestReview(h.s.model.mr(h.s.api, 131, sam, { createdAt: at('07:00') }), sam, teo, at('08:00'));
    h.s.model.requestReview(h.s.model.mr(h.s.web, 128, sam, { createdAt: at('07:00') }), sam, teo, at('08:00'));
    const { snapshot } = await setUp(h, 'payments/balto-team');
    expect(Object.fromEntries(snapshot.waiting.map((v) => [v.projectPath, v.clock]))).toEqual({ 'payments/api': { kind: 'left', minutes: 240 }, 'payments/web': { kind: 'left', minutes: 480 } });
  });

  it('A1: over the limit, the author is prompted to review before requesting more', async () => {
    const h = harness(scenario(at('08:00')));
    const { teo, ben } = h.s.people;
    withSpace(h, { authorOpenMrLimit: 1 });
    h.s.model.requestReview(h.s.model.mr(h.s.api, 140, teo, { createdAt: at('07:00') }), teo, ben, at('07:30'));
    const one = await setUp(h, 'payments/balto-team');
    expect(one.snapshot.authorLimit).toBeNull();
    h.s.model.requestReview(h.s.model.mr(h.s.web, 141, teo, { createdAt: at('07:00') }), teo, ben, at('07:40'));
    const two = await h.send({ type: 'refresh' });
    expect(two.snapshot.authorLimit).toEqual({ open: 2, limit: 1 });
  });
});

describe('My way of working (only my merge requests)', () => {
  it('is kept in this browser, checked, and sets the clock and the cap', async () => {
    const h = harness(scenario(at('08:00')));
    const { teo, sam } = h.s.people;
    h.s.model.requestReview(h.s.model.mr(h.s.api, 131, sam, { createdAt: at('07:00') }), sam, teo, at('08:00'));
    await setUp(h);
    expect(await h.send({ type: 'settings', own: { ...DEFAULT_OWN, responseTargetHours: 0 } })).toMatchObject({ ok: false, error: 'The response target must be more than 0 and at most 40 working hours.' });
    const answer = await h.send({ type: 'settings', own: { ...DEFAULT_OWN, responseTargetHours: 2 } });
    expect(answer.snapshot.own.responseTargetHours).toBe(2);
    expect(answer.snapshot.waiting[0]?.clock).toEqual({ kind: 'left', minutes: 120 });
    const reset = await h.send({ type: 'settings', own: null });
    expect(reset.snapshot.own).toEqual(DEFAULT_OWN);
  });
});

describe('Settings, Notifications on the desktop', () => {
  async function waiting(prefs: Partial<NotificationPrefs>) {
    const h = harness(scenario(at('08:00')));
    const { teo, sam } = h.s.people;
    const mr = h.s.model.mr(h.s.api, 131, sam, { title: 'Retry failed webhooks', createdAt: at('07:00') });
    await setUp(h);
    await h.send({ type: 'settings', prefs });
    h.s.clock.set(at('08:05'));
    h.s.model.requestReview(mr, sam, teo, at('08:05'));
    await h.send({ type: 'refresh' });
    return h;
  }

  it('reviews turned off: no notification, but the inbox and the icon still say it', async () => {
    const h = await waiting({ reviews: false });
    expect(h.chrome.history).toEqual([]);
    const { snapshot } = await h.send({ type: 'snapshot' });
    expect(snapshot.inbox.map((g) => g.entries[0]?.title)).toEqual(['Sam asks for your review: Retry failed webhooks']);
    expect(h.chrome.badge.text).toBe('1');
    // Settled, so it does not appear later when the kind is turned on again.
    await h.send({ type: 'settings', prefs: { reviews: true } });
    h.s.clock.set(at('08:10'));
    await syncMine(h.deps);
    await dispatch(h.deps);
    expect(h.chrome.history).toEqual([]);
  });

  it('sound and keep on screen go to the system\'s notification; the sound is on unless turned off', async () => {
    const usual = await waiting({});
    expect(usual.chrome.shown.get('balto|payments/api!131')).toMatchObject({ silent: false, requireInteraction: false });
    const quiet = await waiting({ sound: false });
    expect(quiet.chrome.shown.get('balto|payments/api!131')).toMatchObject({ silent: true, requireInteraction: false });
    const loud = await waiting({ sound: true, keep: true });
    expect(loud.chrome.shown.get('balto|payments/api!131')).toMatchObject({ silent: false, requireInteraction: true });
    expect((await loud.send({ type: 'snapshot' })).snapshot.notifications.prefs).toEqual({ reviews: true, myMrs: true, digest: true, weekend: true, sound: true, keep: true });
  });

  it('the theme is kept in this browser', async () => {
    const h = harness(scenario(at('08:00')));
    await setUp(h);
    expect((await h.send({ type: 'snapshot' })).snapshot.theme).toBe('system');
    expect((await h.send({ type: 'settings', theme: 'dark' })).snapshot.theme).toBe('dark');
  });
});
