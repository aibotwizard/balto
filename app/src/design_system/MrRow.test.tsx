import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { List } from './layout';
import { MrRow, type MrRowProps } from './MrRow';

const now = new Date('2026-11-20T12:00:00Z');
const ago = (mins: number) => new Date(now.getTime() - mins * 60_000).toISOString();

const base: MrRowProps = {
  to: '/mr/131',
  title: 'Retry failed webhooks',
  reference: '!131',
  project: 'payments-api',
  author: 'Sam',
  holder: { kind: 'reviewers', names: ['Ana'] },
  heldMinutes: 130,
  lastSeenAt: ago(5),
  pipeline: 'success',
  changedLines: 96,
  now,
};

function renderRow(props: Partial<MrRowProps> = {}) {
  return render(
    <MemoryRouter>
      <List>
        <MrRow {...base} {...props} />
      </List>
    </MemoryRouter>,
  );
}

describe('foundations 7.2 MR row', () => {
  it('is a list item whose link opens the MR card and is named by reference and title', () => {
    renderRow();
    const row = screen.getByRole('listitem');
    const link = within(row).getByRole('link', { name: /^Merge request\s*!131\s+Retry failed webhooks$/ });
    expect(link).toHaveAttribute('href', '/mr/131');
  });

  it('shows the holder first among the facts, with the time held in working time', () => {
    renderRow();
    const row = screen.getByRole('listitem');
    expect(within(row).getByText('Ana')).toBeInTheDocument();
    expect(within(row).getByText(/held 2 h 10 min/)).toHaveTextContent('held 2 h 10 min of working time');
  });

  it('shows author, project, ticket and size in the meta line', () => {
    renderRow({ jiraKey: 'PAY-123' });
    for (const text of ['Sam', 'payments-api', 'PAY-123', '96 lines']) {
      expect(screen.getByText(text)).toBeInTheDocument();
    }
  });

  it('leaves out what it was not given', () => {
    renderRow({ jiraKey: null, changedLines: null, heldMinutes: null });
    expect(screen.queryByText(/lines/)).not.toBeInTheDocument();
    expect(screen.queryByText(/held/)).not.toBeInTheDocument();
  });

  it.each([
    ['success', 'pipeline passed'],
    ['running', 'pipeline running'],
    ['failed', 'pipeline failed'],
  ] as const)('pipeline %s reads "%s"', (pipeline, text) => {
    renderRow({ pipeline });
    expect(screen.getByText(text)).toBeInTheDocument();
  });

  it('pipeline none shows no pipeline text', () => {
    renderRow({ pipeline: 'none' });
    expect(screen.queryByText(/pipeline/)).not.toBeInTheDocument();
  });

  it('shows the flags Draft and Agent as text', () => {
    renderRow({ draft: true, agentAuthored: true });
    expect(screen.getByText('Draft')).toBeInTheDocument();
    expect(screen.getByText('Agent')).toBeInTheDocument();
  });

  it('shows no stamp while the data is under 30 minutes old', () => {
    renderRow({ lastSeenAt: ago(5) });
    expect(screen.queryByText(/seen/)).not.toBeInTheDocument();
  });

  it('shows the last-seen stamp once the data is 30 minutes old', () => {
    renderRow({ lastSeenAt: ago(40) });
    expect(screen.getByText('seen 40 min ago')).toBeInTheDocument();
  });

  it('says so when the MR was never observed', () => {
    renderRow({ lastSeenAt: null });
    expect(screen.getByText('not seen yet')).toBeInTheDocument();
  });

  it('shows "Nobody" as the holder of an MR that needs a reviewer', () => {
    renderRow({ holder: { kind: 'nobody', names: [] }, status: 'Needs reviewer' });
    expect(screen.getByText('Nobody')).toBeInTheDocument();
    expect(screen.getByText('Needs reviewer')).toBeInTheDocument();
  });

  it('shows "You" when the viewer holds it', () => {
    renderRow({ holder: { kind: 'author', names: ['Teo'] }, you: true });
    expect(screen.getByText('You')).toBeInTheDocument();
  });

  it('keeps the trailing action outside the link, so pressing it does not open the card', async () => {
    const onClick = vi.fn();
    renderRow({ trailing: <button onClick={onClick}>Take it</button> });
    const button = screen.getByRole('button', { name: 'Take it' });
    expect(screen.getByRole('link')).not.toContainElement(button);
    await userEvent.click(button);
    expect(onClick).toHaveBeenCalledTimes(1);
  });
});
