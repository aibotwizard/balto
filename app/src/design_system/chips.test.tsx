import { render, screen } from '@testing-library/react';
import { Avatar, avatarTint, initials } from './Avatar';
import { Chip } from './Chip';
import { ClockChip } from './ClockChip';
import { HolderChip } from './HolderChip';
import { LastSeen, lastSeenAge } from './LastSeen';
import { ReasonLine } from './ReasonLine';

describe('foundations 7.3 Clock chip', () => {
  it('on track: the time left, with a full spoken label', () => {
    const { container } = render(<ClockChip minutesLeft={200} targetMinutes={240} />);
    expect(screen.getByText('3 h 20 min left')).toBeInTheDocument();
    expect(screen.getByText('3 hours 20 minutes of working time left on the response target')).toBeInTheDocument();
    expect(container.firstElementChild).toHaveAttribute('data-state', 'on_track');
  });

  it('half used: when half of the target or less is left', () => {
    const { container } = render(<ClockChip minutesLeft={110} targetMinutes={240} />);
    expect(screen.getByText('1 h 50 min left')).toBeInTheDocument();
    expect(container.firstElementChild).toHaveAttribute('data-state', 'half_used');
  });

  it('without a target it never claims "half used"', () => {
    const { container } = render(<ClockChip minutesLeft={5} />);
    expect(screen.getByText('5 min left')).toBeInTheDocument();
    expect(container.firstElementChild).toHaveAttribute('data-state', 'on_track');
  });

  it('past target: says how far past, never "late"', () => {
    const { container } = render(<ClockChip minutesLeft={-75} targetMinutes={240} />);
    expect(screen.getByText('1 h 15 min past target')).toBeInTheDocument();
    expect(screen.getByText('1 hour 15 minutes of working time past the response target')).toBeInTheDocument();
    expect(container.firstElementChild).toHaveAttribute('data-state', 'past_target');
    expect(container).not.toHaveTextContent(/late|slow/i);
  });

  it('paused: shows the given words in the paused state', () => {
    const { container } = render(<ClockChip minutesLeft={95} paused label="Paused: Ana is back Mon" />);
    expect(screen.getByText('Paused: Ana is back Mon')).toBeInTheDocument();
    expect(container.firstElementChild).toHaveAttribute('data-state', 'paused');
  });

  it('paused without words reads "Paused"', () => {
    render(<ClockChip minutesLeft={null} paused />);
    expect(screen.getByText('Paused')).toBeInTheDocument();
  });

  it('the state named by the API wins over the numbers', () => {
    const { container } = render(<ClockChip minutesLeft={-10} state="held" label="Reminder held: last seen 2 h ago" />);
    expect(screen.getByText('Reminder held: last seen 2 h ago')).toBeInTheDocument();
    expect(container.firstElementChild).toHaveAttribute('data-state', 'held');
  });

  it('no clock: plain text, or nothing', () => {
    const { container, rerender } = render(<ClockChip minutesLeft={null} label="Draft" />);
    expect(screen.getByText('Draft')).toBeInTheDocument();
    expect(container.querySelector('svg')).toBeNull();
    rerender(<ClockChip minutesLeft={null} />);
    expect(container).toBeEmptyDOMElement();
  });

  it('every state has its own icon, so colour is never the only signal', () => {
    const shapes = (['on_track', 'half_used', 'past_target', 'committed', 'paused', 'held'] as const).map((state) => {
      const { container, unmount } = render(<ClockChip minutesLeft={30} state={state} />);
      const html = container.querySelector('svg')?.innerHTML ?? '';
      unmount();
      return html;
    });
    expect(new Set(shapes).size).toBe(6);
  });
});

describe('foundations 7.4 Holder chip', () => {
  it('a person: avatar and first name', () => {
    const { container } = render(<HolderChip holder={{ kind: 'reviewers', names: ['Ana'] }} />);
    expect(screen.getByText('Ana')).toBeInTheDocument();
    expect(container.querySelector('[data-tint]')).toHaveTextContent('A');
  });

  it('several holders: the first and "+1", with the others named for screen readers', () => {
    render(<HolderChip holder={{ kind: 'reviewers', names: ['Ana', 'Ben'] }} />);
    expect(screen.getByText('Ana')).toBeInTheDocument();
    expect(screen.getByText('+1')).toBeInTheDocument();
    expect(screen.getByText('and Ben')).toBeInTheDocument();
  });

  it('the viewer: "You"', () => {
    render(<HolderChip holder={{ kind: 'author', names: ['Teo'] }} you />);
    expect(screen.getByText('You')).toBeInTheDocument();
    expect(screen.queryByText('Teo')).not.toBeInTheDocument();
  });

  it('the fixed holders: Pipeline and Nobody', () => {
    const { container, rerender } = render(<HolderChip holder={{ kind: 'automation', names: [] }} />);
    expect(container).toHaveTextContent('Pipeline');
    rerender(<HolderChip holder={{ kind: 'nobody', names: [] }} />);
    expect(container).toHaveTextContent('Nobody');
    expect(container.firstElementChild).toHaveAttribute('data-holder', 'nobody');
  });

  it('no holder: says so to screen readers', () => {
    render(<HolderChip holder={{ kind: 'none', names: [] }} />);
    expect(screen.getByText('No holder')).toBeInTheDocument();
  });

  it('keeps the tint of the member ID when one is given', () => {
    const { container } = render(<HolderChip holder={{ kind: 'reviewers', names: ['Ana'], ids: ['member-42'] }} />);
    expect(container.querySelector('[data-tint]')).toHaveAttribute('data-tint', String(avatarTint('member-42')));
  });
});

