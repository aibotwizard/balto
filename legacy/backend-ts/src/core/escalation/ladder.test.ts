import { describe, expect, it } from 'vitest';
import { DEFAULT_PATTERN, type WorkingHours } from '../clock';
import type { MergeRequestDoc } from '../model';
import { DEFAULT_AGREEMENT, type PublishedAgreement } from '../roster/agreement_rules';
import type { Person } from '../timeline';
import { planReminders, type LadderMr, type PlannedReminder } from './ladder';

// Monday 23 November 2026. Bern is one hour ahead of UTC: 09:00 to 17:00 there is 08:00 to 16:00 UTC.
const utc = (day: number, time: string) => `2026-11-${day}T${time}:00.000Z`;
const person = (id: string): Person => ({ memberId: id, gitlabUsername: id, name: id });
const TEO = person('teo');
const ANA = person('ana');
const BEN = person('ben');

const worksWeekdays: WorkingHours = { pattern: DEFAULT_PATTERN, timeOff: [], teamHolidays: [], reviewWindows: [] };
const hoursOf = (special: Record<string, WorkingHours> = {}) => (member: string) => special[member] ?? worksWeekdays;
// A target of 4 working hours and a buffer of 2.
const AGREEMENTS: PublishedAgreement[] = [{ version: 1, publishedAt: utc(20, '08:00'), values: { ...DEFAULT_AGREEMENT, responseTargetMinutes: 240, escalationBufferMinutes: 120 } }];

type Interval = MergeRequestDoc['timeline'][number];
const interval = (state: Interval['state'], startedAt: string, endedAt: string | null = null): Interval => ({ state, holder: { kind: 'none' }, startedAt, endedAt, workingMinutes: 0, round: 1 }) as Interval;

function waiting(overrides: Partial<LadderMr> = {}): LadderMr {
  return {
    open: true,
    draft: false,
    state: 'waiting_for_review',
    holder: { kind: 'reviewers', people: [ANA] },
    timeline: [interval('waiting_for_review', utc(23, '09:00'))],
    projectId: 'p1',
    accountable: TEO,
    round: 1,
    commitments: [],
    nudges: [],
    urgent: null,
    assigned: [],
    lastActivityAt: null,
    ...overrides,
  };
}

const plan = (mr: LadderMr, hours = hoursOf(), since = utc(23, '09:00')): PlannedReminder[] => planReminders(mr, { hours, agreements: AGREEMENTS, since });
const steps = (planned: PlannedReminder[]) => planned.map((p) => [p.step, p.recipient, p.dueAt]);

