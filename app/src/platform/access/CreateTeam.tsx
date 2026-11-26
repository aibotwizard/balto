// A3 Create a team (UC-18): about you and your address, the team's name, who can join, the invite link.
import { useState, type FormEvent } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { IdentityChoice } from './IdentityChoice';
import { Banner, Button, Checkbox, Form, Stack, TextField, formatDay } from '../../design_system';
import { ApiError, api, messageOf, type Schemas } from '../api';
import { useSession } from '../session';
import { AuthLayoutFor } from './SignIn';

export function CreateTeam() {
  const { state, refresh } = useSession();
  const verified = state.status === 'ready' && state.session.state === 'verified' && state.session.verified?.purpose === 'create_team' ? state.session.verified : null;
  const [created, setCreated] = useState<Schemas['TeamCreated']>();

  if (created) return <InviteStep created={created} onDone={() => refresh()} />;
  if (verified) return <TeamSteps verified={verified} onCreated={setCreated} />;
  return <AboutYou />;
}

function AboutYou() {
  const [firstName, setFirstName] = useState('');
  const [lastName, setLastName] = useState('');
  const [errors, setErrors] = useState<{ firstName?: string; lastName?: string }>({});

  const names = () => {
    const found: typeof errors = {};
    if (firstName.trim() === '') found.firstName = 'Enter your name';
    if (lastName.trim() === '') found.lastName = 'Enter your surname';
    setErrors(found);
    return Object.keys(found).length > 0 ? null : { firstName: firstName.trim(), lastName: lastName.trim() };
  };

  return (
    <AuthLayoutFor title="About you" step="Create a team · Step 1 of 4" footer={<span>Already in a team? <Link to="/signin">Sign in</Link></span>}>
      <Stack gap={4}>
        <TextField label="Name" name="firstName" autoComplete="given-name" value={firstName} onChange={(e) => setFirstName(e.target.value)} {...(errors.firstName ? { error: errors.firstName } : {})} />
        <TextField label="Surname" name="lastName" autoComplete="family-name" value={lastName} onChange={(e) => setLastName(e.target.value)} {...(errors.lastName ? { error: errors.lastName } : {})} />
        <IdentityChoice purpose="create_team" hint="We email you a link, to check that the address is yours." names={names} />
      </Stack>
    </AuthLayoutFor>
  );
}