describe('foundations 7.5 Last-seen stamp', () => {
  const now = new Date('2026-11-20T12:00:00Z');
  const ago = (mins: number) => new Date(now.getTime() - mins * 60_000).toISOString();

  it('under 30 minutes: fresh', () => {
    const { container } = render(<LastSeen at={ago(4)} now={now} />);
    expect(screen.getByText('seen 4 min ago')).toBeInTheDocument();
    expect(container.firstElementChild).toHaveAttribute('data-age', 'fresh');
  });

  it('names the browser that saw it', () => {
    render(<LastSeen at={ago(4)} by="Sam" now={now} />);
    expect(screen.getByText("Seen 4 min ago by Sam's browser")).toBeInTheDocument();
  });

  it('UC-26: for an MR entered by hand, names the member who recorded it, not a browser', () => {
    const { container } = render(<LastSeen at={ago(40)} by="Sam" byHand now={now} />);
    expect(screen.getByText('Recorded 40 min ago by Sam')).toBeInTheDocument();
    expect(container.firstElementChild).toHaveAttribute('data-age', 'stale');
  });

  it('from 30 minutes: stale, with its own mark', () => {
    const { container } = render(<LastSeen at={ago(40)} now={now} />);
    expect(screen.getByText('seen 40 min ago')).toBeInTheDocument();
    expect(container.firstElementChild).toHaveAttribute('data-age', 'stale');
    expect(container.querySelector('svg')).not.toBeNull();
  });

  it('hours: "seen 2 h ago"', () => {
    render(<LastSeen at={ago(130)} now={now} />);
    expect(screen.getByText('seen 2 h ago')).toBeInTheDocument();
  });

  it('over 24 hours: old, with the dashed outline', () => {
    const { container } = render(<LastSeen at={ago(60 * 49)} now={now} />);
    expect(screen.getByText('seen 2 days ago')).toBeInTheDocument();
    expect(container.firstElementChild).toHaveAttribute('data-age', 'old');
    const stale = render(<LastSeen at={ago(40)} now={now} />);
    expect(container.firstElementChild?.className).not.toBe(stale.container.firstElementChild?.className);
  });

  it('never observed: says so', () => {
    render(<LastSeen at={null} now={now} />);
    expect(screen.getByText('not seen yet')).toBeInTheDocument();
  });

  it('carries the moment itself for machines', () => {
    const at = ago(40);
    const { container } = render(<LastSeen at={at} now={now} />);
    expect(container.querySelector('time')).toHaveAttribute('datetime', at);
  });

  it('lastSeenAge: the limits', () => {
    expect(lastSeenAge(ago(29), now)).toBe('fresh');
    expect(lastSeenAge(ago(30), now)).toBe('stale');
    expect(lastSeenAge(ago(24 * 60), now)).toBe('stale');
    expect(lastSeenAge(ago(24 * 60 + 1), now)).toBe('old');
    expect(lastSeenAge(null, now)).toBe('never');
  });
});

describe('foundations 10 Avatar', () => {
  it('shows initials and hides them from screen readers, since the name stands beside it', () => {
    const { container } = render(<Avatar name="Ana Ruiz" id="m1" />);
    expect(container.firstElementChild).toHaveTextContent('AR');
    expect(container.firstElementChild).toHaveAttribute('aria-hidden', 'true');
  });

  it('initials: one word, several words, nothing', () => {
    expect(initials('Teo')).toBe('T');
    expect(initials('ana maria ruiz')).toBe('AR');
    expect(initials('  ')).toBe('?');
  });

  it('picks one of five tints, always the same for the same ID', () => {
    const ids = Array.from({ length: 200 }, (_, index) => `member-${index}`);
    const tints = ids.map(avatarTint);
    expect(new Set(tints)).toEqual(new Set([1, 2, 3, 4, 5]));
    expect(ids.map(avatarTint)).toEqual(tints);
    const { container } = render(<Avatar name="Ana" id="member-7" />);
    expect(container.firstElementChild).toHaveAttribute('data-tint', String(avatarTint('member-7')));
  });
});

describe('Chip', () => {
  it('shows its text, and each tone has its own look', () => {
    const classes = (['neutral', 'info', 'ok', 'warn', 'danger'] as const).map((tone) => {
      const { unmount } = render(<Chip tone={tone}>{`Label ${tone}`}</Chip>);
      const name = screen.getByText(`Label ${tone}`).className;
      unmount();
      return name;
    });
    expect(new Set(classes).size).toBe(5);
  });

  it('takes an icon before the text', () => {
    render(<Chip icon={<svg data-testid="icon" />}>Connected</Chip>);
    expect(screen.getByText('Connected')).toContainElement(screen.getByTestId('icon'));
  });
});

describe('foundations 6 Reason line', () => {
  it('shows the sentence from the API, and its icon says nothing to a screen reader', () => {
    const { container } = render(<ReasonLine>Ben: 0 reviews today, 3 this week</ReasonLine>);
    expect(screen.getByText('Ben: 0 reviews today, 3 this week')).toBeInTheDocument();
    expect(container.querySelector('svg')).toHaveAttribute('aria-hidden', 'true');
  });
});
