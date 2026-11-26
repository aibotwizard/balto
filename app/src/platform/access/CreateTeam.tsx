// Create a team: its name, who you are, an optional picture. Then the team link, to share in chat.
// Whoever creates the team is its first admin; this device keeps the member token and the link.
import { useState, type FormEvent } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { Banner, Button, Form, Stack, TextField } from '../../design_system';
import { ApiError, anonymous, messageOf, type Schemas } from '../api';
import { useSession } from '../session';
import { AccessLayout } from './AccessLayout';
import { AvatarPicker, type AvatarChoice } from './AvatarPicker';
import { LinkReveal } from './LinkReveal';

type Errors = { name?: string; firstName?: string; lastName?: string };

export function CreateTeam() {
  const { enter } = useSession();
  const navigate = useNavigate();
  const [name, setName] = useState('');
  const [firstName, setFirstName] = useState('');
  const [lastName, setLastName] = useState('');
  const [picture, setPicture] = useState<AvatarChoice | null>(null);
  const [errors, setErrors] = useState<Errors>({});
  const [failure, setFailure] = useState<string>();
  const [busy, setBusy] = useState(false);
  const [created, setCreated] = useState<Schemas['AccessGranted']>();

  const create = async (event: FormEvent) => {
    event.preventDefault();
    const found: Errors = {};
    if (name.trim() === '') found.name = 'Give the team a name';
    if (firstName.trim() === '') found.firstName = 'Enter your name';
    if (lastName.trim() === '') found.lastName = 'Enter your surname';
    setErrors(found);
    setFailure(undefined);
    if (Object.keys(found).length > 0) return;
    setBusy(true);
    try {
      const body: Schemas['TeamCreate'] = { name: name.trim(), firstName: firstName.trim(), lastName: lastName.trim(), ...(picture ? { avatar: picture.upload } : {}) };
      const granted = await anonymous.post<Schemas['AccessGranted']>('/teams', body);
      enter(granted);
      setCreated(granted);
    } catch (caught) {
      if (caught instanceof ApiError && (caught.field === 'name' || caught.field === 'firstName' || caught.field === 'lastName')) setErrors({ [caught.field]: caught.message });
      else setFailure(messageOf(caught));
    } finally {
      setBusy(false);
    }
  };

  if (created) {
    return (
      <AccessLayout title="Share the team link" step="Create a team · Step 2 of 2">
        <Stack gap={4}>
          <p>{created.team.name} exists and you are its admin.</p>
          <p>Share this link in your team&apos;s chat. Whoever opens it joins the team.</p>
          {created.joinLink && <LinkReveal label="Team link" url={created.joinLink} />}
          <Banner tone="info">This device keeps the link. You find it again in Settings.</Banner>
          <Button variant="primary" fullWidth onClick={() => navigate('/queue', { replace: true })}>Continue</Button>
        </Stack>
      </AccessLayout>
    );
  }

  return (
    <AccessLayout title="Create a team" step="Create a team · Step 1 of 2" footer={<Link to="/start">Back to the start</Link>}>
      <Form onSubmit={create}>
        <Stack gap={4}>
          <TextField
            label="Team name"
            name="teamName"
            value={name}
            onChange={(e) => setName(e.target.value)}
            hint="The people who review each other's work, for example Payments."
            maxLength={100}
            autoFocus
            {...(errors.name ? { error: errors.name } : {})}
          />
          <TextField label="Name" name="firstName" autoComplete="given-name" maxLength={100} value={firstName} onChange={(e) => setFirstName(e.target.value)} {...(errors.firstName ? { error: errors.firstName } : {})} />
          <TextField label="Surname" name="lastName" autoComplete="family-name" maxLength={100} value={lastName} onChange={(e) => setLastName(e.target.value)} {...(errors.lastName ? { error: errors.lastName } : {})} />
          <AvatarPicker name={`${firstName} ${lastName}`} id="new-member" value={picture} onChange={setPicture} />
          <Button type="submit" variant="primary" fullWidth busy={busy}>Create the team</Button>
          {failure && <p role="alert">{failure}</p>}
        </Stack>
      </Form>
    </AccessLayout>
  );
}
