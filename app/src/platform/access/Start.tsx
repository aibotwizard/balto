// Start: the teams this device is in, or, on a device without one, what Balto is and how to begin.
// Balto has no sign-in: a team link lets a person in, and the device keeps their member token.
// Opening a team link is enough, so the field to paste one (UC-27 A3) waits behind a button. It is
// open from the start in the installed app, where a link opened from chat lands in the browser
// instead (docs/ux/notifications.md, 3.4).
import { useId, useState, type FormEvent } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { Avatar, Banner, Button, ButtonLink, Form, IconCheck, IconChevron, Stack, TextField } from '../../design_system';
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

/** Balto runs as the installed app (Home Screen), where opening a link from chat does not reach it. */
function installedApp(): boolean {
  const standalone = typeof window.matchMedia === 'function' && window.matchMedia('(display-mode: standalone)').matches;
  return standalone || (navigator as { standalone?: boolean }).standalone === true;
}

/** UC-27 A3: a join link or a device link pasted instead of opened. */
function PasteLink() {
  const navigate = useNavigate();
  const [open, setOpen] = useState(installedApp);
  const [link, setLink] = useState('');
  const [linkError, setLinkError] = useState<string>();
  const formId = useId();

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
    <div className={styles.paste}>
      <p className={styles.pasteLead}>
        Got a link from a teammate? Just open it: it takes you straight into the team.{' '}
        <button type="button" className={styles.textButton} aria-expanded={open} aria-controls={formId} onClick={() => setOpen((v) => !v)}>
          Paste a team link
        </button>
      </p>
      {open && (
        <div id={formId}>
          <Form onSubmit={openLink}>
            <Stack gap={3}>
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
                hint="For a link that opened in another browser, or a link from Use on another device."
                {...(linkError ? { error: linkError } : {})}
              />
              <Button type="submit" variant="secondary" fullWidth>Open the link</Button>
            </Stack>
          </Form>
        </div>
      )}
    </div>
  );
}

const STEPS = [
  { title: 'Create your team', text: 'Name it and type your name. There is no account to make and no password to keep.' },
  { title: 'Share its link', text: 'Post the link in your team\'s chat. Whoever opens it types their name and is in.' },
  { title: 'Add the extension', text: 'It reads the merge requests you open in GitLab and keeps Balto up to date.' },
];

const EXTENSION_POINTS = [
  'See whose move it is right on the merge request\'s page in GitLab.',
  'Take a review, or answer one, without leaving GitLab.',
  'Set the reviewer in GitLab with one click.',
  'Reads titles, people and states only. Never code, diffs or comments.',
];

/** UC-23 A6, told as a reason to install it: what the extension adds, then how to get it. */
function ExtensionPitch() {
  const origin = window.location.origin;
  return (
    <section aria-labelledby="start-extension" className={styles.pitch}>
      <div className={styles.pitchHead}>
        <p className={styles.eyebrow}>Chrome extension</p>
        <h2 id="start-extension" className={styles.sectionTitle}>Balto in GitLab, with the Chrome extension</h2>
        <p className={styles.sectionLead}>Your team keeps reviewing in GitLab. The extension brings Balto onto the page, and is what keeps Balto&apos;s picture of your merge requests fresh.</p>
      </div>
      <ul className={styles.points} role="list">
        {EXTENSION_POINTS.map((point) => (
          <li key={point}>
            <span className={styles.check} aria-hidden="true"><IconCheck size={16} /></span>
            {point}
          </li>
        ))}
        <li className={styles.ownServer}>
          <span className={styles.check} aria-hidden="true"><IconCheck size={16} /></span>
          <span>
            Works with your own Balto: in its popup, type this server&apos;s address, <code className={styles.address}>{origin}</code>
          </span>
        </li>
      </ul>
      <ExtensionDownload />
    </section>
  );
}

/** A device without a team: what Balto does, how to begin, and the extension. */
function Welcome({ notice }: { notice: string | undefined }) {
  return (
    <div className={styles.landing}>
      <main id="main" className={styles.landingColumn}>
        <div className={styles.brand}>
          <img className={styles.logo} src="/balto-logo.svg" alt="" width="40" height="40" />
          <span className={styles.wordmark}>Balto</span>
        </div>
        {notice && <Banner tone="info">{notice}</Banner>}
        <section className={styles.hero}>
          <p className={styles.eyebrow}>Code review for GitLab teams</p>
          <h1 className={styles.heroTitle}>Never wonder whose move it is</h1>
          <p className={styles.heroLead}>
            Balto names one person for every merge request: the reviewer while it waits for a review, the author when it is back with them. It reminds that person within working hours, so no review waits in silence.
          </p>
          <div className={styles.heroActions}>
            <ButtonLink to="/create-team" variant="primary">Create a team</ButtonLink>
            <span className={styles.heroNote}>Runs on your own server. No sign-up, no password.</span>
          </div>
          <PasteLink />
        </section>
        <section aria-labelledby="start-how" className={styles.how}>
          <h2 id="start-how" className={styles.sectionTitle}>How it works</h2>
          <ol className={styles.steps} role="list">
            {STEPS.map((step, i) => (
              <li key={step.title} className={styles.step}>
                <span className={styles.stepNumber} aria-hidden="true">{i + 1}</span>
                <h3 className={styles.stepTitle}>{step.title}</h3>
                <p className={styles.stepText}>{step.text}</p>
              </li>
            ))}
          </ol>
        </section>
        <ExtensionPitch />
        <footer className={styles.landingFooter}>
          <p>Balto keeps its data on this server, in one file. It never connects to GitLab itself.</p>
          <ButtonLink to="/create-team" variant="secondary">Create your team</ButtonLink>
        </footer>
      </main>
    </div>
  );
}

export function Start() {
  const { state, teams, switchTeam } = useSession();
  const navigate = useNavigate();
  const location = useLocation();
  const notice = state.status === 'signed_out' ? state.notice : undefined;
  const current = state.status === 'ready' ? state.session.team.id : undefined;
  const from = returnPath(location.state);

  const open = (teamId: string) => {
    if (teamId !== current) void switchTeam(teamId);
    navigate(from ?? '/queue');
  };

  if (teams.length === 0) return <Welcome notice={notice} />;

  return (
    <AccessLayout title="Your teams" footer={<ExtensionDownload />}>
      <Stack gap={6}>
        {notice && <Banner tone="info">{notice}</Banner>}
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
        <ButtonLink to="/create-team" variant="secondary" fullWidth>Create another team</ButtonLink>
        <PasteLink />
        {state.status === 'ready' && (
          <p>
            <Link to="/queue">Back to {state.session.team.name}</Link>
          </p>
        )}
      </Stack>
    </AccessLayout>
  );
}
