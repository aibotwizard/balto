import { describe, expect, it } from 'vitest';
import { BALTO_ZONE, createWorkingClock, DEFAULT_PATTERN, FAR_FUTURE } from './index';
import type { WorkingHours } from './index';

const base = (over: Partial<WorkingHours> = {}): WorkingHours => ({
  pattern: DEFAULT_PATTERN,
  timeOff: [],
  teamHolidays: [],
  reviewWindows: [],
  ...over,
});

const clockOf = (members: Record<string, WorkingHours>) =>
  createWorkingClock((member) => {
    const hours = members[member];
    if (!hours) throw new Error(`unknown member ${member}`);
    return hours;
  });

// 2026-11-23 is a Monday. Every clock runs in Bern time (Europe/Zurich), at UTC+1 in November,
// so 09:00–17:00 in Bern is 08:00–16:00 UTC.
describe('UC-12 working clock: what counts as working time', () => {
  const clock = clockOf({ ana: base() });

  it('UC-12: counts the minutes inside the working pattern', () => {
    expect(clock.workingMinutesBetween('ana', '2026-11-23T08:00:00.000Z', '2026-11-23T16:00:00.000Z')).toBe(480);
    expect(clock.workingMinutesBetween('ana', '2026-11-23T09:15:00.000Z', '2026-11-23T10:00:00.000Z')).toBe(45);
  });

  it('UC-12: minutes outside the working pattern count as zero', () => {
    expect(clock.workingMinutesBetween('ana', '2026-11-23T16:00:00.000Z', '2026-11-24T08:00:00.000Z')).toBe(0);
    expect(clock.workingMinutesBetween('ana', '2026-11-23T05:00:00.000Z', '2026-11-23T20:00:00.000Z')).toBe(480);
    // Monday 16:30 local to Tuesday 09:30 local: 30 minutes on each side of the night.
    expect(clock.workingMinutesBetween('ana', '2026-11-23T15:30:00.000Z', '2026-11-24T08:30:00.000Z')).toBe(60);
  });

  it('UC-12: a day the member does not work counts as zero', () => {
    // Saturday and Sunday.
    expect(clock.workingMinutesBetween('ana', '2026-11-28T00:00:00.000Z', '2026-11-30T00:00:00.000Z')).toBe(0);
    // Friday 16:00 local to Monday 10:00 local.
    expect(clock.workingMinutesBetween('ana', '2026-11-27T15:00:00.000Z', '2026-11-30T09:00:00.000Z')).toBe(120);
    const partTime = clockOf({ ivo: base({ pattern: { mon: { from: '09:00', to: '13:00' }, thu: { from: '09:00', to: '13:00' } } }) });
    expect(partTime.workingMinutesBetween('ivo', '2026-11-23T00:00:00.000Z', '2026-11-30T00:00:00.000Z')).toBe(480);
  });

  it('UC-12: a team holiday counts as zero', () => {
    const withHoliday = clockOf({ ana: base({ teamHolidays: ['2026-11-24'] }) });
    expect(withHoliday.workingMinutesBetween('ana', '2026-11-23T08:00:00.000Z', '2026-11-25T16:00:00.000Z')).toBe(960);
    expect(withHoliday.isWorkingAt('ana', '2026-11-24T10:00:00.000Z')).toBe(false);
  });

  it('UC-12: time off counts as zero', () => {
    const away = clockOf({
      ana: base({ timeOff: [{ startsAt: '2026-11-23T23:00:00.000Z', endsAt: '2026-11-25T23:00:00.000Z' }] }),
    });
    expect(away.workingMinutesBetween('ana', '2026-11-23T08:00:00.000Z', '2026-11-26T16:00:00.000Z')).toBe(960);
    expect(away.isWorkingAt('ana', '2026-11-24T10:00:00.000Z')).toBe(false);
    expect(away.isWorkingAt('ana', '2026-11-26T10:00:00.000Z')).toBe(true);
  });

  it('UC-12: part-day time off removes only its own hours', () => {
    // Off from 13:00 local on Monday.
    const away = clockOf({
      ana: base({ timeOff: [{ startsAt: '2026-11-23T12:00:00.000Z', endsAt: '2026-11-23T16:00:00.000Z' }] }),
    });
    expect(away.workingMinutesBetween('ana', '2026-11-23T00:00:00.000Z', '2026-11-24T00:00:00.000Z')).toBe(240);
    // Off in the middle of the day: 11:00–12:00 local.
    const dentist = clockOf({
      ana: base({ timeOff: [{ startsAt: '2026-11-23T10:00:00.000Z', endsAt: '2026-11-23T11:00:00.000Z' }] }),
    });
    expect(dentist.workingMinutesBetween('ana', '2026-11-23T00:00:00.000Z', '2026-11-24T00:00:00.000Z')).toBe(420);
    expect(dentist.isWorkingAt('ana', '2026-11-23T10:30:00.000Z')).toBe(false);
    expect(dentist.isWorkingAt('ana', '2026-11-23T11:00:00.000Z')).toBe(true);
    expect(dentist.instantAfter('ana', '2026-11-23T09:30:00.000Z', 60)).toBe('2026-11-23T11:30:00.000Z');
  });

  it('UC-12: overlapping time off is not subtracted twice', () => {
    const away = clockOf({
      ana: base({
        timeOff: [
          { startsAt: '2026-11-23T09:00:00.000Z', endsAt: '2026-11-23T11:00:00.000Z' },
          { startsAt: '2026-11-23T10:00:00.000Z', endsAt: '2026-11-23T12:00:00.000Z' },
          { startsAt: '2026-11-23T10:30:00.000Z', endsAt: '2026-11-23T10:45:00.000Z' },
          { startsAt: '2026-11-23T14:00:00.000Z', endsAt: '2026-11-23T13:00:00.000Z' }, // ends before it starts: ignored
        ],
      }),
    });
    expect(away.workingMinutesBetween('ana', '2026-11-23T00:00:00.000Z', '2026-11-24T00:00:00.000Z')).toBe(300);
  });

  it('UC-12: zero when the end is not after the start', () => {
    expect(clock.workingMinutesBetween('ana', '2026-11-23T10:00:00.000Z', '2026-11-23T10:00:00.000Z')).toBe(0);
    expect(clock.workingMinutesBetween('ana', '2026-11-23T12:00:00.000Z', '2026-11-23T10:00:00.000Z')).toBe(0);
  });

  it('UC-12: isWorkingAt includes the start and excludes the end of the day', () => {
    expect(clock.isWorkingAt('ana', '2026-11-23T07:59:59.999Z')).toBe(false);
    expect(clock.isWorkingAt('ana', '2026-11-23T08:00:00.000Z')).toBe(true);
    expect(clock.isWorkingAt('ana', '2026-11-23T16:00:00.000Z')).toBe(false);
    expect(clock.isWorkingAt('ana', '2026-11-28T10:00:00.000Z')).toBe(false);
  });

  it('UC-12: a pattern that runs past midnight is counted into the next day', () => {
    const night = clockOf({ noa: base({ pattern: { mon: { from: '23:00', to: '07:00' } } }) });
    expect(night.workingMinutesBetween('noa', '2026-11-23T00:00:00.000Z', '2026-11-25T00:00:00.000Z')).toBe(480);
    expect(night.isWorkingAt('noa', '2026-11-24T05:00:00.000Z')).toBe(true);
    expect(night.isWorkingAt('noa', '2026-11-23T05:00:00.000Z')).toBe(false);
  });

  it('UC-12 step 2: a changed pattern applies from the day it was saved; earlier days keep the earlier pattern', () => {
    // Ana worked Monday to Friday until Wednesday 25 November, then Monday to Thursday, 08:00 to 12:00.
    const changed = clockOf({
      ana: base({
        pattern: { mon: { from: '08:00', to: '12:00' }, tue: { from: '08:00', to: '12:00' }, wed: { from: '08:00', to: '12:00' }, thu: { from: '08:00', to: '12:00' } },
        earlierPatterns: [{ until: '2026-11-25', pattern: DEFAULT_PATTERN }],
      }),
    });
    // Tuesday 24 November: the earlier pattern, 09:00 to 17:00.
    expect(changed.workingMinutesBetween('ana', '2026-11-24T00:00:00.000Z', '2026-11-25T00:00:00.000Z')).toBe(480);
    // Wednesday 25 November: the new pattern, 08:00 to 12:00.
    expect(changed.workingMinutesBetween('ana', '2026-11-25T00:00:00.000Z', '2026-11-26T00:00:00.000Z')).toBe(240);
    // Friday 27 November is no longer a working day.
    expect(changed.isWorkingAt('ana', '2026-11-27T10:00:00.000Z')).toBe(false);
  });

  it('UC-12 step 2: several earlier patterns each cover the days before their end', () => {
    const one = { mon: { from: '09:00', to: '10:00' } };
    const two = { mon: { from: '09:00', to: '11:00' } };
    const now = { mon: { from: '09:00', to: '12:00' } };
    // Listed out of order on purpose.
    const changed = clockOf({ ana: base({ pattern: now, earlierPatterns: [{ until: '2026-12-07', pattern: two }, { until: '2026-11-30', pattern: one }] }) });
    const monday = (day: string) => changed.workingMinutesBetween('ana', `${day}T00:00:00.000Z`, `${day}T23:00:00.000Z`);
    expect(monday('2026-11-23')).toBe(60);
    expect(monday('2026-11-30')).toBe(120);
    expect(monday('2026-12-07')).toBe(180);
  });

  it('UC-12 step 2: a member who stopped working has no working time after the change, and the far future is the answer', () => {
    const stopped = clockOf({ ana: base({ pattern: {}, earlierPatterns: [{ until: '2026-11-25', pattern: DEFAULT_PATTERN }] }) });
    expect(stopped.workingMinutesBetween('ana', '2026-11-24T08:00:00.000Z', '2026-11-26T16:00:00.000Z')).toBe(480);
    expect(stopped.instantAfter('ana', '2026-11-25T08:00:00.000Z', 1)).toBe(FAR_FUTURE);
  });
});

