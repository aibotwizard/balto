// S1 Profile and S3 API tokens (UC-02, UC-19 E4, UC-23). S4 is in Partner.tsx.
import { useState, type FormEvent } from 'react';
import { Banner, Button, ButtonLink, Card, CardHeader, Checkbox, Chip, EmptyState, Form, Inline, List, ListItem, Select, Sheet, Stack, Tabs, TextField, formatDay, formatRelative } from '../../design_system';
import { api, messageOf, type Schemas } from '../../platform/api';
import { ExtensionDownload } from '../../platform/ExtensionDownload';
import { Screen } from '../../platform/Screen';
import { useLive } from '../../platform/live';
import { useMember, useSession } from '../../platform/session';

export const TABS = [{ to: '/settings', label: 'Profile' }, { to: '/settings/tokens', label: 'API tokens' }, { to: '/settings/partner', label: 'Sparring partner' }];
const day = (iso: string) => formatDay(iso, true);

export function Profile() {
  const { member } = useMember();
  const { refresh, signOut } = useSession();
  const [firstName, setFirstName] = useState(member.firstName);
  const [lastName, setLastName] = useState(member.lastName);
  const [gitlab, setGitlab] = useState(member.gitlabUsername ?? '');
  const [note, setNote] = useState<{ tone: 'ok' | 'danger'; text: string }>();
  const [busy, setBusy] = useState(false);

  const save = async (event: FormEvent) => {
    event.preventDefault();
    setBusy(true);
    try {
      await api.patch(`/members/${member.id}`, { firstName, lastName, gitlabUsername: gitlab.trim() === '' ? null : gitlab.trim() });
      await refresh();
      setNote({ tone: 'ok', text: 'Saved.' });
    } catch (caught) {
      setNote({ tone: 'danger', text: messageOf(caught) });
    } finally {
      setBusy(false);
    }
  };

  return (
    <Stack gap={4}>
      <h1>Settings</h1>
      <Tabs tabs={TABS} label="Settings" />
      {note && <Banner tone={note.tone}>{note.text}</Banner>}
      <Card>
        <CardHeader title="Profile" />
        <Form onSubmit={save}>
          <Stack gap={3}>
            <TextField label="Name" name="firstName" value={firstName} onChange={(e) => setFirstName(e.target.value)} />
            <TextField label="Surname" name="lastName" value={lastName} onChange={(e) => setLastName(e.target.value)} />
            <TextField label="Corporate email" value={member.email} readOnly hint="An admin changes it in Members." />
            <TextField label="GitLab username" name="gitlabUsername" value={gitlab} onChange={(e) => setGitlab(e.target.value)} hint="The extension fills this in when it connects. Without it you get no reviews." />
            <Inline><Button type="submit" variant="primary" busy={busy}>Save</Button></Inline>
          </Stack>
        </Form>
      </Card>
      <Card>
        <CardHeader title="Calendar and review windows" action={<ButtonLink to="/calendar" size="sm" variant="secondary">Open</ButtonLink>} />
        <p>Your working days and hours, time off and review windows decide when you are assigned and when clocks run.</p>
      </Card>
      <Card>
        <CardHeader title="Sessions" />
        <Stack gap={3}>
          <p>A session lasts 30 days of use on each device.</p>
          <Inline gap={2}>
            <Button variant="secondary" onClick={() => void signOut()}>Sign out</Button>
            <Button variant="danger" onClick={() => void signOut(true)}>Sign out everywhere</Button>
          </Inline>
        </Stack>
      </Card>
    </Stack>
  );
}

const RIGHTS: Record<string, string> = { sync: 'Sync', read: 'Read' };

