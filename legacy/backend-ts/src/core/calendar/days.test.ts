import { describe, expect, it } from 'vitest';
import { DEFAULT_PATTERN, type WorkingHours } from '../clock';
import { dayCell, describeTimeOff, earliestBackfillDay, entryInstants, mergeTimeOff, workingDaysCovered, workingDaysSince } from './days';

const hours = (over: Partial<WorkingHours> = {}): WorkingHours => ({ pattern: DEFAULT_PATTERN, timeOff: [], teamHolidays: [], reviewWindows: [], ...over });

// 2026-11-23 is a Monday. Bern is at UTC+1 in November: 00:00 in Bern is 23:00 UTC the day before.
describe('UC-12 calendar days', () => {
  it('UC-12 step 1: a day is working with its hours, not a working day, or a team holiday', () => {
    expect(dayCell(hours(), '2026-11-23')).toEqual({ kind: 'working', from: '09:00', to: '17:00' });
    expect(dayCell(hours(), '2026-11-28')).toEqual({ kind: 'not_working' });
    expect(dayCell(hours({ teamHolidays: ['2026-11-23'] }), '2026-11-23')).toEqual({ kind: 'holiday' });
  });

  it('UC-12 step 3: whole-day time off covers the day; part of a day keeps the working hours and names the hours off', () => {
    const wholeDay = entryInstants({ startDate: '2026-11-24', endDate: '2026-11-24' });
    expect(dayCell(hours({ timeOff: [wholeDay] }), '2026-11-24')).toEqual({ kind: 'time_off' });
    const dentist = entryInstants({ startDate: '2026-11-24', endDate: '2026-11-24', startTime: '13:00', endTime: '15:00' });
    expect(dayCell(hours({ timeOff: [dentist] }), '2026-11-24')).toEqual({ kind: 'part_time_off', from: '09:00', to: '17:00', offFrom: '13:00', offTo: '15:00' });
  });

  it('UC-12 A5: a team holiday wins over time off, and a non-working day over time off', () => {
    const week = entryInstants({ startDate: '2026-11-23', endDate: '2026-11-29' });
    expect(dayCell(hours({ timeOff: [week], teamHolidays: ['2026-11-25'] }), '2026-11-25')).toEqual({ kind: 'holiday' });
    expect(dayCell(hours({ timeOff: [week] }), '2026-11-28')).toEqual({ kind: 'not_working' });
  });

  it('UC-12 step 3: whole days run from midnight to midnight in Bern time', () => {
    expect(entryInstants({ startDate: '2026-11-25', endDate: '2026-11-26' })).toEqual({ startsAt: '2026-11-24T23:00:00.000Z', endsAt: '2026-11-26T23:00:00.000Z' });
    expect(entryInstants({ startDate: '2026-11-24', endDate: '2026-11-24', startTime: '13:00', endTime: '15:00' })).toEqual({
      startsAt: '2026-11-24T12:00:00.000Z',
      endsAt: '2026-11-24T14:00:00.000Z',
    });
  });

  it('UC-12 step 3: an entry is described back as dates, with times only for part of a day', () => {
    expect(describeTimeOff({ startsAt: '2026-11-24T23:00:00.000Z', endsAt: '2026-11-26T23:00:00.000Z' })).toEqual({ startDate: '2026-11-25', endDate: '2026-11-26', startTime: null, endTime: null });
    expect(describeTimeOff({ startsAt: '2026-11-24T12:00:00.000Z', endsAt: '2026-11-24T14:00:00.000Z' })).toEqual({ startDate: '2026-11-24', endDate: '2026-11-24', startTime: '13:00', endTime: '15:00' });
  });

  it('UC-12 T1: an entry counts the working days it touches, not the calendar days', () => {
    // Friday to Monday: two working days.
    expect(workingDaysCovered(hours(), entryInstants({ startDate: '2026-11-27', endDate: '2026-11-30' }))).toBe(2);
    expect(workingDaysCovered(hours({ teamHolidays: ['2026-11-30'] }), entryInstants({ startDate: '2026-11-27', endDate: '2026-11-30' }))).toBe(1);
    expect(workingDaysCovered(hours(), entryInstants({ startDate: '2026-11-24', endDate: '2026-11-24', startTime: '13:00', endTime: '15:00' }))).toBe(1);
  });

  it('UC-12 A6: time off may start on the last two working days, counted in the member\'s pattern', () => {
    // From a Monday the last two working days are Thursday and Friday.
    expect(earliestBackfillDay(hours(), '2026-11-23')).toBe('2026-11-19');
    // From a Wednesday they are Monday and Tuesday.
    expect(earliestBackfillDay(hours(), '2026-11-25')).toBe('2026-11-23');
    // A team holiday on the Friday is not a working day.
    expect(earliestBackfillDay(hours({ teamHolidays: ['2026-11-20'] }), '2026-11-23')).toBe('2026-11-18');
  });

  it('UC-12 E2: overlapping and touching entries are merged into one', () => {
    const existing = [
      { id: 'a', ...entryInstants({ startDate: '2026-11-24', endDate: '2026-11-25' }) },
      { id: 'b', ...entryInstants({ startDate: '2026-11-27', endDate: '2026-11-27' }) },
      { id: 'c', ...entryInstants({ startDate: '2026-12-10', endDate: '2026-12-10' }) },
    ];
    // Wednesday to Thursday overlaps a and touches b.
    const merged = mergeTimeOff(existing, entryInstants({ startDate: '2026-11-25', endDate: '2026-11-26' }));
    expect(merged.absorbed.sort()).toEqual(['a', 'b']);
    expect(describeTimeOff(merged.range)).toMatchObject({ startDate: '2026-11-24', endDate: '2026-11-27' });
    expect(mergeTimeOff(existing, entryInstants({ startDate: '2026-12-01', endDate: '2026-12-01' })).absorbed).toEqual([]);
  });

  it('UC-12 E3: working days since a moment are counted in the member\'s pattern', () => {
    // Monday 09:00 to the next Tuesday 09:00: Monday to Friday and Monday, six working days begun.
    expect(workingDaysSince(hours(), '2026-11-23T08:00:00.000Z', '2026-12-01T08:00:00.000Z')).toBe(6);
    expect(workingDaysSince(hours(), '2026-11-23T08:00:00.000Z', '2026-11-23T10:00:00.000Z')).toBe(0);
  });
});
