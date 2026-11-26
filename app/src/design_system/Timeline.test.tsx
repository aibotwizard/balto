import { render, screen, within } from '@testing-library/react';
import { Timeline, type TimelineInterval } from './Timeline';

const intervals: TimelineInterval[] = [
  { state: 'automated_checks', holderLabel: 'Pipeline', startedAt: '2026-11-20T08:00:00Z', endedAt: '2026-11-20T08:12:00Z', workingMinutes: 12, round: 0 },
  { state: 'needs_reviewer', holderLabel: 'Nobody', startedAt: '2026-11-20T08:12:00Z', endedAt: '2026-11-20T08:16:00Z', workingMinutes: 4, round: 0 },
  { state: 'waiting_for_review', holderLabel: 'Ana', startedAt: '2026-11-20T08:16:00Z', endedAt: '2026-11-20T11:56:00Z', workingMinutes: 220, round: 1 },
  { state: 'with_author', holderLabel: 'Sam', startedAt: '2026-11-20T11:56:00Z', endedAt: '2026-11-20T12:46:00Z', workingMinutes: 50, round: 1 },
  { state: 'waiting_for_review', holderLabel: 'Ana', startedAt: '2026-11-20T12:46:00Z', endedAt: null, workingMinutes: 35, round: 2 },
];

describe('foundations 7.7 Timeline', () => {
  it('has a table with one row per interval, newest first', () => {
    render(<Timeline intervals={intervals} now={new Date('2026-11-20T13:21:00Z')} />);
    const rows = within(screen.getByRole('table')).getAllByRole('row').slice(1);
    expect(rows).toHaveLength(5);
    expect(within(rows[0] as HTMLElement).getByRole('rowheader')).toHaveTextContent('Ana');
    expect(within(rows[4] as HTMLElement).getByRole('rowheader')).toHaveTextContent('Pipeline');
  });

  it('names holder, state, round and working time of each interval', () => {
    render(<Timeline intervals={intervals} />);
    const rows = within(screen.getByRole('table')).getAllByRole('row').slice(1);
    expect(rows[0]).toHaveTextContent('Round 2 · Waiting for review');
    expect(rows[2]).toHaveTextContent('Round 1 · Waiting for review');
    expect(rows[2]).toHaveTextContent('3 h 40 min');
    expect(rows[3]).toHaveTextContent('Nobody');
    expect(rows[3]).toHaveTextContent('Needs reviewer');
    expect(rows[4]).toHaveTextContent('Automated checks');
    expect(rows[4]).not.toHaveTextContent('Round');
  });

  it('marks the open interval "so far"', () => {
    render(<Timeline intervals={intervals} />);
    expect(screen.getByText('35 min so far')).toBeInTheDocument();
    expect(screen.getAllByText(/so far/)).toHaveLength(1);
  });

  it('labels the columns and says that durations are working time', () => {
    render(<Timeline intervals={intervals} />);
    expect(screen.getAllByRole('columnheader').map((cell) => cell.textContent)).toEqual([
      'Holder',
      'State',
      'Working time',
      'From and to',
    ]);
    expect(screen.getByRole('table')).toHaveTextContent('Durations are working time');
  });

  it('draws the bar in time order and hides it from screen readers, who get the table', () => {
    const { container } = render(<Timeline intervals={intervals} />);
    const bar = container.querySelector('[aria-hidden="true"]');
    expect(bar?.children).toHaveLength(5);
    expect(bar?.children[0]).toHaveAttribute('title', 'Pipeline: 12 min');
    expect((bar?.children[2] as HTMLElement).style.flexGrow).toBe('220');
  });

  it('renders nothing without intervals', () => {
    const { container } = render(<Timeline intervals={[]} />);
    expect(container).toBeEmptyDOMElement();
  });
});