describe('The reminder ladder (UC-09)', () => {
  it('UC-09 steps 2 and 3: a waiting review tells the reviewer at once, reminds them at the target and offers the author a reassignment after the buffer', () => {
    // Requested at 10:00 in Bern: 4 working hours end at 14:00, and 2 more at 16:00.
    expect(steps(plan(waiting()))).toEqual([
      ['assigned', 'ana', utc(23, '09:00')],
      ['target_missed', 'ana', utc(23, '13:00')],
      ['reassign_offer', 'teo', utc(23, '15:00')],
    ]);
  });

  it('UC-09 step 2: the target is counted in the holder\'s own working hours, over the night and the weekend', () => {
    // Requested on Friday at 15:00 in Bern: 2 hours on Friday, 2 on Monday.
    const mr = waiting({ timeline: [interval('waiting_for_review', utc(27, '14:00'))] });
    const planned = plan(mr, hoursOf(), utc(27, '14:00'));
    expect(planned.find((p) => p.step === 'target_missed')?.dueAt).toBe('2026-11-30T10:00:00.000Z');
    expect(planned.find((p) => p.step === 'reassign_offer')?.dueAt).toBe('2026-11-30T12:00:00.000Z');
  });

  it('The ladder, "Commitment missed": a commitment replaces the reminder at the target; when it passes, the reviewer is reminded and the author gets the offer', () => {
    const mr = waiting({ commitments: [{ memberId: 'ana', round: 1, promisedFor: utc(24, '09:00'), at: utc(23, '10:00') }] as LadderMr['commitments'] });
    expect(steps(plan(mr))).toEqual([
      ['assigned', 'ana', utc(23, '09:00')],
      ['commitment_missed', 'ana', utc(24, '09:00')],
      ['reassign_offer', 'teo', utc(24, '09:00')],
    ]);
    // A commitment of an earlier round does not count.
    const old = waiting({ round: 2, commitments: [{ memberId: 'ana', round: 1, promisedFor: utc(24, '09:00'), at: utc(23, '10:00') }] as LadderMr['commitments'] });
    expect(plan(old).map((p) => p.step)).toEqual(['assigned', 'target_missed', 'reassign_offer']);
  });

  it('The ladder, "Urgent MR": the reviewer is told immediately, in place of the usual notification', () => {
    const marked = plan(waiting({ urgent: { by: 'teo', reason: 'incident', at: utc(23, '09:30') } }));
    expect(marked[0]).toMatchObject({ step: 'urgent', recipient: 'ana', dueAt: utc(23, '09:30'), urgent: true });
    expect(marked.map((p) => p.step)).toEqual(['urgent', 'target_missed', 'reassign_offer']);
    // Marked before a reviewer was named: told when they are named.
    const before = plan(waiting({ urgent: { by: 'teo', reason: null, at: utc(23, '08:30') } }));
    expect(before[0]).toMatchObject({ step: 'urgent', dueAt: utc(23, '09:00'), urgent: true });
    expect(plan(waiting()).every((p) => !p.urgent)).toBe(true);
  });

  it('UC-08 step 2: a nudge reminds each reviewer once, and a nudge of an earlier wait does not', () => {
    const mr = waiting({ nudges: [{ by: 'teo', at: utc(23, '08:00') }, { by: 'teo', at: utc(23, '13:30') }] });
    expect(steps(plan(mr)).filter(([step]) => step === 'nudged')).toEqual([['nudged', 'ana', utc(23, '13:30')]]);
  });

  it('UC-09 steps 2 and 3: with several reviewers each has their own reminders, and the author is offered a reassignment when the last of them is past the buffer', () => {
    // Ben starts at 13:00 in Bern on Mondays.
    const ben: WorkingHours = { ...worksWeekdays, pattern: { ...DEFAULT_PATTERN, mon: { from: '13:00', to: '17:00' } } };
    const planned = plan(waiting({ holder: { kind: 'reviewers', people: [ANA, BEN] } }), hoursOf({ ben }));
    expect(steps(planned)).toEqual([
      ['assigned', 'ana', utc(23, '09:00')],
      ['target_missed', 'ana', utc(23, '13:00')],
      ['assigned', 'ben', utc(23, '09:00')],
      ['target_missed', 'ben', utc(23, '16:00')],
      ['reassign_offer', 'teo', utc(24, '10:00')],
    ]);
  });

  it('UC-06 A4: someone who took the review themselves is not told that it was assigned', () => {
    const mr = waiting({ assigned: [{ memberId: 'ana', route: 'anyone', assignedToday: 0, assignedLastFiveWorkingDays: 0, cause: 'taken' }] });
    expect(plan(mr).map((p) => p.step)).toEqual(['target_missed', 'reassign_offer']);
  });

  it('UC-09 A1: while the author holds the MR, only the author is reminded, after 24 working hours without activity', () => {
    const mr = waiting({ state: 'with_author', holder: { kind: 'author', person: TEO }, timeline: [interval('waiting_for_review', utc(23, '08:00'), utc(23, '09:00')), interval('with_author', utc(23, '09:00'))] });
    // 24 working hours are three working days: Thursday at 10:00 in Bern.
    expect(steps(plan(mr))).toEqual([['author_idle', 'teo', utc(26, '09:00')]]);
    // A push or a comment starts the count again.
    expect(steps(plan({ ...mr, lastActivityAt: utc(24, '09:00') }))).toEqual([['author_idle', 'teo', utc(27, '09:00')]]);
  });

  it('UC-09 A5: an approved MR that sits unmerged for 24 working hours reminds its author', () => {
    const mr = waiting({ state: 'ready_to_merge', holder: { kind: 'author', person: TEO }, timeline: [interval('ready_to_merge', utc(23, '09:00'))] });
    expect(steps(plan(mr))).toEqual([['unmerged', 'teo', utc(26, '09:00')]]);
  });

  it('UC-09 A4: time off of the holder that starts after the assignment is a moment of its own, and no reminder is planned past it', () => {
    const ana: WorkingHours = { ...worksWeekdays, timeOff: [{ startsAt: utc(23, '11:00'), endsAt: utc(25, '23:00') }] };
    const planned = plan(waiting(), hoursOf({ ana }));
    expect(steps(planned)).toEqual([
      ['assigned', 'ana', utc(23, '09:00')],
      ['holder_away', 'ana', utc(23, '11:00')],
    ]);
    // Time off that was already running when the review was assigned is the assignment's concern, not the ladder's.
    const before: WorkingHours = { ...worksWeekdays, timeOff: [{ startsAt: utc(23, '08:30'), endsAt: utc(23, '10:00') }] };
    expect(plan(waiting(), hoursOf({ ana: before })).map((p) => p.step)).not.toContain('holder_away');
  });

  it('UC-09 A4: the author is told once that a review moved on because its holder is away', () => {
    const mr = waiting({ holder: { kind: 'reviewers', people: [BEN] }, timeline: [interval('waiting_for_review', utc(23, '11:00'))], handOffs: [{ from: 'ana', to: 'ben', reason: 'away', at: utc(23, '11:00') }, { from: 'x', to: 'ana', reason: 'no_capacity', at: utc(23, '10:00') }] });
    expect(steps(plan(mr)).filter(([step]) => step === 'away_reassigned')).toEqual([['away_reassigned', 'teo', utc(23, '11:00')]]);
  });

  it('UC-09 E3, UC-04 A1: nothing is planned for an MR that is merged, closed or a draft, or that nobody on the team answers for', () => {
    expect(plan(waiting({ open: false, state: 'merged', holder: { kind: 'none' } }))).toEqual([]);
    expect(plan(waiting({ draft: true, state: 'draft', holder: { kind: 'author', person: TEO } }))).toEqual([]);
    const outside = waiting({ accountable: { memberId: null, gitlabUsername: 'ext', name: 'External' } });
    expect(outside && plan(outside).map((p) => p.step)).toEqual(['assigned', 'target_missed']);
    const stranger = waiting({ holder: { kind: 'reviewers', people: [{ memberId: null, gitlabUsername: 'x', name: 'X' }] } });
    expect(plan(stranger)).toEqual([]);
  });

  it('UC-03 step 4: without an agreement in force when the review was requested there is no target, so only the assignment is told', () => {
    const mr = waiting({ timeline: [interval('waiting_for_review', utc(19, '09:00'))] });
    expect(plan(mr, hoursOf(), utc(19, '09:00')).map((p) => p.step)).toEqual(['assigned']);
  });

  it('Nothing is planned for a moment more than a day before Balto first saw the MR', () => {
    // Requested on Monday; Balto first saw the MR on Wednesday afternoon.
    const planned = plan(waiting(), hoursOf(), utc(25, '14:00'));
    expect(planned).toEqual([]);
    // Seen on Tuesday morning: the assignment is older than a day, the missed target is not.
    expect(plan(waiting(), hoursOf(), utc(24, '09:30')).map((p) => p.step)).toEqual(['target_missed', 'reassign_offer']);
  });

  it('Each planned reminder has a key that stays the same from run to run and differs per wait', () => {
    const first = plan(waiting());
    expect(plan(waiting()).map((p) => p.key)).toEqual(first.map((p) => p.key));
    expect(new Set(first.map((p) => p.key)).size).toBe(first.length);
    const later = plan(waiting({ timeline: [interval('waiting_for_review', utc(23, '10:00'))] }), hoursOf(), utc(23, '10:00'));
    expect(later.map((p) => p.key)).not.toEqual(first.map((p) => p.key));
  });
});
