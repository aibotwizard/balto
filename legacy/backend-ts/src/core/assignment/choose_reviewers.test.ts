// The reviewer rule tables (C4 section 3): each row of the table, each eligibility condition and
// each step of the next-developer order.
import { describe, expect, it } from 'vitest';
import { backFirst, chooseReviewers, ineligibleBecause, type AssignableMr, type Candidate, type ReviewPlan } from './choose_reviewers';

const NOW = '2026-11-23T09:00:00.000Z';
const RULES = { responseTargetMinutes: 240, openReviewLimit: 5 };
const person = (memberId: string | null, name = memberId ?? 'outside') => ({ memberId, gitlabUsername: name, name });
const MR: AssignableMr = { accountableHuman: person('author'), reviewers: [] };

function candidate(member: string, overrides: Partial<Candidate> = {}): Candidate {
  return {
    member,
    gitlabUsernameKnown: true,
    flaggedCannotApprove: false,
    atCapacity: false,
    openReviews: 0,
    openReviewsOnThisTicket: 0,
    assignedToday: 0,
    assignedLastFiveWorkingDays: 0,
    lastAssignedAt: null,
    workingMinutesBeforeNextTimeOff: Number.POSITIVE_INFINITY,
    offUntil: null,
    workingNow: true,
    ...overrides,
  };
}
const sparring = (members: [string, boolean][], everyPartnerReviews = false): ReviewPlan => ({ mode: 'sparring', everyPartnerReviews, members: members.map(([member, accepted]) => ({ member, accepted })) });
const pool = (...members: string[]): ReviewPlan => ({ mode: 'pool', everyPartnerReviews: false, members: members.map((member) => ({ member, accepted: true })) });
const pick = (candidates: Candidate[], plan: ReviewPlan | null = null, mr: AssignableMr = MR) => chooseReviewers(mr, plan, candidates, RULES, NOW);

describe('UC-05: the table of chooseReviewers, row by row', () => {
  it('row 1, UC-05 A1: a reviewer the author set in GitLab is kept', () => {
    const result = pick([candidate('ana'), candidate('ben')], null, { ...MR, reviewers: [{ person: person('ben') }] });
    expect(result).toMatchObject({ reviewers: ['ben'], route: 'chosen_by_author' });
  });

  it('row 2, UC-05 main flow: every available accepted partner reviews when the lead asked for that', () => {
    const result = pick([candidate('ana'), candidate('ben'), candidate('cleo')], sparring([['ana', true], ['ben', true], ['cleo', false]], true));
    expect(result).toMatchObject({ reviewers: ['ana', 'ben'], route: 'sparring_partner' });
  });

  it('row 3, UC-05 main flow: the available partner with the fewest open reviews on this ticket, then the one assigned longest ago', () => {
    const plan = sparring([['ana', true], ['ben', true]]);
    expect(pick([candidate('ana', { openReviewsOnThisTicket: 2 }), candidate('ben', { openReviewsOnThisTicket: 1 })], plan)).toMatchObject({ reviewers: ['ben'], route: 'sparring_partner' });
    const tied = [candidate('ana', { lastAssignedAt: '2026-11-20T10:00:00.000Z' }), candidate('ben', { lastAssignedAt: '2026-11-19T10:00:00.000Z' })];
    expect(pick(tied, plan)?.reviewers).toEqual(['ben']);
  });

  it('row 3, UC-05 A8: a partner At capacity or at the limit of open reviews still gets the MR', () => {
    const result = pick([candidate('ana', { atCapacity: true, openReviews: 9 }), candidate('ben')], sparring([['ana', true]]));
    expect(result).toMatchObject({ reviewers: ['ana'], route: 'sparring_partner' });
  });

  it('row 3: a partner who is off but back within the response target is available', () => {
    const backInTwoHours = candidate('ana', { offUntil: '2026-11-23T11:00:00.000Z', workingNow: false });
    expect(pick([backInTwoHours, candidate('ben')], sparring([['ana', true]]))).toMatchObject({ reviewers: ['ana'], route: 'sparring_partner' });
  });

  it('row 4, UC-05 main flow: the next developer among the pool', () => {
    const result = pick([candidate('ana'), candidate('ben', { assignedToday: 2 }), candidate('cleo', { assignedToday: 1 })], pool('ben', 'cleo'));
    expect(result).toMatchObject({ reviewers: ['cleo'], route: 'pool' });
  });

  it('row 5, UC-05 A7: every partner off for longer than the response target gives a stand-in', () => {
    const away = candidate('ana', { offUntil: '2026-11-25T08:00:00.000Z', workingNow: false });
    expect(pick([away, candidate('ben')], sparring([['ana', true]]))).toMatchObject({ reviewers: ['ben'], route: 'stand_in' });
  });

  it('row 5, UC-05 A11: nobody in the pool is free gives a stand-in', () => {
    expect(pick([candidate('ana', { atCapacity: true }), candidate('ben')], pool('ana'))).toMatchObject({ reviewers: ['ben'], route: 'stand_in' });
  });

  it('row 5: a partner who has not accepted is not a partner yet', () => {
    expect(pick([candidate('ana'), candidate('ben', { assignedToday: 1 })], sparring([['ben', false]]))).toMatchObject({ reviewers: ['ana'], route: 'stand_in' });
  });

  it('row 6, UC-05 main flow: mode Anyone, or no plan, gives the next developer of the project', () => {
    const candidates = [candidate('ana', { assignedToday: 1 }), candidate('ben')];
    expect(pick(candidates, null)).toMatchObject({ reviewers: ['ben'], route: 'anyone' });
    expect(pick(candidates, { mode: 'anyone', everyPartnerReviews: false, members: [] })).toMatchObject({ reviewers: ['ben'], route: 'anyone' });
  });

  it('UC-05 E1: nobody eligible gives null', () => {
    expect(pick([candidate('author'), candidate('ana', { atCapacity: true })])).toBeNull();
    expect(pick([])).toBeNull();
  });
});