describe('UC-12 working clock: instantAfter', () => {
  const clock = clockOf({ ana: base() });

  it('UC-12: lands inside the same day, or carries over nights and weekends', () => {
    expect(clock.instantAfter('ana', '2026-11-23T08:00:00.000Z', 90)).toBe('2026-11-23T09:30:00.000Z');
    // Friday 16:00 local plus 4 working hours is Monday 12:00 local.
    expect(clock.instantAfter('ana', '2026-11-27T15:00:00.000Z', 240)).toBe('2026-11-30T11:00:00.000Z');
    // Started in the night: counting begins at the start of the day.
    expect(clock.instantAfter('ana', '2026-11-23T02:00:00.000Z', 30)).toBe('2026-11-23T08:30:00.000Z');
  });

  it('UC-12: zero minutes returns the starting instant', () => {
    expect(clock.instantAfter('ana', '2026-11-23T02:00:00.000Z', 0)).toBe('2026-11-23T02:00:00.000Z');
  });

  it('UC-12: instantAfter is the inverse of workingMinutesBetween for any end inside working hours', () => {
    const tricky = clockOf({
      ana: base({
        teamHolidays: ['2026-10-27'],
        timeOff: [
          { startsAt: '2026-10-22T11:00:00.000Z', endsAt: '2026-10-22T12:30:00.000Z' },
          { startsAt: '2026-10-22T12:00:00.000Z', endsAt: '2026-10-23T08:10:00.000Z' },
        ],
      }),
    });
    const from = '2026-10-20T03:17:00.000Z';
    const start = Date.parse('2026-10-20T00:00:00.000Z');
    let checked = 0;
    // Every 7 minutes and 13 seconds over three weeks that include the autumn change.
    for (let ms = start; ms < start + 21 * 86_400_000; ms += 433_000) {
      const to = new Date(ms).toISOString();
      if (to <= from || !tricky.isWorkingAt('ana', to)) continue;
      const minutes = tricky.workingMinutesBetween('ana', from, to);
      if (minutes === 0) continue; // the very first working moment: zero minutes maps back to `from`
      expect(tricky.instantAfter('ana', from, minutes)).toBe(to);
      checked += 1;
    }
    expect(checked).toBeGreaterThan(500);
  });

  it('UC-12: a member with an empty pattern accrues nothing and gets the far-future sentinel, without looping', () => {
    const idle = clockOf({ zed: base({ pattern: {} }) });
    expect(idle.workingMinutesBetween('zed', '2026-01-01T00:00:00.000Z', '2027-01-01T00:00:00.000Z')).toBe(0);
    expect(idle.instantAfter('zed', '2026-11-23T08:00:00.000Z', 1)).toBe(FAR_FUTURE);
    expect(idle.nextDeliveryMoment('zed', '2026-11-23T08:00:00.000Z', false)).toBe(FAR_FUTURE);
    expect(idle.nextDeliveryMoment('zed', '2026-11-23T08:00:00.000Z', true)).toBe(FAR_FUTURE);
    expect(idle.isWorkingAt('zed', '2026-11-23T08:00:00.000Z')).toBe(false);
  });

  it('UC-12: time off without end in sight gives the far-future sentinel', () => {
    const gone = clockOf({
      ana: base({ timeOff: [{ startsAt: '2026-01-01T00:00:00.000Z', endsAt: '2100-01-01T00:00:00.000Z' }] }),
    });
    expect(gone.instantAfter('ana', '2026-11-23T08:00:00.000Z', 10)).toBe(FAR_FUTURE);
    expect(gone.nextDeliveryMoment('ana', '2026-11-23T08:00:00.000Z', true)).toBe(FAR_FUTURE);
  });
});

