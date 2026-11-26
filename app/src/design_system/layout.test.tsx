import { render, screen, within } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import userEvent from '@testing-library/user-event';
import { Banner } from './Banner';
import { Card, CardHeader, EmptyState, Inline, List, ListItem, PageHeader, Skeleton, Stack, StatTile } from './layout';
import { Spinner } from './Spinner';
import { Tabs } from './Tabs';

describe('foundations 7.9 Banner', () => {
  it('announces its text politely and offers its action', async () => {
    const onRetry = vi.fn();
    render(
      <Banner tone="info" action={<button onClick={onRetry}>Retry</button>}>
        Offline. Showing what Balto knew at 10:42.
      </Banner>,
    );
    const banner = screen.getByRole('status');
    expect(banner).toHaveTextContent('Offline. Showing what Balto knew at 10:42.');
    await userEvent.click(within(banner).getByRole('button', { name: 'Retry' }));
    expect(onRetry).toHaveBeenCalledTimes(1);
  });

  it('danger is announced at once and shows its title', () => {
    render(
      <Banner tone="danger" title="The extension cannot read GitLab 18.6">
        Some data is old.
      </Banner>,
    );
    const banner = screen.getByRole('alert');
    expect(banner).toHaveTextContent('The extension cannot read GitLab 18.6');
    expect(banner).toHaveTextContent('Some data is old.');
  });

  it('each tone has its own icon and look, so colour is never the only signal', () => {
    const seen = (['info', 'warn', 'danger', 'ok'] as const).map((tone) => {
      const { container, unmount } = render(<Banner tone={tone}>Text</Banner>);
      const result = [container.firstElementChild?.className, container.querySelector('svg path')?.getAttribute('d')];
      unmount();
      return result;
    });
    expect(new Set(seen.map(([className]) => className)).size).toBe(4);
    expect(new Set(seen.map(([, path]) => path)).size).toBe(4);
  });
});