describe('UC-05 step 3: who is eligible as next developer', () => {
  const why = (overrides: Partial<Candidate>, mr: AssignableMr = MR) => ineligibleBecause(candidate('ana', overrides), mr, RULES);

  it('someone free is eligible', () => expect(why({})).toBeNull());
  it('UC-05 E4: not with an unknown GitLab username', () => expect(why({ gitlabUsernameKnown: false })).toBe('username_unknown'));
  it('UC-05 E3: not when flagged as unable to approve in the project', () => expect(why({ flaggedCannotApprove: true })).toBe('cannot_approve'));
  it('not the author', () => expect(ineligibleBecause(candidate('author'), MR, RULES)).toBe('author'));
  it('not the accountable human of an agent-authored MR', () => {
    expect(ineligibleBecause(candidate('sam'), { accountableHuman: person('sam'), reviewers: [] }, RULES)).toBe('author');
  });
  it('not someone excluded from this MR by a "wrong person" hand-off', () => expect(why({}, { ...MR, excluded: ['ana'] })).toBe('excluded'));
  it('not on time off or a non-working day', () => expect(why({ offUntil: '2026-11-24T08:00:00.000Z', workingNow: false })).toBe('off'));
  it('UC-05 A10: not with less than the response target of working time before time off', () => {
    expect(why({ workingMinutesBeforeNextTimeOff: 239 })).toBe('time_off_soon');
    expect(why({ workingMinutesBeforeNextTimeOff: 240 })).toBeNull();
  });
  it('not At capacity', () => expect(why({ atCapacity: true })).toBe('at_capacity'));
  it('not at the limit of open reviews', () => {
    expect(why({ openReviews: 5 })).toBe('open_review_limit');
    expect(why({ openReviews: 4 })).toBeNull();
  });
});

describe('UC-05 step 3: the order of the next developer', () => {
  it('1: fewest reviews assigned today', () => {
    expect(pick([candidate('ana', { assignedToday: 1 }), candidate('ben', { assignedToday: 0, assignedLastFiveWorkingDays: 9 })])?.reviewers).toEqual(['ben']);
  });
  it('2: then fewest in the last five working days', () => {
    expect(pick([candidate('ana', { assignedLastFiveWorkingDays: 4 }), candidate('ben', { assignedLastFiveWorkingDays: 3 })])?.reviewers).toEqual(['ben']);
  });
  it('3: then assigned longest ago, with someone never assigned first', () => {
    const older = candidate('ben', { lastAssignedAt: '2026-11-10T10:00:00.000Z' });
    const newer = candidate('ana', { lastAssignedAt: '2026-11-12T10:00:00.000Z' });
    expect(pick([newer, older])?.reviewers).toEqual(['ben']);
    expect(pick([older, candidate('cleo')])?.reviewers).toEqual(['cleo']);
  });
  it('4: then the lowest member ID', () => {
    expect(pick([candidate('ben'), candidate('ana')])?.reviewers).toEqual(['ana']);
  });
  it('UC-05 A4: among those tied on steps 1 and 2, someone working now comes before someone who starts later', () => {
    const later = candidate('ana', { workingNow: false });
    const now = candidate('ben', { lastAssignedAt: '2026-11-20T10:00:00.000Z' });
    expect(pick([later, now])?.reviewers).toEqual(['ben']);
    // Working now does not outweigh the load.
    expect(pick([later, candidate('ben', { assignedToday: 1 })])?.reviewers).toEqual(['ana']);
  });
  it('UC-05 notes: the same situation always gives the same person, whatever the order of the candidates', () => {
    const all = [candidate('dee', { assignedToday: 1 }), candidate('ana', { assignedLastFiveWorkingDays: 2 }), candidate('cleo'), candidate('ben')];
    const expected = pick(all);
    for (let i = 0; i < all.length; i += 1) {
      const rotated = [...all.slice(i), ...all.slice(0, i)];
      expect(pick(rotated)).toEqual(expected);
      expect(pick([...rotated].reverse())).toEqual(expected);
    }
    expect(expected?.reviewers).toEqual(['ben']);
  });
  it('UC-05 notes: the result explains the pick', () => {
    expect(pick([candidate('ben', { assignedLastFiveWorkingDays: 3 })])?.picks).toEqual([{ member: 'ben', assignedToday: 0, assignedLastFiveWorkingDays: 3 }]);
  });
});

describe('UC-05 E1: who is back first', () => {
  it('is the earliest return among those who could review this MR', () => {
    const candidates = [
      candidate('ana', { offUntil: '2026-11-25T08:00:00.000Z' }),
      candidate('ben', { offUntil: '2026-11-24T08:00:00.000Z' }),
      candidate('author', { offUntil: '2026-11-23T10:00:00.000Z' }),
      candidate('cleo', { offUntil: '2026-11-23T10:00:00.000Z', gitlabUsernameKnown: false }),
    ];
    expect(backFirst(candidates, MR)).toEqual({ member: 'ben', at: '2026-11-24T08:00:00.000Z' });
  });
  it('is unknown when nobody is away', () => {
    expect(backFirst([candidate('ana', { atCapacity: true })], MR)).toBeNull();
  });
});