function TeamSteps({ verified, onCreated }: { verified: NonNullable<Schemas['SessionInfo']['verified']>; onCreated: (created: Schemas['TeamCreated']) => void }) {
  const [step, setStep] = useState<3 | 4>(3);
  const [name, setName] = useState('');
  const [nameError, setNameError] = useState<string>();
  // The link was opened in another browser, or the name was never typed: ask for it here.
  const askWho = !verified.firstName || !verified.lastName;
  const [firstName, setFirstName] = useState(verified.firstName ?? '');
  const [lastName, setLastName] = useState(verified.lastName ?? '');
  const [whoError, setWhoError] = useState<string>();
  const [restrict, setRestrict] = useState(Boolean(verified.suggestedDomain));
  const [domains, setDomains] = useState(verified.suggestedDomain ?? '');
  const [domainError, setDomainError] = useState<string>();
  const [failure, setFailure] = useState<string>();
  const [busy, setBusy] = useState(false);

  const nameTeam = (event: FormEvent) => {
    event.preventDefault();
    const who = askWho && (firstName.trim() === '' || lastName.trim() === '') ? 'Enter your name and surname' : undefined;
    setWhoError(who);
    setNameError(name.trim() === '' ? 'Give the team a name' : undefined);
    if (who || name.trim() === '') return;
    setStep(4);
  };

  const create = async (event: FormEvent) => {
    event.preventDefault();
    setBusy(true);
    setDomainError(undefined);
    setFailure(undefined);
    try {
      const allowedEmailDomains = restrict ? domains.split(/[\s,]+/).filter((d) => d !== '') : [];
      onCreated(await api.post<Schemas['TeamCreated']>('/teams', { name: name.trim(), allowedEmailDomains, ...(askWho ? { firstName: firstName.trim(), lastName: lastName.trim() } : {}) }));
    } catch (caught) {
      if (caught instanceof ApiError && caught.field === 'allowedEmailDomains') setDomainError(caught.message);
      else setFailure(messageOf(caught));
    } finally {
      setBusy(false);
    }
  };

  if (step === 3) {
    return (
      <AuthLayoutFor title="Name your team" step="Create a team · Step 2 of 4">
        <Form onSubmit={nameTeam}>
          <Stack gap={4}>
            {askWho && (
              <>
                <TextField label="Name" name="firstName" autoComplete="given-name" value={firstName} onChange={(e) => setFirstName(e.target.value)} />
                <TextField label="Surname" name="lastName" autoComplete="family-name" value={lastName} onChange={(e) => setLastName(e.target.value)} {...(whoError ? { error: whoError } : {})} />
              </>
            )}
            <TextField label="Team name" name="teamName" value={name} onChange={(e) => setName(e.target.value)} hint="The people who review each other's work, for example Payments." autoFocus={!askWho} {...(nameError ? { error: nameError } : {})} />
            <Button type="submit" variant="primary" fullWidth>Continue</Button>
          </Stack>
        </Form>
      </AuthLayoutFor>
    );
  }
  return (
    <AuthLayoutFor title={`Who can join ${name.trim()}?`} step="Create a team · Step 3 of 4">
      <Form onSubmit={create}>
        <Stack gap={4}>
          <Checkbox label="Only addresses from my company's domain" checked={restrict} onChange={(e) => setRestrict(e.target.checked)} />
          {restrict ? (
            <TextField
              label="Allowed email domains"
              name="domains"
              value={domains}
              onChange={(e) => setDomains(e.target.value)}
              hint="Separate several domains with a comma. Anyone with such an address and the invite link can join."
              {...(domainError ? { error: domainError } : {})}
            />
          ) : (
            <p>Anyone with the invite link can ask to join. You approve each request.</p>
          )}
          <Button type="submit" variant="primary" fullWidth busy={busy}>Create the team</Button>
          <Button type="button" variant="quiet" onClick={() => setStep(3)}>Back</Button>
          {failure && <p role="alert">{failure}</p>}
        </Stack>
      </Form>
    </AuthLayoutFor>
  );
}

function InviteStep({ created, onDone }: { created: Schemas['TeamCreated']; onDone: () => Promise<void> }) {
  const navigate = useNavigate();
  return (
    <AuthLayoutFor title="Invite your developers" step="Create a team · Step 4 of 4">
      <Stack gap={4}>
        <p>{created.team.name} exists and you are its admin. Share this link with your developers, for example in chat.</p>
        <InviteLinkReveal url={created.inviteLink.url} expiresAt={created.inviteLink.expiresAt} />
        <Button
          variant="primary"
          fullWidth
          onClick={() => {
            void onDone().then(() => navigate('/team/setup', { replace: true }));
          }}
        >
          Continue to team setup
        </Button>
        <Button
          variant="quiet"
          onClick={() => {
            // The session still says "verified address": refresh it, or Home sends the admin back here.
            void onDone().then(() => navigate('/', { replace: true }));
          }}
        >
          Skip for now
        </Button>
      </Stack>
    </AuthLayoutFor>
  );
}

/** The invite link, shown once: only its hash is stored (constitution article 15). */
export function InviteLinkReveal({ url, expiresAt }: { url: string; expiresAt: string }) {
  const [copied, setCopied] = useState(false);
  const copy = async () => {
    try {
      if (navigator.share && window.matchMedia('(max-width: 599px)').matches) await navigator.share({ title: 'Join my team on Balto', url });
      else await navigator.clipboard.writeText(url);
      setCopied(true);
    } catch {
      setCopied(false);
    }
  };
  return (
    <Stack gap={2}>
      <TextField label="Invite link" readOnly value={url} onFocus={(e) => e.target.select()} hint={`Expires ${formatDay(expiresAt)}.`} />
      <Button variant="secondary" onClick={() => void copy()}>{copied ? 'Copied' : 'Copy the link'}</Button>
      <Banner tone="info">Copy it now. Balto keeps no copy of the link, so it cannot show it again. You can always create a new one in Team setup.</Banner>
    </Stack>
  );
}
