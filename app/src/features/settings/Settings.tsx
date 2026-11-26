// S1 Profile, with the picture, the team link, other devices and leaving; S3 API tokens (UC-23). S4 is in Partner.tsx.
import { useEffect, useState, type FormEvent } from 'react';
import { useLocation } from 'react-router-dom';
import { Banner, Button, ButtonLink, Card, CardHeader, Checkbox, Chip, EmptyState, Form, Inline, List, ListItem, Select, Sheet, Stack, Tabs, TextField, formatDay, formatMoment, formatRelative } from '../../design_system';
import { AvatarPicker } from '../../platform/access/AvatarPicker';
import { LinkReveal } from '../../platform/access/LinkReveal';
import { api, messageOf, type Schemas } from '../../platform/api';
import { ExtensionDownload } from '../../platform/ExtensionDownload';
import { Screen } from '../../platform/Screen';
import { useLive } from '../../platform/live';
import { useMember, useSession } from '../../platform/session';

export const TABS = [{ to: '/settings', label: 'Profile' }, { to: '/settings/tokens', label: 'API tokens' }, { to: '/settings/partner', label: 'Sparring partner' }];
const day = (iso: string) => formatDay(iso, true);

export function Profile() {
  const { member, team, isAdmin } = useMember();
  const { refresh } = useSession();
  const { hash } = useLocation();
  const [firstName, setFirstName] = useState(member.firstName);
  const [lastName, setLastName] = useState(member.lastName);
  const [gitlab, setGitlab] = useState(member.gitlabUsername ?? '');
  const [note, setNote] = useState<{ tone: 'ok' | 'danger'; text: string }>();
  const [busy, setBusy] = useState(false);

  // "Leave team…" in the shell lands here.
  useEffect(() => {
    if (hash === '#leave') document.getElementById('leave')?.scrollIntoView?.();
  }, [hash]);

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
            <TextField label="GitLab username" name="gitlabUsername" value={gitlab} onChange={(e) => setGitlab(e.target.value)} hint="The extension fills this in when it connects. Without it you get no reviews." />
            <Inline><Button type="submit" variant="primary" busy={busy}>Save</Button></Inline>
          </Stack>
        </Form>
      </Card>
      <Picture member={member} onSaved={refresh} />
      <Card>
        <CardHeader title="Calendar and review windows" action={<ButtonLink to="/calendar" size="sm" variant="secondary">Open</ButtonLink>} />
        <p>Your working days and hours, time off and review windows decide when you are assigned and when clocks run.</p>
      </Card>
      <TeamLink teamId={team.id} isAdmin={isAdmin} />
      <OtherDevice />
      <Leave teamName={team.name} />
    </Stack>
  );
}

/** The member's picture: saved as soon as it is chosen. */
function Picture({ member, onSaved }: { member: Schemas['Member']; onSaved: () => Promise<void> }) {
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<{ tone: 'ok' | 'danger'; text: string }>();
  const put = async (body: Schemas['AvatarInput'], done: string) => {
    setBusy(true);
    setNote(undefined);
    try {
      await api.put<Schemas['Member']>('/me/avatar', body);
      await onSaved();
      setNote({ tone: 'ok', text: done });
    } catch (caught) {
      setNote({ tone: 'danger', text: messageOf(caught) });
    } finally {
      setBusy(false);
    }
  };
  return (
    <Card>
      <CardHeader title="Picture" />
      <Stack gap={3}>
        <AvatarPicker
          name={`${member.firstName} ${member.lastName}`}
          id={member.id}
          value={null}
          currentUrl={member.avatarUrl}
          busy={busy}
          onChange={(choice) => {
            if (choice) void put(choice.upload, 'Picture saved.');
          }}
          onRemoveCurrent={() => void put({ remove: true }, 'Picture removed.')}
        />
        {note && <p role={note.tone === 'danger' ? 'alert' : 'status'}>{note.text}</p>}
      </Stack>
    </Card>
  );
}

