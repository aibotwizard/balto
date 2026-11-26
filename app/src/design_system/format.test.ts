import { BALTO_TIME_ZONE, formatCalendarDay, formatChangedLines, formatClockTime, formatDay, formatMoment, formatRelative, formatWorkingMinutes, formatWorkingMinutesSpoken, stateLabel } from './format';

describe('foundations 8.1: formatWorkingMinutes', () => {
  it.each([
    [0, '0 min'],
    [35, '35 min'],
    [59, '59 min'],
    [60, '1 h'],
    [65, '1 h 5 min'],
    [113, '1 h 53 min'],
    [120, '2 h'],
    [130, '2 h 10 min'],
    [133, '2 h 15 min'],
    [178, '3 h'],
    [479, '1 working day'],
    [480, '1 working day'],
    [660, '1 working day 3 h'],
    [1140, '2 working days 3 h'],
    [960, '2 working days'],
  ])('formats %i working minutes as "%s"', (mins, text) => {
    expect(formatWorkingMinutes(mins)).toBe(text);
  });

  it('rounds minutes to 5 only above 2 hours', () => {
    expect(formatWorkingMinutes(118)).toBe('1 h 58 min');
    expect(formatWorkingMinutes(122)).toBe('2 h');
  });

  it('formats a negative value by its size', () => {
    expect(formatWorkingMinutes(-75)).toBe('1 h 15 min');
  });

  it('takes the length of the working day when it is not 8 hours', () => {
    expect(formatWorkingMinutes(420, 360)).toBe('1 working day 1 h');
  });

  it('never rounds the hours up to a full extra day without saying so', () => {
    expect(formatWorkingMinutes(950)).toBe('2 working days');
  });

  it('has a spoken form in full words', () => {
    expect(formatWorkingMinutesSpoken(35)).toBe('35 minutes');
    expect(formatWorkingMinutesSpoken(61)).toBe('1 hour 1 minute');
    expect(formatWorkingMinutesSpoken(130)).toBe('2 hours 10 minutes');
    expect(formatWorkingMinutesSpoken(1140)).toBe('2 working days 3 hours');
  });
});

describe('foundations 8.1: formatRelative', () => {
  const now = new Date('2026-11-20T12:00:00Z');
  const ago = (mins: number) => new Date(now.getTime() - mins * 60_000).toISOString();

  it.each([
    [0, 'just now'],
    [12, '12 min ago'],
    [59, '59 min ago'],
    [60, '1 h ago'],
    [150, '2 h ago'],
    [60 * 24, '1 day ago'],
    [60 * 49, '2 days ago'],
    [60 * 24 * 7, '7 days ago'],
  ])('%i minutes ago reads "%s"', (mins, text) => {
    expect(formatRelative(ago(mins), now)).toBe(text);
  });

  it('shows a date after 7 days', () => {
    const text = formatRelative('2026-11-06T12:00:00Z', now);
    expect(text).not.toMatch(/ago/);
    expect(text).toMatch(/6/);
  });

  it('never reads as the future when the clocks disagree', () => {
    expect(formatRelative(ago(-5), now)).toBe('just now');
  });

  it('returns nothing for a value that is not a date', () => {
    expect(formatRelative('not a date', now)).toBe('');
  });
});

describe('foundations 8.1: formatMoment', () => {
  // Bern is at UTC+1 in November: 14:00Z is 15:00 in Bern.
  const now = new Date('2026-11-20T14:00:00Z');

  it('shows the time for a moment today, in Bern time', () => {
    expect(formatMoment('2026-11-20T09:02:00Z', now)).toMatch(/10[:.]02/);
  });
  it('adds the weekday for a moment this week', () => {
    const text = formatMoment('2026-11-17T09:02:00Z', now);
    expect(text).toMatch(/10[:.]02/);
    expect(text.length).toBeGreaterThan(5);
  });
  it('shows the date for a moment further away', () => {
    expect(formatMoment('2026-10-14T08:02:00Z', now)).not.toMatch(/10[:.]02/);
  });
  it('decides "today" by the calendar day in Bern, not on the device', () => {
    // 23:30Z on 19 Nov is 00:30 on 20 Nov in Bern: today, so only the time is shown.
    const text = formatMoment('2026-11-19T23:30:00Z', now);
    expect(text).toMatch(/^(00|12)[:.]30( AM)?$/);
  });
});

describe('Bern time: formatDay', () => {
  it('names the calendar day in Bern', () => {
    // 23:30Z on 30 Nov is already 1 Dec in Bern.
    expect(formatDay('2026-11-30T23:30:00Z')).toMatch(/1/);
    expect(formatDay('2026-11-30T23:30:00Z')).toMatch(/Dec/);
    expect(formatDay('2026-11-30T23:30:00Z', true)).toMatch(/2026/);
    expect(formatDay('not a date')).toBe('');
  });
  it('uses Europe/Zurich', () => {
    expect(BALTO_TIME_ZONE).toBe('Europe/Zurich');
  });
});

describe('foundations 8.1: formatChangedLines', () => {
  it('counts changed lines', () => {
    expect(formatChangedLines(96)).toBe('96 lines');
    expect(formatChangedLines(1)).toBe('1 line');
    expect(formatChangedLines(1204)).toBe('1,204 lines');
  });
});

describe('use-cases section 3: stateLabel', () => {
  it.each([
    ['draft', 'Draft'],
    ['automated_checks', 'Automated checks'],
    ['needs_reviewer', 'Needs reviewer'],
    ['waiting_for_review', 'Waiting for review'],
    ['with_author', 'With author'],
    ['ready_to_merge', 'Ready to merge'],
    ['merged', 'Merged'],
    ['awaiting_verification', 'Awaiting verification'],
    ['closed', 'Closed'],
  ])('names %s "%s"', (state, label) => {
    expect(stateLabel(state)).toBe(label);
  });

  it('shows an unknown state readable, in sentence case', () => {
    expect(stateLabel('some_new_state')).toBe('Some new state');
  });
});

describe('Bern time: formatCalendarDay and formatClockTime', () => {
  it('names a calendar day from the API with its weekday, whatever the device zone', () => {
    const text = formatCalendarDay('2026-11-25');
    expect(text).toMatch(/25/);
    expect(text).toMatch(/Nov/);
    expect(text).toMatch(/Wed/);
    expect(formatCalendarDay('2026-11-25', { weekday: false })).not.toMatch(/Wed/);
    expect(formatCalendarDay('2026-11-25', { year: true })).toMatch(/2026/);
  });
  it('is empty for text that is not a date', () => {
    expect(formatCalendarDay('soon')).toBe('');
  });
  it('shows a wall-clock time without a leading zero', () => {
    expect(formatClockTime('09:00')).toBe('9:00');
    expect(formatClockTime('16:30')).toBe('16:30');
    expect(formatClockTime('later')).toBe('');
  });
});
