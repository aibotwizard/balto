/* The app shell (docs/ux/navigation.md, section 3): one navigation, laid out as a bottom
   bar under 600 px, a rail from 600 to 1023 px and a 240 px sidebar from 1024 px, by the
   width of the app content area. The shell shows what it is given and decides nothing. */
import { useState } from 'react';
import type { ReactNode } from 'react';
import { Link, useLocation } from 'react-router-dom';
import {
  Avatar,
  Button,
  IconCalendar,
  IconChevronDown,
  IconPlus,
  IconFlag,
  IconHome,
  IconInsights,
  IconMembers,
  IconMore,
  IconProjects,
  IconSettings,
  IconSignOut,
  IconTeam,
  List,
  ListItem,
  Sheet,
  VisuallyHidden,
  type IconComponent,
} from '../../design_system';
import styles from './AppShell.module.css';

export type ShellMember = {
  id: string;
  firstName: string;
  lastName: string;
  role: 'admin' | 'member';
  /** The member's picture, when they gave one. */
  avatarUrl?: string | null;
};

export type ShellTeam = { teamId: string; teamName: string };

export type AppShellProps = {
  member: ShellMember;
  teamName: string;
  /** The teams of this device, for the team switcher. */
  teams?: readonly ShellTeam[];
  /** The team open in this tab. */
  currentTeamId?: string;
  onSwitchTeam?(teamId: string): void;
  /** Ends this device's access to the open team. A refusal is shown in the sheet. */
  onForgetDevice(): Promise<void>;
  /** How many items need an admin. Shown on Team, and only to admins (navigation 3.3). */
  attentionCount?: number;
  /** One banner, under the top bar (foundations 7.9). */
  banner?: ReactNode;
  /** The member's availability in words, from the API: "Available", "Away until Wed 26 Nov". */
  availability?: string;
  /** Opens the availability sheet: the avatar is one tap from every screen (UC-12 A2). */
  onAvailability?(): void;
  children: ReactNode;
};

type Destination = {
  to: string;
  label: string;
  Icon: IconComponent;
  /** Shown in the bottom bar of a phone. The others are under "More". */
  primary: boolean;
  /** The start of every route under this destination, when its screens do not share the start of `to`. */
  section?: readonly string[];
};

/** A destination stays current on the screens under it: Home on an MR card, Team on the agreement. */
function isCurrent(pathname: string, { to, section }: Destination): boolean {
  return [to, ...(section ?? [])].some((start) => pathname === start || pathname.startsWith(start.endsWith('/') ? start : `${start}/`));
}

/* The destinations built so far, in the order of navigation section 3. Home opens on the review queue,
   and `/mine` is its second view. On a phone the bar holds Home, Plans and Calendar (navigation 3.1); Members
   keeps the fourth place until the Inbox arrives, and the others sit under "More". */
const DESTINATIONS: readonly Destination[] = [
  { to: '/queue', label: 'Home', Icon: IconHome, primary: true, section: ['/mine', '/all', '/mr/'] },
  { to: '/plans', label: 'Plans', Icon: IconFlag, primary: true },
  { to: '/calendar', label: 'Calendar', Icon: IconCalendar, primary: true },
  { to: '/members', label: 'Members', Icon: IconMembers, primary: true },
  { to: '/projects', label: 'Projects', Icon: IconProjects, primary: false },
  { to: '/insights', label: 'Insights', Icon: IconInsights, primary: false },
  { to: '/team/setup', label: 'Team', Icon: IconTeam, primary: false, section: ['/team/'] },
  { to: '/settings', label: 'Settings', Icon: IconSettings, primary: false },
];