describe('UC-12 working clock: daylight saving in Bern time', () => {
  const clock = clockOf({ ana: base() });

  it('UC-12: correct across the spring change in Bern (2026-03-29)', () => {
    // Friday 16:00 CET (15:00Z) to Monday 10:00 CEST (08:00Z): one hour on each side.
    expect(clock.workingMinutesBetween('ana', '2026-03-27T15:00:00.000Z', '2026-03-30T08:00:00.000Z')).toBe(120);
    // Monday starts at 09:00 CEST = 07:00Z, an hour earlier in UTC than on Friday.
    expect(clock.isWorkingAt('ana', '2026-03-30T07:00:00.000Z')).toBe(true);
    expect(clock.isWorkingAt('ana', '2026-03-27T07:00:00.000Z')).toBe(false);
    expect(clock.instantAfter('ana', '2026-03-27T15:00:00.000Z', 120)).toBe('2026-03-30T08:00:00.000Z');
  });

  it('UC-12: correct across the autumn change in Bern (2026-10-25)', () => {
    // Friday 16:00 CEST (14:00Z) to Monday 10:00 CET (09:00Z).
    expect(clock.workingMinutesBetween('ana', '2026-10-23T14:00:00.000Z', '2026-10-26T09:00:00.000Z')).toBe(120);
    expect(clock.isWorkingAt('ana', '2026-10-26T07:30:00.000Z')).toBe(false);
    expect(clock.isWorkingAt('ana', '2026-10-23T07:30:00.000Z')).toBe(true);
    expect(clock.instantAfter('ana', '2026-10-23T14:00:00.000Z', 120)).toBe('2026-10-26T09:00:00.000Z');
  });

  it('UC-12: a working day that contains the change counts the hours that really pass', () => {
    const sunday = clockOf({ sun: base({ pattern: { sun: { from: '00:00', to: '06:00' } } }) });
    // Spring: 02:00–03:00 does not exist, so five hours pass.
    expect(sunday.workingMinutesBetween('sun', '2026-03-28T00:00:00.000Z', '2026-03-30T00:00:00.000Z')).toBe(300);
    // Autumn: 02:00–03:00 happens twice, so seven hours pass.
    expect(sunday.workingMinutesBetween('sun', '2026-10-24T00:00:00.000Z', '2026-10-26T00:00:00.000Z')).toBe(420);
  });

  it('UC-12: every member is counted in Bern time, whatever their own hours', () => {
    const both = clockOf({ ana: base(), sam: base({ pattern: { mon: { from: '15:00', to: '23:00' } } }) });
    // 13:00Z–15:00Z on a Monday in November: 14:00–16:00 in Bern.
    const from = '2026-11-23T13:00:00.000Z';
    const to = '2026-11-23T15:00:00.000Z';
    expect(both.workingMinutesBetween('ana', from, to)).toBe(120);
    expect(both.workingMinutesBetween('sam', from, to)).toBe(60);
    expect(both.isWorkingAt('ana', '2026-11-23T17:00:00.000Z')).toBe(false);
    expect(both.isWorkingAt('sam', '2026-11-23T17:00:00.000Z')).toBe(true);
    // A team holiday is a calendar day in Bern: 23:30Z on Sunday is already the holiday Monday.
    const holiday = clockOf({ sam: base({ pattern: { mon: { from: '00:00', to: '08:00' } }, teamHolidays: ['2026-11-23'] }) });
    expect(holiday.workingMinutesBetween('sam', '2026-11-22T23:00:00.000Z', '2026-11-23T07:00:00.000Z')).toBe(0);
  });

  it('UC-12: the clock is fixed to Europe/Zurich', () => {
    expect(BALTO_ZONE).toBe('Europe/Zurich');
  });
});

