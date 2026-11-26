import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { AppShell, AuthLayout, type AppShellProps } from './index';
import shellCss from './AppShell.module.css?raw';

const member = { id: 'm1', firstName: 'Teo', lastName: 'Marin', role: 'member' } as const;
const admin = { ...member, role: 'admin' } as const;

function renderShell(at: string, props: Partial<AppShellProps> = {}) {
  const onForgetDevice = vi.fn(() => Promise.resolve());
  const onSwitchTeam = vi.fn();
  const teams = [{ teamId: 't1', teamName: 'Payments' }, { teamId: 't2', teamName: 'Search' }];
  const view = render(
    <MemoryRouter initialEntries={[at]}>
      <AppShell member={member} teamName="Payments" teams={teams} currentTeamId="t1" onSwitchTeam={onSwitchTeam} onForgetDevice={onForgetDevice} {...props}>
        <Routes>
          <Route path="/start" element={<h1>Start</h1>} />
          <Route path="/settings" element={<h1>Settings</h1>} />
          <Route path="/mine" element={<h1>Home</h1>} />
          <Route path="/members" element={<h1>Members</h1>} />
          <Route path="/team/setup" element={<h1>Team setup</h1>} />
          <Route path="*" element={<h1>Other</h1>} />
        </Routes>
      </AppShell>
    </MemoryRouter>,
  );
  return { ...view, onForgetDevice, onSwitchTeam };
}

/* jsdom applies the stylesheet but does not evaluate container queries, so these tests see
   the Compact layout: the phone. `hidden: true` reaches what Compact hides and the rail
   and the sidebar show. */
const all = { hidden: true } as const;

