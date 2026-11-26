// A4 Join a team and A5 Waiting for approval (UC-19).
import { useEffect, useState, type FormEvent } from 'react';
import { Navigate, useNavigate, useParams } from 'react-router-dom';
import { Button, ButtonLink, Form, Spinner, Stack, TextField } from '../../design_system';
import { ApiError, api, messageOf, type Schemas } from '../api';
import { useSession } from '../session';
import { AuthLayoutFor } from './SignIn';
import { IdentityChoice, nextRoute } from './IdentityChoice';

export function Join() {
  const { invite = '' } = useParams();
  const [info, setInfo] = useState<Schemas['InviteInfo'] | null>();

  useEffect(() => {
    api.get<Schemas['InviteInfo']>(`/invites/${encodeURIComponent(invite)}`).then(setInfo, () => setInfo(null));
  }, [invite]);

  if (info === undefined) return <AuthLayoutFor title="Opening your invite"><Spinner /></AuthLayoutFor>;
  if (info === null) {
    // UC-19 E2: nothing about the team is shown.
    return (
      <AuthLayoutFor title="This invite link no longer works">
        <Stack gap={4}>
          <p>It has expired or was revoked. Ask your team&apos;s admin for a new one.</p>
          <ButtonLink to="/signin" variant="secondary">Sign in instead</ButtonLink>
        </Stack>
      </AuthLayoutFor>
    );
  }

  const domains = info.allowedEmailDomains.map((d) => `@${d}`).join(', ');
  return (
    <AuthLayoutFor title={`Join ${info.teamName} on Balto`} footer={<span>Already a member? Continue the same way and this link signs you in.</span>}>
      <IdentityChoice
        purpose="join"
        invite={invite}
        hint={domains ? `This team accepts only ${domains} addresses. We email you a link.` : 'We email you a link. An admin of the team then approves your request.'}
      />
    </AuthLayoutFor>
  );
}

/** Step 2: the verified developer enters their name and becomes a member. */
export function JoinName() {
  const { state, refresh } = useSession();
  const navigate = useNavigate();
  const [firstName, setFirstName] = useState('');
  const [lastName, setLastName] = useState('');
  const [error, setError] = useState<string>();
  const [busy, setBusy] = useState(false);

  if (state.status !== 'ready' || state.session.state !== 'verified') return <Navigate to="/" replace />;
  const team = state.session.verified?.teamName ?? 'the team';

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (firstName.trim() === '' || lastName.trim() === '') {
      setError('Enter your name and surname');
      return;
    }
    setBusy(true);
    try {
      const session = await api.post<Schemas['SessionInfo']>('/join', { firstName: firstName.trim(), lastName: lastName.trim() });
      await refresh(session);
      navigate(nextRoute(session), { replace: true });
    } catch (caught) {
      setError(caught instanceof ApiError ? caught.message : messageOf(caught));
      setBusy(false);
    }
  };

  return (
    <AuthLayoutFor title="Your name" step={`Join ${team} · Step 2 of 2`}>
      <Form onSubmit={submit}>
        <Stack gap={4}>
          <TextField label="Name" name="firstName" autoComplete="given-name" value={firstName} onChange={(e) => setFirstName(e.target.value)} autoFocus />
          <TextField label="Surname" name="lastName" autoComplete="family-name" value={lastName} onChange={(e) => setLastName(e.target.value)} {...(error ? { error } : {})} />
          <Button type="submit" variant="primary" fullWidth busy={busy}>Join {team}</Button>
        </Stack>
      </Form>
    </AuthLayoutFor>
  );
}

export function Waiting() {
  const { state, refresh, signOut } = useSession();
  if (state.status === 'ready' && state.session.state === 'member') return <Navigate to="/" replace />;
  const team = state.status === 'ready' ? state.session.team?.name : undefined;
  return (
    <AuthLayoutFor title="Waiting for approval">
      <Stack gap={4}>
        <p>An admin of {team ?? 'the team'} has to approve your request. We email you as soon as they decide.</p>
        <Button variant="secondary" onClick={() => void refresh()}>Check again</Button>
        <Button variant="quiet" onClick={() => void signOut()}>Sign out</Button>
      </Stack>
    </AuthLayoutFor>
  );
}
