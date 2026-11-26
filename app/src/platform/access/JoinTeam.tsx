// Join a team by its link `/join/<teamId>#<secret>`: the team's name and size first, then the
// person's name and an optional picture. No approval: whoever has the link joins.
import { useEffect, useState, type FormEvent } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { Banner, Button, ButtonLink, Form, Spinner, Stack, TextField } from '../../design_system';
import { ApiError, anonymous, messageOf, type Schemas } from '../api';
import { useSession } from '../session';
import { AccessLayout } from './AccessLayout';
import { AvatarPicker, type AvatarChoice } from './AvatarPicker';
import { joinLinkFor, useLinkSecret } from './links';

export const LINK_INVALID = 'This link does not work any more. Ask a teammate for the current one.';

type Preview = { status: 'loading' } | { status: 'ready'; preview: Schemas['JoinPreview'] } | { status: 'invalid' } | { status: 'failed'; message: string };

/** The screen for a link that cannot be used: never says whether the team exists. */
export function LinkProblem({ title, children }: { title: string; children: string }) {
  return (
    <AccessLayout title={title}>
      <Stack gap={4}>
        <p role="alert">{children}</p>
        <ButtonLink to="/start" variant="secondary" fullWidth>Go to the start</ButtonLink>
      </Stack>
    </AccessLayout>
  );
}

export function JoinTeam() {
  const { teamId = '' } = useParams();
  const secret = useLinkSecret();
  const { teams, enter, switchTeam, updateDeviceTeam } = useSession();
  const navigate = useNavigate();
  const [preview, setPreview] = useState<Preview>({ status: 'loading' });
  const [attempt, setAttempt] = useState(0);
  const known = teams.find((team) => team.teamId === teamId);

  useEffect(() => {
    if (!secret) return;
    let current = true;
    setPreview({ status: 'loading' });
    anonymous.post<Schemas['JoinPreview']>('/join/preview', { teamId, secret }).then(
      (answer) => current && setPreview({ status: 'ready', preview: answer }),
      (caught) => {
        if (!current) return;
        if (caught instanceof ApiError && caught.status === 404) setPreview({ status: 'invalid' });
        else setPreview({ status: 'failed', message: messageOf(caught) });
      },
    );
    return () => {
      current = false;
    };
  }, [teamId, secret, attempt]);

  // The link works: a device that is already in the team keeps it as the team's current link.
  const link = secret ? joinLinkFor(window.location.origin, teamId, secret) : null;
  const knownId = known?.teamId;
  const knownLink = known?.joinLink;
  useEffect(() => {
    if (preview.status === 'ready' && knownId && link && knownLink !== link) {
      updateDeviceTeam(knownId, { joinLink: link, joinLinkSavedAt: new Date().toISOString() });
    }
  }, [preview.status, knownId, knownLink, link, updateDeviceTeam]);

  if (!secret) return <LinkProblem title="This link is not complete">Open the link again from the message it came in, or paste it on the start page.</LinkProblem>;
  if (preview.status === 'invalid') return <LinkProblem title="This link does not work">{LINK_INVALID}</LinkProblem>;
  if (preview.status === 'failed') {
    return (
      <AccessLayout title="Opening the team link">
        <Banner tone="danger" action={<Button size="sm" variant="secondary" onClick={() => setAttempt((n) => n + 1)}>Try again</Button>}>{preview.message}</Banner>
      </AccessLayout>
    );
  }
  if (preview.status === 'loading') {
    return (
      <AccessLayout title="Opening the team link">
        <Spinner />
      </AccessLayout>
    );
  }

  const { teamName, memberCount } = preview.preview;
  if (known) {
    return (
      <AccessLayout title={`You are in ${teamName}`}>
        <Stack gap={4}>
          <p>
            This device is already in {teamName} as {known.firstName} {known.lastName}.
          </p>
          <Button
            variant="primary"
            fullWidth
            onClick={() => {
              void switchTeam(known.teamId);
              navigate('/queue', { replace: true });
            }}
          >
            Open {teamName}
          </Button>
          <ButtonLink to="/start" variant="quiet" fullWidth>Go to the start</ButtonLink>
        </Stack>
      </AccessLayout>
    );
  }
  return (
    <JoinForm
      teamId={teamId}
      secret={secret}
      teamName={teamName}
      memberCount={memberCount}
      onInvalid={() => setPreview({ status: 'invalid' })}
      onJoined={(granted) => {
        enter(granted, granted.joinLink ?? link);
        navigate('/queue', { replace: true });
      }}
    />
  );
}

function JoinForm({ teamId, secret, teamName, memberCount, onInvalid, onJoined }: {
  teamId: string;
  secret: string;
  teamName: string;
  memberCount: number;
  onInvalid(): void;
  onJoined(granted: Schemas['AccessGranted']): void;
}) {
  const [firstName, setFirstName] = useState('');
  const [lastName, setLastName] = useState('');
  const [picture, setPicture] = useState<AvatarChoice | null>(null);
  const [errors, setErrors] = useState<{ firstName?: string; lastName?: string }>({});
  const [failure, setFailure] = useState<string>();
  const [busy, setBusy] = useState(false);

  const join = async (event: FormEvent) => {
    event.preventDefault();
    const found: typeof errors = {};
    if (firstName.trim() === '') found.firstName = 'Enter your name';
    if (lastName.trim() === '') found.lastName = 'Enter your surname';
    setErrors(found);
    setFailure(undefined);
    if (Object.keys(found).length > 0) return;
    setBusy(true);
    try {
      const body: Schemas['JoinInput'] = { teamId, secret, firstName: firstName.trim(), lastName: lastName.trim(), ...(picture ? { avatar: picture.upload } : {}) };
      onJoined(await anonymous.post<Schemas['AccessGranted']>('/join', body));
    } catch (caught) {
      setBusy(false);
      if (caught instanceof ApiError && caught.status === 404) onInvalid();
      else if (caught instanceof ApiError && caught.code === 'name_taken') setErrors(caught.field === 'firstName' ? { firstName: caught.message } : { lastName: caught.message });
      else if (caught instanceof ApiError && (caught.field === 'firstName' || caught.field === 'lastName')) setErrors({ [caught.field]: caught.message });
      else setFailure(messageOf(caught));
    }
  };

  return (
    <AccessLayout
      title={`Join ${teamName}`}
      subtitle={memberCount === 1 ? '1 member' : `${memberCount} members`}
      footer={<Link to="/start">Back to the start</Link>}
    >
      <Form onSubmit={join}>
        <Stack gap={4}>
          <TextField label="Name" name="firstName" autoComplete="given-name" maxLength={100} value={firstName} onChange={(e) => setFirstName(e.target.value)} autoFocus {...(errors.firstName ? { error: errors.firstName } : {})} />
          <TextField label="Surname" name="lastName" autoComplete="family-name" maxLength={100} value={lastName} onChange={(e) => setLastName(e.target.value)} {...(errors.lastName ? { error: errors.lastName } : {})} />
          <AvatarPicker name={`${firstName} ${lastName}`} id="new-member" value={picture} onChange={setPicture} />
          <Button type="submit" variant="primary" fullWidth busy={busy}>Join {teamName}</Button>
          {failure && <p role="alert">{failure}</p>}
        </Stack>
      </Form>
    </AccessLayout>
  );
}
