// Start: the teams this device is in, creating a team, and opening a team link that was pasted.
// Balto has no sign-in: a team link lets a person in, and the device keeps their member token.
import { useState, type FormEvent } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { Avatar, Banner, Button, ButtonLink, Form, IconChevron, Stack, TextField } from '../../design_system';
import { ExtensionDownload } from '../ExtensionDownload';
import { useSession } from '../session';
import { AccessLayout } from './AccessLayout';
import styles from './Start.module.css';
import { linkPath, parseTeamLink } from './links';

/** Where the person wanted to go before they had a team open: only a path of this app. */
export function returnPath(state: unknown): string | undefined {
  const from = (state as { from?: unknown } | null)?.from;
  return typeof from === 'string' && from.startsWith('/') && !from.startsWith('//') && !from.startsWith('/start') ? from : undefined;
}

export function Start() {
  const { state, teams, switchTeam } = useSession();
  const navigate = useNavigate();
  const location = useLocation();
  const [link, setLink] = useState('');
  const [linkError, setLinkError] = useState<string>();
  const notice = state.status === 'signed_out' ? state.notice : undefined;
  const current = state.status === 'ready' ? state.session.team.id : undefined;
  const from = returnPath(location.state);

  const open = (teamId: string) => {
    if (teamId !== current) void switchTeam(teamId);
    navigate(from ?? '/queue');
  };

  const openLink = (event: FormEvent) => {
    event.preventDefault();
    if (link.trim() === '') {
      setLinkError('Paste the team link a teammate shared with you');
      return;
    }
    const parsed = parseTeamLink(link, window.location.origin);
    if ('problem' in parsed) {
      setLinkError(
        parsed.problem === 'other_address'
          ? 'This link is for Balto at another address. Open it in your browser instead.'
          : `This is not a team link. A team link looks like ${window.location.origin}/join/…#…`,
      );
      return;
    }
    navigate(linkPath(parsed));
  };

  return (
    <AccessLayout
      title={teams.length > 0 ? 'Your teams' : 'Welcome to Balto'}
      subtitle={teams.length > 0 ? undefined : 'Join your team with the link a teammate shared, or create a team.'}
      footer={<ExtensionDownload />}
    >
      <Stack gap={6}>
        {notice && <Banner tone="info">{notice}</Banner>}
        {teams.length > 0 && (
          <section aria-labelledby="start-teams">
            <Stack gap={2}>
              <h2 id="start-teams" className={styles.heading}>Your teams on this device</h2>
              <ul className={styles.teams} role="list">
                {teams.map((team) => (
                  <li key={team.teamId}>
                    <button type="button" className={styles.team} onClick={() => open(team.teamId)}>
                      <Avatar name={`${team.firstName} ${team.lastName}`} id={team.memberId} size="md" src={team.avatarUrl} />
                      <span className={styles.teamText}>
                        <span className={styles.teamName}>{team.teamName}</span>
                        <span className={styles.teamWho}>
                          {team.firstName} {team.lastName}
                          {team.teamId === current ? ' · open' : ''}
                        </span>
                      </span>
                      <IconChevron size={20} />
                    </button>
                  </li>
                ))}
              </ul>
            </Stack>
          </section>
        )}
        <section aria-labelledby="start-link">
          <Form onSubmit={openLink}>
            <Stack gap={3}>
              <h2 id="start-link" className={styles.heading}>Join a team</h2>
              <TextField
                label="Team link"
                name="teamLink"
                inputMode="url"
                autoComplete="off"
                value={link}
                onChange={(e) => {
                  setLink(e.target.value);
                  setLinkError(undefined);
                }}
                hint="Paste the link a teammate shared in your team's chat, or a link from Use on another device."
                {...(linkError ? { error: linkError } : {})}
              />
              <Button type="submit" variant="primary" fullWidth>Open the link</Button>
            </Stack>
          </Form>
        </section>
        <section aria-labelledby="start-create">
          <Stack gap={3}>
            <h2 id="start-create" className={styles.heading}>New to Balto?</h2>
            <p>Create a team for the people who review each other&apos;s work, then share its link.</p>
            <ButtonLink to="/create-team" variant="secondary" fullWidth>Create a team</ButtonLink>
          </Stack>
        </section>
        {state.status === 'ready' && (
          <p>
            <Link to="/queue">Back to {state.session.team.name}</Link>
          </p>
        )}
      </Stack>
    </AccessLayout>
  );
}