describe('UC-09 working clock: nextDeliveryMoment', () => {
  it('UC-09: with no review windows, a working member is told at once', () => {
    const clock = clockOf({ ana: base() });
    expect(clock.nextDeliveryMoment('ana', '2026-11-23T10:00:00.000Z', false)).toBe('2026-11-23T10:00:00.000Z');
    expect(clock.nextDeliveryMoment('ana', '2026-11-23T10:00:00.000Z', true)).toBe('2026-11-23T10:00:00.000Z');
  });

  it('UC-09: outside working hours the moment is the next working moment', () => {
    const clock = clockOf({ ana: base() });
    expect(clock.nextDeliveryMoment('ana', '2026-11-23T18:00:00.000Z', false)).toBe('2026-11-24T08:00:00.000Z');
    // Friday evening to Monday morning, also when urgent.
    expect(clock.nextDeliveryMoment('ana', '2026-11-27T18:00:00.000Z', true)).toBe('2026-11-30T08:00:00.000Z');
  });

  it('UC-09: review windows hold a notification until the next window', () => {
    const clock = clockOf({ ana: base({ reviewWindows: ['14:00', '10:00'] }) });
    // 09:30 local → 10:00 local.
    expect(clock.nextDeliveryMoment('ana', '2026-11-23T08:30:00.000Z', false)).toBe('2026-11-23T09:00:00.000Z');
    // 10:00 local exactly is a window.
    expect(clock.nextDeliveryMoment('ana', '2026-11-23T09:00:00.000Z', false)).toBe('2026-11-23T09:00:00.000Z');
    // 11:00 local → 14:00 local.
    expect(clock.nextDeliveryMoment('ana', '2026-11-23T10:00:00.000Z', false)).toBe('2026-11-23T13:00:00.000Z');
    // 15:00 local → 10:00 local the next day.
    expect(clock.nextDeliveryMoment('ana', '2026-11-23T14:00:00.000Z', false)).toBe('2026-11-24T09:00:00.000Z');
    // Friday afternoon → Monday's first window.
    expect(clock.nextDeliveryMoment('ana', '2026-11-27T14:00:00.000Z', false)).toBe('2026-11-30T09:00:00.000Z');
  });

  it('UC-09: an urgent notification does not wait for a review window', () => {
    const clock = clockOf({ ana: base({ reviewWindows: ['10:00', '14:00'] }) });
    expect(clock.nextDeliveryMoment('ana', '2026-11-23T10:00:00.000Z', true)).toBe('2026-11-23T10:00:00.000Z');
    expect(clock.nextDeliveryMoment('ana', '2026-11-23T20:00:00.000Z', true)).toBe('2026-11-24T08:00:00.000Z');
  });

  it('UC-09: a review window on time off or a holiday is skipped', () => {
    const clock = clockOf({
      ana: base({
        reviewWindows: ['10:00'],
        teamHolidays: ['2026-11-25'],
        timeOff: [{ startsAt: '2026-11-24T08:00:00.000Z', endsAt: '2026-11-24T10:00:00.000Z' }],
      }),
    });
    expect(clock.nextDeliveryMoment('ana', '2026-11-23T14:00:00.000Z', false)).toBe('2026-11-26T09:00:00.000Z');
  });

  it('UC-09: review windows that never fall inside working time fall back to the next working moment', () => {
    const clock = clockOf({ ana: base({ reviewWindows: ['20:00'] }) });
    expect(clock.nextDeliveryMoment('ana', '2026-11-23T10:00:00.000Z', false)).toBe('2026-11-23T10:00:00.000Z');
    expect(clock.nextDeliveryMoment('ana', '2026-11-23T18:00:00.000Z', false)).toBe('2026-11-24T08:00:00.000Z');
  });
});