export function AppShell({ member, teamName, teams = [], currentTeamId, onSwitchTeam, onForgetDevice, attentionCount = 0, banner, availability, onAvailability, children }: AppShellProps) {
  const [moreOpen, setMoreOpen] = useState(false);
  // One sheet for the teams: the list, or the confirmation to forget this device in its place.
  const [teamSheet, setTeamSheet] = useState<'closed' | 'teams' | 'forget'>('closed');
  const [forgetting, setForgetting] = useState(false);
  const [forgetError, setForgetError] = useState<string>();
  const openTeamSheet = (step: 'teams' | 'forget') => {
    setForgetError(undefined);
    setTeamSheet(step);
  };
  const forget = async () => {
    setForgetting(true);
    setForgetError(undefined);
    try {
      await onForgetDevice();
      setTeamSheet('closed');
    } catch (caught) {
      setForgetError(caught instanceof Error ? caught.message : 'Something went wrong. Try again.');
    } finally {
      setForgetting(false);
    }
  };
  const picture = member.avatarUrl ?? null;
  const fullName = `${member.firstName} ${member.lastName}`.trim();
  const teamCount = member.role === 'admin' && attentionCount > 0 ? attentionCount : 0;
  const secondary = DESTINATIONS.filter((destination) => !destination.primary);
  const { pathname } = useLocation();
  const current = (destination: Destination) => (isCurrent(pathname, destination) ? ({ 'aria-current': 'page' } as const) : {});
  // On a phone the destinations under "More" have no place in the bar: "More" stands for them.
  const underMore = secondary.some((destination) => isCurrent(pathname, destination));

  return (
    <div className={styles.shell}>
      <a className={styles.skip} href="#main">
        Skip to content
      </a>

      <header className={styles.brandBar}>
        <Link to="/queue" className={styles.brand}>
          <img className={styles.logo} src="/balto-logo.svg" alt="" width="28" height="28" />
          <span className={styles.wordmark}>Balto</span>
        </Link>
        <button type="button" className={styles.teamName} aria-haspopup="dialog" onClick={() => openTeamSheet('teams')}>
          <span className={styles.teamLabel}>{teamName}</span>
          <IconChevronDown size={16} />
          <VisuallyHidden>. Your teams</VisuallyHidden>
        </button>
        {onAvailability ? (
          <button type="button" className={styles.me} onClick={onAvailability} aria-haspopup="dialog">
            <Avatar name={fullName} id={member.id} size="md" src={picture} />
            <VisuallyHidden>{`${fullName}${availability ? `, ${availability}` : ''}. Change your availability`}</VisuallyHidden>
          </button>
        ) : (
          <span className={styles.me}>
            <Avatar name={fullName} id={member.id} size="md" src={picture} />
            <VisuallyHidden>Signed in as {fullName}</VisuallyHidden>
          </span>
        )}
      </header>

      <nav className={styles.nav} aria-label="Main">
        <ul className={styles.navList} role="list">
          {DESTINATIONS.map((destination) => {
            const { to, label, Icon, primary } = destination;
            return (
            <li key={to} className={primary ? styles.navPrimary : styles.navSecondary}>
              <Link to={to} className={styles.navItem} {...current(destination)}>
                <Icon size={24} className={styles.navIcon} />
                <span className={styles.navLabel}>{label}</span>
                {to === '/team/setup' && teamCount > 0 && (
                  <span className={styles.count}>
                    {teamCount}
                    <VisuallyHidden> need an admin</VisuallyHidden>
                  </span>
                )}
              </Link>
            </li>
            );
          })}
          <li className={styles.navMore}>
            <button
              type="button"
              className={styles.navItem}
              data-current={underMore || undefined}
              aria-haspopup="dialog"
              aria-expanded={moreOpen}
              onClick={() => setMoreOpen(true)}
            >
              <IconMore size={24} className={styles.navIcon} />
              <span className={styles.navLabel}>More</span>
              {teamCount > 0 && (
                <span className={styles.count}>
                  {teamCount}
                  <VisuallyHidden> need an admin, under Team</VisuallyHidden>
                </span>
              )}
            </button>
          </li>
        </ul>
      </nav>

      <div className={styles.foot}>
        {onAvailability ? (
          <button type="button" className={`${styles.who} ${styles.whoButton}`} onClick={onAvailability} aria-haspopup="dialog">
            <Avatar name={fullName} id={member.id} size="md" src={picture} />
            <span className={styles.whoText}>
              <span className={styles.whoName}>{fullName}</span>
              <span className={styles.whoTeam}>{availability ?? teamName}</span>
            </span>
            <VisuallyHidden>. Change your availability</VisuallyHidden>
          </button>
        ) : (
          <div className={styles.who}>
            <Avatar name={fullName} id={member.id} size="md" src={picture} />
            <span className={styles.whoText}>
              <span className={styles.whoName}>{fullName}</span>
              <span className={styles.whoTeam}>{teamName}</span>
            </span>
          </div>
        )}
        <button type="button" className={styles.footAction} aria-haspopup="dialog" onClick={() => openTeamSheet('teams')}>
          <IconTeam size={20} />
          <span>Your teams</span>
        </button>
      </div>

      <div className={styles.mainColumn}>
        {banner && <div className={styles.banner}>{banner}</div>}
        <main id="main" className={styles.main} tabIndex={-1}>
          {children}
        </main>
      </div>

      <Sheet open={moreOpen} onClose={() => setMoreOpen(false)} title="More">
        <nav aria-label="More">
          <List>
            {secondary.map((destination) => {
              const { to, label, Icon } = destination;
              return (
              <li key={to}>
                <Link to={to} className={styles.moreItem} onClick={() => setMoreOpen(false)} {...current(destination)}>
                  <Icon size={24} />
                  <span className={styles.moreLabel}>{label}</span>
                  {to === '/team/setup' && teamCount > 0 && (
                    <span className={styles.count}>
                      {teamCount}
                      <VisuallyHidden> need an admin</VisuallyHidden>
                    </span>
                  )}
                </Link>
              </li>
              );
            })}
          </List>
        </nav>
        <List>
          <ListItem leading={<Avatar name={fullName} id={member.id} size="md" src={picture} />}>
            <span className={styles.whoText}>
              <span className={styles.whoName}>{fullName}</span>
              <span className={styles.whoTeam}>{teamName}</span>
            </span>
          </ListItem>
          <li>
            <button
              type="button"
              className={styles.moreItem}
              onClick={() => {
                setMoreOpen(false);
                openTeamSheet('teams');
              }}
            >
              <IconTeam size={24} />
              <span className={styles.moreLabel}>Your teams</span>
            </button>
          </li>
        </List>
      </Sheet>

      <Sheet
        open={teamSheet !== 'closed'}
        onClose={() => setTeamSheet('closed')}
        title={teamSheet === 'forget' ? 'Forget this device?' : 'Your teams'}
        {...(teamSheet === 'forget'
          ? {
              footer: (
                <>
                  <Button variant="quiet" onClick={() => setTeamSheet('teams')}>Cancel</Button>
                  <Button variant="danger" busy={forgetting} onClick={() => void forget()}>Forget this device</Button>
                </>
              ),
            }
          : {})}
      >
        {teamSheet === 'forget' ? (
          <>
            <p>This device stops opening {teamName}. You stay in the team, and your other devices keep working.</p>
            <p>To open {teamName} here again, use the team link, or Use on another device in Settings on a device that has it.</p>
            {forgetError && <p role="alert">{forgetError}</p>}
          </>
        ) : (
          <>
            <nav aria-label="Your teams">
              <List>
                {teams.map((team) => (
                  <li key={team.teamId}>
                    <button
                      type="button"
                      className={styles.moreItem}
                      aria-current={team.teamId === currentTeamId ? 'true' : undefined}
                      onClick={() => {
                        setTeamSheet('closed');
                        if (team.teamId !== currentTeamId) onSwitchTeam?.(team.teamId);
                      }}
                    >
                      <IconTeam size={24} />
                      <span className={styles.moreLabel}>{team.teamName}</span>
                      {team.teamId === currentTeamId && <span className={styles.teamCurrent}>Open</span>}
                    </button>
                  </li>
                ))}
                <li>
                  <Link to="/start" className={styles.moreItem} onClick={() => setTeamSheet('closed')}>
                    <IconPlus size={24} />
                    <span className={styles.moreLabel}>Add a team</span>
                  </Link>
                </li>
              </List>
            </nav>
            <List>
              <li>
                <Link to="/settings#leave" className={styles.moreItem} onClick={() => setTeamSheet('closed')}>
                  <IconSettings size={24} />
                  <span className={styles.moreLabel}>Leave team…</span>
                </Link>
              </li>
              <li>
                <button type="button" className={styles.moreItem} onClick={() => openTeamSheet('forget')}>
                  <IconSignOut size={24} />
                  <span className={styles.moreLabel}>Forget this device</span>
                </button>
              </li>
            </List>
          </>
        )}
      </Sheet>
    </div>
  );
}