export function Tokens() {
  const live = useLive<Schemas['TokenList']>('/tokens');
  const [creating, setCreating] = useState(false);
  const [name, setName] = useState('');
  const [sync, setSync] = useState(true);
  const [read, setRead] = useState(true);
  const [days, setDays] = useState('90');
  const [error, setError] = useState<string>();
  const [secret, setSecret] = useState<string>();
  const [copied, setCopied] = useState(false);
  const [revoking, setRevoking] = useState<Schemas['Token']>();

  const create = async (event: FormEvent) => {
    event.preventDefault();
    setError(undefined);
    try {
      const rights = [...(sync ? ['sync'] : []), ...(read ? ['read'] : [])];
      if (rights.length === 0) {
        setError('Choose at least one thing the token may do.');
        return;
      }
      const created = await api.post<Schemas['TokenCreated']>('/tokens', { name, rights, expiresInDays: Number(days) });
      setCreating(false);
      setName('');
      setCopied(false);
      setSecret(created.secret);
      await live.reload();
    } catch (caught) {
      setError(messageOf(caught));
    }
  };
  const revoke = async () => {
    if (!revoking) return;
    await api.delete(`/tokens/${revoking.id}`).catch(() => undefined);
    setRevoking(undefined);
    await live.reload();
  };

  return (
    <Screen
      live={live}
      title="Settings"
      actions={<Button variant="primary" disabled={(live.data?.activeCount ?? 0) >= (live.data?.limit ?? 10)} onClick={() => setCreating(true)}>Create token</Button>}
    >
      {({ tokens, activeCount, limit }) => (
        <Stack gap={4}>
          <Tabs tabs={TABS} label="Settings" />
          <p>A token lets an application call Balto as you. It can never do more than you can.</p>
          <ExtensionDownload />
          {activeCount >= limit && <Banner tone="warn">You have {limit} active tokens. Revoke one first.</Banner>}
          {tokens.filter((t) => t.state === 'expiring').map((t) => (
            <Banner key={t.id} tone="warn">{t.name} expires {formatRelative(t.expiresAt)}. Create a replacement.</Banner>
          ))}
          {tokens.length === 0 ? (
            <EmptyState title="No tokens yet" action={<Button variant="primary" onClick={() => setCreating(true)}>Create token</Button>}>
              The extension needs one to report merge requests.
            </EmptyState>
          ) : (
            <List>
              {tokens.map((t) => (
                <ListItem
                  key={t.id}
                  trailing={t.state === 'active' || t.state === 'expiring' ? <Button size="sm" variant="secondary" onClick={() => setRevoking(t)}>Revoke</Button> : undefined}
                >
                  <Inline gap={2}>
                    <strong>{t.name}</strong>
                    {t.state === 'revoked' && <Chip>Revoked</Chip>}
                    {t.state === 'expired' && <Chip>Expired</Chip>}
                    {t.state === 'expiring' && <Chip tone="warn">Expires soon</Chip>}
                  </Inline>
                  <div>{t.rights.map((r) => RIGHTS[r]).join(', ')} · created {day(t.createdAt)} · expires {day(t.expiresAt)}</div>
                  <div>{t.lastUsedAt ? `Last used ${formatRelative(t.lastUsedAt)}` : 'Never used'}</div>
                </ListItem>
              ))}
            </List>
          )}
          <p>{activeCount} of {limit} active tokens</p>

          <Sheet open={creating} onClose={() => setCreating(false)} title="Create token">
            <Form onSubmit={create}>
              <Stack gap={3}>
                <TextField label="Name" name="tokenName" value={name} onChange={(e) => setName(e.target.value)} placeholder="Chrome on my laptop" {...(error ? { error } : {})} />
                <fieldset>
                  <legend>May do</legend>
                  <Checkbox label="Sync: send MR observations, add projects, create and change review plans" checked={sync} onChange={(e) => setSync(e.target.checked)} />
                  <Checkbox label="Read: read my queue, my MRs and the state of the team's MRs" checked={read} onChange={(e) => setRead(e.target.checked)} />
                </fieldset>
                <Select label="Expires" value={days} onChange={(e) => setDays(e.target.value)}>
                  <option value="30">In 30 days</option>
                  <option value="90">In 90 days</option>
                  <option value="180">In 180 days</option>
                  <option value="365">In one year</option>
                </Select>
                <Inline gap={2} justify="end">
                  <Button type="button" variant="quiet" onClick={() => setCreating(false)}>Cancel</Button>
                  <Button type="submit" variant="primary">Create</Button>
                </Inline>
              </Stack>
            </Form>
          </Sheet>

          <Sheet open={secret !== undefined} onClose={() => setSecret(undefined)} title="Copy your token now" footer={<Button variant="primary" onClick={() => setSecret(undefined)}>Done</Button>}>
            <Stack gap={3}>
              <p>You will not see this again.</p>
              <TextField label="Token" readOnly value={secret ?? ''} onFocus={(e) => e.target.select()} />
              <Button variant="secondary" onClick={() => void navigator.clipboard.writeText(secret ?? '').then(() => setCopied(true), () => setCopied(false))}>{copied ? 'Copied' : 'Copy'}</Button>
              <p>Paste it into the extension&apos;s settings.</p>
            </Stack>
          </Sheet>

          <Sheet open={revoking !== undefined} onClose={() => setRevoking(undefined)} title={`Revoke ${revoking?.name ?? ''}?`} footer={<Button variant="danger" onClick={() => void revoke()}>Revoke</Button>}>
            <p>The application using it stops working and shows Reconnect. If it may have leaked, also ask an admin to set aside what it sent.</p>
          </Sheet>
        </Stack>
      )}
    </Screen>
  );
}