describe('Tabs', () => {
  const tabs = [
    { to: '/insights', label: 'Team', count: 12 },
    { to: '/insights/me', label: 'Mine' },
  ];

  it('renders router links and marks the current one', () => {
    render(
      <MemoryRouter initialEntries={['/insights/me']}>
        <Tabs tabs={tabs} label="Insights" />
      </MemoryRouter>,
    );
    const nav = screen.getByRole('navigation', { name: 'Insights' });
    const team = within(nav).getByRole('link', { name: /Team/ });
    const mine = within(nav).getByRole('link', { name: 'Mine' });
    expect(team).toHaveAttribute('href', '/insights');
    expect(team).toHaveTextContent('12');
    expect(mine).toHaveAttribute('aria-current', 'page');
    expect(team).not.toHaveAttribute('aria-current');
  });

  it('follows the address when a tab is chosen', async () => {
    render(
      <MemoryRouter initialEntries={['/insights']}>
        <Tabs tabs={tabs} />
        <Routes>
          <Route path="/insights" element={<p>Team view</p>} />
          <Route path="/insights/me" element={<p>My view</p>} />
        </Routes>
      </MemoryRouter>,
    );
    expect(screen.getByRole('link', { name: /Team/ })).toHaveAttribute('aria-current', 'page');
    await userEvent.click(screen.getByRole('link', { name: 'Mine' }));
    expect(screen.getByText('My view')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Mine' })).toHaveAttribute('aria-current', 'page');
    expect(screen.getByRole('link', { name: /Team/ })).not.toHaveAttribute('aria-current');
  });

  it('can match the addresses under a tab', () => {
    render(
      <MemoryRouter initialEntries={['/members/7']}>
        <Tabs tabs={[{ to: '/members', label: 'Members', end: false }]} />
      </MemoryRouter>,
    );
    expect(screen.getByRole('link', { name: 'Members' })).toHaveAttribute('aria-current', 'page');
  });
});

describe('layout helpers', () => {
  it('PageHeader: one h1, a subtitle, a Back link and actions', () => {
    render(
      <MemoryRouter>
        <PageHeader title="payments-api" subtitle="6 members" back="/projects" actions={<button>Edit</button>} />
      </MemoryRouter>,
    );
    expect(screen.getByRole('heading', { level: 1, name: 'payments-api' })).toBeInTheDocument();
    expect(screen.getByText('6 members')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Back' })).toHaveAttribute('href', '/projects');
    expect(screen.getByRole('button', { name: 'Edit' })).toBeInTheDocument();
  });

  it('PageHeader: no Back link unless asked', () => {
    render(
      <MemoryRouter>
        <PageHeader title="Projects" />
      </MemoryRouter>,
    );
    expect(screen.queryByRole('link')).not.toBeInTheDocument();
  });

  it('Card and CardHeader: a titled section with an action', () => {
    render(
      <Card aria-label="Working hours">
        <CardHeader title="Working hours" action={<button>Edit</button>} />
        <p>Monday to Friday</p>
      </Card>,
    );
    const card = screen.getByRole('region', { name: 'Working hours' });
    expect(within(card).getByRole('heading', { level: 2, name: 'Working hours' })).toBeInTheDocument();
    expect(within(card).getByRole('button', { name: 'Edit' })).toBeInTheDocument();
  });

  it('List and ListItem: a list of rows, a row with `to` being a link', () => {
    render(
      <MemoryRouter>
        <List aria-label="Projects">
          <ListItem to="/projects/1" trailing="6 members">
            payments-api
          </ListItem>
          <ListItem leading={<span>L</span>}>payments-web</ListItem>
        </List>
      </MemoryRouter>,
    );
    const list = screen.getByRole('list', { name: 'Projects' });
    expect(within(list).getAllByRole('listitem')).toHaveLength(2);
    const link = within(list).getByRole('link', { name: /payments-api/ });
    expect(link).toHaveAttribute('href', '/projects/1');
    expect(link).toHaveTextContent('6 members');
    expect(within(list).getAllByRole('link')).toHaveLength(1);
  });

  it('EmptyState: one sentence and one action', () => {
    render(
      <EmptyState title="Nothing is waiting on you" action={<button>Open the team's list</button>}>
        New reviews appear here.
      </EmptyState>,
    );
    expect(screen.getByText('Nothing is waiting on you')).toBeInTheDocument();
    expect(screen.getByText('New reviews appear here.')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: "Open the team's list" })).toBeInTheDocument();
  });

  it('Skeleton: says "Loading" and draws the asked number of lines', () => {
    const { container } = render(<Skeleton lines={4} />);
    expect(screen.getByRole('status')).toHaveTextContent('Loading');
    expect(container.querySelectorAll('[aria-hidden="true"]')).toHaveLength(4);
  });

  it('Spinner: has a text alternative', () => {
    render(<Spinner label="Loading the team" />);
    expect(screen.getByRole('img', { name: 'Loading the team' })).toBeInTheDocument();
  });

  it('StatTile: label, value and sub line', () => {
    render(<StatTile label="Open MRs" value="14" sub="in 3 projects" />);
    expect(screen.getByText('Open MRs')).toBeInTheDocument();
    expect(screen.getByText('14')).toBeInTheDocument();
    expect(screen.getByText('in 3 projects')).toBeInTheDocument();
  });

  it('Stack and Inline: space their children by the scale', () => {
    render(
      <>
        <Stack gap={6} data-testid="stack">
          <span>a</span>
        </Stack>
        <Inline gap={3} justify="between" data-testid="inline">
          <span>b</span>
        </Inline>
      </>,
    );
    expect(screen.getByTestId('stack').style.gap).toBe('var(--space-6)');
    expect(screen.getByTestId('inline').style.gap).toBe('var(--space-3)');
    expect(screen.getByTestId('inline').style.justifyContent).toBe('space-between');
  });
});