/** The team link kept on this device, and for admins a new one. */
function TeamLink({ teamId, isAdmin }: { teamId: string; isAdmin: boolean }) {
  const { teams, updateDeviceTeam } = useSession();
  const team = useLive<Schemas['Team']>('/team');
  const entry = teams.find((t) => t.teamId === teamId);
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState<string>();

  const changedAt = team.data?.joinLinkChangedAt;
  const savedAt = entry?.joinLinkSavedAt;
  const link = entry?.joinLink && savedAt && !(changedAt && Date.parse(changedAt) > Date.parse(savedAt)) ? entry.joinLink : null;

  const makeNew = async () => {
    setBusy(true);
    setFailure(undefined);
    try {
      const made = await api.post<Schemas['JoinLink']>('/team/join-link');
      updateDeviceTeam(teamId, { joinLink: made.joinLink, joinLinkSavedAt: made.changedAt });
      setConfirming(false);
      await team.reload();
    } catch (caught) {
      setFailure(messageOf(caught));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Card>
      <CardHeader title="Team link" />
      <Stack gap={3}>
        <p>Share this link in your team&apos;s chat. Whoever opens it joins the team.</p>
        {link ? (
          <LinkReveal label="Team link" url={link} />
        ) : !entry?.joinLink ? (
          // UC-19 A1: a device opened with a device link never had the join secret.
          <Banner tone="info">This device has no team link. Copy it on another device, or ask a teammate.</Banner>
        ) : team.data ? (
          <Banner tone="info">An admin changed the team link. Ask them for the new one.</Banner>
        ) : null}
        {isAdmin && (
          <Inline>
            <Button variant="secondary" onClick={() => { setFailure(undefined); setConfirming(true); }}>Make a new link</Button>
          </Inline>
        )}
      </Stack>
      <Sheet
        open={confirming}
        onClose={() => setConfirming(false)}
        title="Make a new team link?"
        footer={
          <>
            <Button variant="quiet" onClick={() => setConfirming(false)}>Cancel</Button>
            <Button variant="danger" busy={busy} onClick={() => void makeNew()}>Make a new link</Button>
          </>
        }
      >
        <p>The current link stops working at once. Members already in the team stay. Share the new link with whoever still has to join.</p>
        {failure && <p role="alert">{failure}</p>}
      </Sheet>
    </Card>
  );
}

/** A link that opens the team as this member on another phone or computer. */
function OtherDevice() {
  const [made, setMade] = useState<Schemas['DeviceLink']>();
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState<string>();
  const make = async () => {
    setBusy(true);
    setFailure(undefined);
    try {
      setMade(await api.post<Schemas['DeviceLink']>('/device-link'));
    } catch (caught) {
      setFailure(messageOf(caught));
    } finally {
      setBusy(false);
    }
  };
  return (
    <Card>
      <CardHeader title="Use on another device" />
      <Stack gap={3}>
        <p>Open the team as yourself on another phone or computer. The link works once, for 15 minutes. Send it only to yourself.</p>
        {made && <LinkReveal label="Device link" url={made.url} hint={`Works once, until ${formatMoment(made.expiresAt)}.`} />}
        {failure && <p role="alert">{failure}</p>}
        <Inline><Button variant="secondary" busy={busy} onClick={() => void make()}>{made ? 'Make another device link' : 'Make a device link'}</Button></Inline>
      </Stack>
    </Card>
  );
}

/** Leaving the team for good. The server refuses the last admin while others are in the team. */
function Leave({ teamName }: { teamName: string }) {
  const { leave } = useSession();
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState<string>();
  const confirm = async () => {
    setBusy(true);
    setFailure(undefined);
    try {
      await leave();
    } catch (caught) {
      setFailure(messageOf(caught));
      setBusy(false);
    }
  };
  return (
    <Card>
      <div id="leave">
        <CardHeader title="Leave team" />
      </div>
      <Stack gap={3}>
        <p>You leave {teamName} on every device, and your API tokens stop working. To come back you need the team link.</p>
        <Inline><Button variant="danger" onClick={() => { setFailure(undefined); setConfirming(true); }}>Leave team…</Button></Inline>
      </Stack>
      <Sheet
        open={confirming}
        onClose={() => setConfirming(false)}
        title={`Leave ${teamName}?`}
        footer={
          <>
            <Button variant="quiet" onClick={() => setConfirming(false)}>Cancel</Button>
            <Button variant="danger" busy={busy} onClick={() => void confirm()}>Leave {teamName}</Button>
          </>
        }
      >
        <p>Reviews stop coming to you, and every device of yours stops opening {teamName}.</p>
        {failure && <p role="alert">{failure}</p>}
      </Sheet>
    </Card>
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