describe('navigation 3: app shell', () => {
  it('lists the destinations built so far as router links in one main navigation', () => {
    renderShell('/mine');
    const nav = screen.getByRole('navigation', { name: 'Main' });
    const links = within(nav).getAllByRole('link', all);
    expect(links.map((link) => [link.textContent, link.getAttribute('href')])).toEqual([
      ['Home', '/queue'],
      ['Plans', '/plans'],
      ['Calendar', '/calendar'],
      ['Members', '/members'],
      ['Projects', '/projects'],
      ['Insights', '/insights'],
      ['Team', '/team/setup'],
      ['Settings', '/settings'],
    ]);
  });

  it('marks the current destination with aria-current, and only that one', () => {
    renderShell('/members');
    const nav = screen.getByRole('navigation', { name: 'Main' });
    expect(within(nav).getByRole('link', { name: 'Members' })).toHaveAttribute('aria-current', 'page');
    const current = within(nav).getAllByRole('link').filter((link) => link.hasAttribute('aria-current'));
    expect(current).toHaveLength(1);
  });

  it('keeps a destination current on the screens under it', () => {
    renderShell('/members/42');
    expect(within(screen.getByRole('navigation', { name: 'Main' })).getByRole('link', { name: 'Members' })).toHaveAttribute(
      'aria-current',
      'page',
    );
  });

  it('keeps Home current on an MR card and Team on every Team screen, and marks "More" on a phone for what is under it', () => {
    renderShell('/mr/abc');
    const nav = screen.getByRole('navigation', { name: 'Main' });
    expect(within(nav).getByRole('link', { name: 'Home' })).toHaveAttribute('aria-current', 'page');
    expect(within(nav).getByRole('button', { name: 'More' })).not.toHaveAttribute('data-current');
  });

  it('keeps Team current on the working agreement', () => {
    renderShell('/team/agreement');
    const nav = screen.getByRole('navigation', { name: 'Main' });
    // Compact hides Team in the bar: it sits under "More", which is marked instead.
    expect(within(nav).getByRole('link', { name: 'Team', ...all })).toHaveAttribute('aria-current', 'page');
    expect(within(nav).getByRole('button', { name: 'More' })).toHaveAttribute('data-current', 'true');
    expect(within(nav).getAllByRole('link', all).filter((link) => link.hasAttribute('aria-current'))).toHaveLength(1);
  });

  it('moves between destinations without a page load', async () => {
    renderShell('/mine');
    const nav = screen.getByRole('navigation', { name: 'Main' });
    expect(within(nav).getByRole('link', { name: 'Home' })).toHaveAttribute('aria-current', 'page');
    await userEvent.click(within(nav).getByRole('link', { name: 'Members' }));
    expect(screen.getByRole('heading', { level: 1, name: 'Members' })).toBeInTheDocument();
    expect(within(nav).getByRole('link', { name: 'Members' })).toHaveAttribute('aria-current', 'page');
    expect(within(nav).getByRole('link', { name: 'Home' })).not.toHaveAttribute('aria-current');
  });

  it('has a skip link to the main landmark, which holds the screen', () => {
    renderShell('/mine');
    const skip = screen.getByRole('link', { name: 'Skip to content' });
    expect(skip).toHaveAttribute('href', '#main');
    const main = screen.getByRole('main');
    expect(main).toHaveAttribute('id', 'main');
    expect(within(main).getByRole('heading', { level: 1, name: 'Home' })).toBeInTheDocument();
    expect(skip.compareDocumentPosition(screen.getByRole('navigation', { name: 'Main' }))).toBe(
      Node.DOCUMENT_POSITION_FOLLOWING,
    );
  });

  it('shows the logo with the wordmark, the team and the member', () => {
    const { container } = renderShell('/mine');
    expect(container.querySelector('img[src="/balto-logo.svg"]')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Balto' })).toHaveAttribute('href', '/queue');
    expect(screen.getAllByText('Payments').length).toBeGreaterThan(0);
    expect(screen.getAllByText('Teo Marin').length).toBeGreaterThan(0);
  });

  it('the team name opens the team switcher, which opens another team of the device', async () => {
    const { onSwitchTeam } = renderShell('/mine');
    await userEvent.click(screen.getByRole('button', { name: /Payments\. Your teams/ }));
    const list = screen.getByRole('navigation', { name: 'Your teams' });
    expect(within(list).getByRole('button', { name: /Payments/ })).toHaveAttribute('aria-current', 'true');
    await userEvent.click(within(list).getByRole('button', { name: 'Search' }));
    expect(onSwitchTeam).toHaveBeenCalledWith('t2');
    expect(screen.queryByRole('navigation', { name: 'Your teams' })).not.toBeInTheDocument();
  });

  it('"Add a team" goes to the start, and "Leave team…" to Settings', async () => {
    renderShell('/mine');
    await userEvent.click(screen.getByRole('button', { name: /Payments\. Your teams/ }));
    await userEvent.click(screen.getByRole('link', { name: 'Add a team' }));
    expect(screen.getByRole('heading', { level: 1, name: 'Start' })).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: /Payments\. Your teams/ }));
    await userEvent.click(screen.getByRole('link', { name: 'Leave team…' }));
    expect(screen.getByRole('heading', { level: 1, name: 'Settings' })).toBeInTheDocument();
  });

  it('"Forget this device" asks first, in the sheet, and only then calls back', async () => {
    const { onForgetDevice } = renderShell('/mine');
    await userEvent.click(screen.getByRole('button', { name: 'Your teams', hidden: true }));
    await userEvent.click(screen.getByRole('button', { name: 'Forget this device' }));
    expect(screen.getByRole('heading', { name: 'Forget this device?' })).toBeInTheDocument();
    expect(onForgetDevice).not.toHaveBeenCalled();
    await userEvent.click(screen.getByRole('button', { name: 'Forget this device' }));
    expect(onForgetDevice).toHaveBeenCalledTimes(1);
  });

  it('a refusal to forget the device is said in the sheet', async () => {
    renderShell('/mine', { onForgetDevice: () => Promise.reject(new Error('You are offline, or Balto cannot be reached. Try again in a moment.')) });
    await userEvent.click(screen.getByRole('button', { name: 'Your teams', hidden: true }));
    await userEvent.click(screen.getByRole('button', { name: 'Forget this device' }));
    await userEvent.click(screen.getByRole('button', { name: 'Forget this device' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('You are offline');
  });

  it('reaches the teams from the "More" sheet on a phone', async () => {
    renderShell('/mine');
    await userEvent.click(screen.getByRole('button', { name: 'More' }));
    await userEvent.click(screen.getByRole('button', { name: 'Your teams' }));
    expect(screen.getByRole('navigation', { name: 'Your teams' })).toBeInTheDocument();
    expect(screen.queryByRole('navigation', { name: 'More' })).not.toBeInTheDocument();
  });

  it("shows the member's picture where the avatar is, when they gave one", () => {
    const { container } = renderShell('/mine', { member: { ...member, avatarUrl: '/avatars/a1' } });
    expect(container.querySelector('img[src="/avatars/a1"]')).toBeInTheDocument();
  });

  it('renders the banner above the screen, outside the main landmark', () => {
    renderShell('/mine', { banner: <div role="status">Offline. Showing what Balto knew at 10:42.</div> });
    const banner = screen.getByRole('status');
    const main = screen.getByRole('main');
    expect(main).not.toContainElement(banner);
    expect(banner.compareDocumentPosition(main)).toBe(Node.DOCUMENT_POSITION_FOLLOWING);
  });

  it('shows the count of items that need an admin on Team, to admins only', () => {
    const asAdmin = renderShell('/mine', { member: admin, attentionCount: 2 });
    const nav = screen.getByRole('navigation', { name: 'Main' });
    expect(within(nav).getByRole('link', { name: /Team/, hidden: true })).toHaveTextContent('2 need an admin');
    // On a phone Team is under "More", so the count shows there.
    expect(within(nav).getByRole('button', { name: /More/ })).toHaveTextContent('2 need an admin, under Team');
    asAdmin.unmount();

    renderShell('/mine', { attentionCount: 2 });
    const memberNav = screen.getByRole('navigation', { name: 'Main' });
    expect(within(memberNav).getByRole('link', { name: /Team/, hidden: true })).toHaveTextContent(/^Team$/);
    expect(within(memberNav).getByRole('button', { name: /More/ })).toHaveTextContent(/^More$/);
  });

  it('shows no count when nothing needs an admin', () => {
    renderShell('/mine', { member: admin, attentionCount: 0 });
    const nav = screen.getByRole('navigation', { name: 'Main' });
    expect(within(nav).getByRole('link', { name: /Team/, hidden: true })).toHaveTextContent(/^Team$/);
  });

  it('"More" opens a sheet with the destinations that do not fit a phone, and the teams', async () => {
    const { onForgetDevice } = renderShell('/mine');
    const more = screen.getByRole('button', { name: 'More' });
    expect(more).toHaveAttribute('aria-expanded', 'false');
    await userEvent.click(more);
    expect(more).toHaveAttribute('aria-expanded', 'true');

    const moreNav = screen.getByRole('navigation', { name: 'More' });
    expect(within(moreNav).getAllByRole('link').map((link) => link.getAttribute('href'))).toEqual(['/projects', '/insights', '/team/setup', '/settings']);

    await userEvent.click(within(moreNav).getByRole('link', { name: 'Team' }));
    expect(screen.getByRole('heading', { level: 1, name: 'Team setup' })).toBeInTheDocument();
    expect(screen.queryByRole('navigation', { name: 'More' })).not.toBeInTheDocument();
    expect(onForgetDevice).not.toHaveBeenCalled();
  });

  it('the bottom bar of a phone holds at most five entries: four destinations and "More"', () => {
    renderShell('/mine');
    const nav = screen.getByRole('navigation', { name: 'Main' });
    // Navigation 3.1: Home, Plans and Calendar lead the bar; Members holds the fourth place until the Inbox arrives.
    expect(within(nav).getAllByRole('link').map((link) => link.textContent)).toEqual(['Home', 'Plans', 'Calendar', 'Members']);
    expect(within(nav).getAllByRole('button').map((button) => button.textContent)).toEqual(['More']);
    expect(within(nav).getAllByRole('listitem')).toHaveLength(5);
    // From Medium on, the rail and the sidebar show every destination and "More" goes.
    expect(shellCss).toMatch(/@container app \(min-width: 600px\)[\s\S]*\.navSecondary\s*\{\s*display:\s*block;\s*\}/);
    expect(shellCss).toMatch(/@container app \(min-width: 600px\)[\s\S]*\.navMore\s*\{\s*display:\s*none;\s*\}/);
  });

  it('T0.15 AC1: bottom bar under 600 px, rail to 1023 px, sidebar from 1024 px, by the content area', () => {
    expect(shellCss).toContain('@container app (min-width: 600px)');
    expect(shellCss).toContain('@container app (min-width: 1024px)');
    expect(shellCss).toMatch(/grid-template-columns:\s*var\(--width-rail\)/);
    expect(shellCss).toMatch(/grid-template-columns:\s*var\(--width-sidebar\)/);
    // The fallback for a browser without container queries.
    expect(shellCss).toMatch(/@supports not \(container-type: inline-size\)\s*\{\s*@media \(min-width: 600px\)/);
    expect(shellCss).toContain('env(safe-area-inset-bottom)');
  });
});

describe('screens-access: auth layout', () => {
  it('shows the logo, one h1, the subtitle, the content in the main landmark, and the footer', () => {
    const { container } = render(
      <AuthLayout title="Join Platform" subtitle="Give the name your teammates know you by." footer={<a href="/create-team">Create a team</a>}>
        <form aria-label="Join">
          <button>Join the team</button>
        </form>
      </AuthLayout>,
    );
    const main = screen.getByRole('main');
    expect(main).toHaveAttribute('id', 'main');
    expect(within(main).getByRole('heading', { level: 1, name: 'Join Platform' })).toBeInTheDocument();
    expect(screen.getAllByRole('heading')).toHaveLength(1);
    expect(screen.getByText('Give the name your teammates know you by.')).toBeInTheDocument();
    expect(within(main).getByRole('button', { name: 'Join the team' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Create a team' })).toBeInTheDocument();
    expect(container.querySelector('img[src="/balto-logo.svg"]')).toBeInTheDocument();
    expect(screen.getByText('Balto')).toBeInTheDocument();
    expect(screen.queryByRole('navigation')).not.toBeInTheDocument();
  });

  it('UC-12 A2: the avatar opens the availability sheet from any screen, and names the availability', async () => {
    const onAvailability = vi.fn();
    renderShell('/members', { onAvailability, availability: 'Away until Wed 26 Nov' });
    const avatar = screen.getAllByRole('button', { name: /Away until Wed 26 Nov\. Change your availability/, hidden: true })[0]!;
    await userEvent.click(avatar);
    expect(onAvailability).toHaveBeenCalledTimes(1);
  });
});
