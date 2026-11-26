import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { CalendarGrid, type CalendarGridDay } from './CalendarGrid';

const days: CalendarGridDay[] = [
  { day: '2026-11-24', kind: 'working', dayLabel: 'Tue 24', text: '9:00 to 17:00', spoken: 'Tuesday 24 November, working 9:00 to 17:00' },
  { day: '2026-11-25', kind: 'time_off', dayLabel: 'Wed 25', text: 'Time off', spoken: 'Wednesday 25 November, time off' },
  { day: '2026-11-28', kind: 'not_working', dayLabel: 'Sat 28', text: 'Not a working day', spoken: 'Saturday 28 November, not a working day' },
];

describe('foundations 7.1: calendar grid', () => {
  it('UC-12 step 1: each day is a button with a full spoken label', async () => {
    const chosen: string[] = [];
    render(<CalendarGrid days={days} label="November 2026" onSelect={(day) => chosen.push(day)} />);
    const list = screen.getByRole('list', { name: 'November 2026' });
    expect(within(list).getAllByRole('button').map((b) => b.getAttribute('aria-label'))).toEqual(days.map((d) => d.spoken));
    await userEvent.click(screen.getByRole('button', { name: 'Wednesday 25 November, time off' }));
    expect(chosen).toEqual(['2026-11-25']);
  });

  it('starts the first day in its weekday column, Monday first', () => {
    render(<CalendarGrid days={days} label="November 2026" />);
    const first = screen.getAllByRole('listitem')[0];
    expect(first?.style.gridColumnStart).toBe('2');
  });

  it('without a handler the days are not buttons', () => {
    render(<CalendarGrid days={days} label="November 2026" />);
    expect(screen.queryAllByRole('button')).toHaveLength(0);
    expect(screen.getByRole('img', { name: 'Wednesday 25 November, time off' })).toBeInTheDocument();
  });

  it('marks the selected day as pressed', () => {
    render(<CalendarGrid days={[{ ...days[0]!, selected: true }]} label="November 2026" onSelect={() => undefined} />);
    expect(screen.getByRole('button')).toHaveAttribute('aria-pressed', 'true');
  });
});
