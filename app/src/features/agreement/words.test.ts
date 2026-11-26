import { describe, expect, it } from 'vitest';
import { changeWords, percent, remindersSentence, remindersWords, valueRows } from './words';

describe('UC-03 the words of the working agreement', () => {
  it('UC-03 step 3: a change is said with both values, durations in working time', () => {
    expect(changeWords({ field: 'responseTargetMinutes', projectName: null, from: '240', to: '180' })).toBe('Response target 4 h → 3 h');
    expect(changeWords({ field: 'dailyReminderCap', projectName: null, from: '3', to: '4' })).toBe('Reminder cap 3 a day → 4 a day');
    expect(changeWords({ field: 'digestTime', projectName: null, from: '09:00', to: '08:30' })).toBe('Daily digest 9:00 → 8:30');
  });

  it('UC-03 A1, A2: a limit that was off and a project target that goes back to the team target', () => {
    expect(changeWords({ field: 'authorOpenMrLimit', projectName: null, from: null, to: '4' })).toBe('Open MRs awaiting review per author, at most off → 4');
    expect(changeWords({ field: 'projectResponseTarget', projectName: 'archive', from: '480', to: null })).toBe('archive: response target 1 working day → the team target');
  });

  it('UC-03 step 2: the preview in words', () => {
    expect(percent(0.71)).toBe('71%');
    expect(remindersSentence(0)).toBe('No reminders would have been sent.');
    expect(remindersSentence(0.2)).toBe('Fewer than 1 reminder a day would have been sent.');
    expect(remindersSentence(1.4)).toBe('About 1 reminder a day would have been sent.');
    expect(remindersSentence(3.6)).toBe('About 4 reminders a day would have been sent.');
    expect(remindersWords(0)).toBe('none');
    expect(remindersWords(3.2)).toBe('about 3');
  });

  it('UC-03: a member reads every value as a row, with the projects that have their own target', () => {
    const rows = valueRows(
      { responseTargetMinutes: 240, escalationBufferMinutes: 120, dailyReminderCap: 3, sparringTicketLimit: 2, sparringHintLines: 400, openReviewLimit: 5, authorOpenMrLimit: null, digestTime: '09:00', preWeekendCheckTime: '14:00', projectResponseTargets: [{ projectId: 'p1', responseTargetMinutes: 360 }] },
      [{ id: 'p1', name: 'archive' }],
    );
    expect(rows[0]).toEqual({ label: 'Response target', value: '4 h of working time' });
    expect(rows.find((r) => r.label.startsWith('Open MRs'))?.value).toBe('No limit');
    expect(rows.at(-1)).toEqual({ label: 'archive: response target', value: '6 h of working time' });
  });
});
