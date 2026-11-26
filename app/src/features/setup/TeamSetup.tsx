// S5 Team setup and S8 Attention (UC-01, UC-18, UC-19, UC-23 A4). Members see it read only.
import { useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { Banner, Button, Card, CardHeader, Chip, EmptyState, Form, Inline, List, ListItem, Sheet, Stack, Tabs, TextField, formatDay, formatRelative } from '../../design_system';
import { ApiError, api, messageOf, type Schemas } from '../../platform/api';
import { backFirstText } from '../../platform/mr_words';
import { Screen } from '../../platform/Screen';
import { InviteLinkReveal } from '../../platform/access/CreateTeam';
import { useLive } from '../../platform/live';
import { useMember } from '../../platform/session';
import { TEAM_TABS as TABS } from '../../platform/team_tabs';

const day = (iso: string) => formatDay(iso);

export function TeamSetup() {
  const { isAdmin, team: mine } = useMember();
  const live = useLive<Schemas['Team']>('/team');
  return (
    <Screen live={live} title={`Team setup · ${mine.name}`}>
      {(team) => (
        <Stack gap={4}>
          <Tabs tabs={TABS} label="Team" />
          {!isAdmin && <Banner tone="info">Only a team admin can change these settings.</Banner>}
          <Addresses team={team} isAdmin={isAdmin} onSaved={live.reload} />
          <WhoCanJoin team={team} isAdmin={isAdmin} onSaved={live.reload} />
          <InviteLink team={team} isAdmin={isAdmin} onSaved={live.reload} />
          {isAdmin && <TeamTokens />}
        </Stack>
      )}
    </Screen>
  );
}

type SectionProps = { team: Schemas['Team']; isAdmin: boolean; onSaved: () => Promise<void> };

function Addresses({ team, isAdmin, onSaved }: SectionProps) {
  const [gitlab, setGitlab] = useState(team.gitlabUrl ?? '');
  const [jira, setJira] = useState(team.jiraUrl ?? '');
  const [errors, setErrors] = useState<{ gitlabUrl?: string; jiraUrl?: string }>({});
  const [ask, setAsk] = useState<'unprotected' | 'same_installation'>();
  const [note, setNote] = useState<string>();
  const [busy, setBusy] = useState(false);

  const save = async (extra: Schemas['AddressesInput'] = {}) => {
    setBusy(true);
    setErrors({});
    setNote(undefined);
    try {
      await api.put<Schemas['AddressesResult']>('/team/addresses', { gitlabUrl: gitlab.trim() || null, jiraUrl: jira.trim() || null, ...extra });
      setAsk(undefined);
      setNote('Saved. Every member\'s extension picks the address up at its next check-in.');
      await onSaved();
    } catch (caught) {
      if (caught instanceof ApiError && caught.code === 'unprotected_address') setAsk('unprotected');
      else if (caught instanceof ApiError && caught.code === 'confirm_same_installation') setAsk('same_installation');
      else if (caught instanceof ApiError && (caught.field === 'gitlabUrl' || caught.field === 'jiraUrl')) setErrors({ [caught.field]: caught.message });
      else setNote(messageOf(caught));
    } finally {
      setBusy(false);
    }
  };
  const decide = async (confirm: boolean) => {
    await api.post('/team/address-proposal', { confirm }).catch((caught) => setNote(messageOf(caught)));
    await onSaved();
  };

  return (
    <Card>
      <CardHeader title="GitLab and Jira addresses" />
      <Form onSubmit={(event: FormEvent) => { event.preventDefault(); void save(); }}>
        <Stack gap={3}>
          {!team.gitlabUrl && <Banner tone="info">Balto&apos;s servers never open these addresses. They tell the browser extension where it may read merge requests. In the extension you can use &quot;Take from current page&quot; instead of typing.</Banner>}
          <TextField label="GitLab address" name="gitlabUrl" value={gitlab} onChange={(e) => setGitlab(e.target.value)} placeholder="https://gitlab.company.com" readOnly={!isAdmin} {...(errors.gitlabUrl ? { error: errors.gitlabUrl } : {})} />
          <TextField label="Jira address" name="jiraUrl" value={jira} onChange={(e) => setJira(e.target.value)} placeholder="https://dev.company.com/jira" hint="Optional." readOnly={!isAdmin} {...(errors.jiraUrl ? { error: errors.jiraUrl } : {})} />
          {isAdmin && <Inline><Button type="submit" variant="primary" busy={busy}>Save addresses</Button></Inline>}
          {note && <p role="status">{note}</p>}
        </Stack>
      </Form>
      {team.addressProposal && (
        <Banner
          tone="warn"
          title={`${team.addressProposal.proposedBy} proposes ${team.addressProposal.address} as the ${team.addressProposal.kind === 'gitlab' ? 'GitLab' : 'Jira'} address`}
          {...(isAdmin ? { action: <Inline gap={2}><Button size="sm" variant="primary" onClick={() => void decide(true)}>Confirm</Button><Button size="sm" variant="secondary" onClick={() => void decide(false)}>Reject</Button></Inline> } : {})}
        >
          Until confirmed, extensions send nothing.
        </Banner>
      )}
      <Sheet open={ask === 'unprotected'} onClose={() => setAsk(undefined)} title="This address is not protected" footer={<Button variant="danger" onClick={() => void save({ acceptUnprotected: true })}>Use it anyway</Button>}>
        <p>Tokens and MR titles would travel unprotected on this address.</p>
      </Sheet>
      <Sheet open={ask === 'same_installation'} onClose={() => setAsk(undefined)} title="Is this the same GitLab at a new address?" footer={<Button variant="primary" onClick={() => void save({ sameInstallation: true, acceptUnprotected: true })}>Yes, keep projects and history</Button>}>
        <Stack gap={3}>
          <p>Every member&apos;s extension will ask to allow the new address.</p>
          <Button variant="secondary" onClick={() => void save({ sameInstallation: false })}>No, it is another installation</Button>
        </Stack>
      </Sheet>
    </Card>
  );
}

function WhoCanJoin({ team, isAdmin, onSaved }: SectionProps) {
  const [domains, setDomains] = useState(team.allowedEmailDomains.join(', '));
  const [error, setError] = useState<string>();
  const save = async (event: FormEvent) => {
    event.preventDefault();
    setError(undefined);
    try {
      await api.patch('/team', { allowedEmailDomains: domains.split(/[\s,]+/).filter((d) => d !== '') });
      await onSaved();
    } catch (caught) {
      setError(messageOf(caught));
    }
  };
  return (
    <Card>
      <CardHeader title="Who can join" />
      <Form onSubmit={save}>
        <Stack gap={3}>
          <TextField label="Allowed email domains" name="domains" value={domains} onChange={(e) => setDomains(e.target.value)} readOnly={!isAdmin} hint={team.allowedEmailDomains.length === 0 ? 'No domain: you approve every request.' : 'Separate several domains with a comma.'} {...(error ? { error } : {})} />
          {team.domainMismatches && team.domainMismatches.length > 0 && (
            <Banner tone="info">{team.domainMismatches.length} {team.domainMismatches.length === 1 ? 'member no longer matches' : 'members no longer match'}: {team.domainMismatches.join(', ')}. They keep their access.</Banner>
          )}
          {isAdmin && <Inline><Button type="submit" variant="secondary">Save domains</Button></Inline>}
        </Stack>
      </Form>
    </Card>
  );
}

function InviteLink({ team, isAdmin, onSaved }: SectionProps) {
  const [created, setCreated] = useState<Schemas['InviteLinkCreated']>();
  const [failure, setFailure] = useState<string>();
  const create = async () => {
    setFailure(undefined);
    try {
      setCreated(await api.post<Schemas['InviteLinkCreated']>('/team/invite-link', {}));
      await onSaved();
    } catch (caught) {
      setFailure(messageOf(caught));
    }
  };
  const revoke = async () => {
    await api.delete('/team/invite-link').catch((caught) => setFailure(messageOf(caught)));
    setCreated(undefined);
    await onSaved();
  };
  return (
    <Card>
      <CardHeader title="Invite link" />
      <Stack gap={3}>
        {created ? (
          <InviteLinkReveal url={created.url} expiresAt={created.expiresAt} />
        ) : team.inviteLink ? (
          <p>A link is active and expires {day(team.inviteLink.expiresAt)}. New members join {team.inviteLink.defaultProjectIds === null ? 'all projects' : `${team.inviteLink.defaultProjectIds.length} projects`}. Balto keeps no copy of the link itself.</p>
        ) : (
          <p>No active link.</p>
        )}
        {failure && <p role="alert">{failure}</p>}
        {isAdmin && (
          <Inline gap={2}>
            <Button variant="secondary" onClick={() => void create()}>{team.inviteLink ? 'Revoke and create a new link' : 'Create a link'}</Button>
            {team.inviteLink && <Button variant="quiet" onClick={() => void revoke()}>Revoke</Button>}
          </Inline>
        )}
      </Stack>
    </Card>
  );
}

function TeamTokens() {
  const live = useLive<Schemas['TokenList']>('/tokens?scope=team');
  const revoke = async (id: string) => {
    await api.delete(`/tokens/${id}`).catch(() => undefined);
    await live.reload();
  };
  const tokens = live.data?.tokens ?? [];
  return (
    <Card flush>
      <CardHeader title="Team tokens" />
      {tokens.length === 0 ? (
        <p style={{ padding: 'var(--space-4)' }}>No member has created a token yet.</p>
      ) : (
        <List card={false}>
          {tokens.map((t) => (
            <ListItem key={t.id} trailing={t.state === 'active' || t.state === 'expiring' ? <Button size="sm" variant="secondary" onClick={() => void revoke(t.id)}>Revoke</Button> : <Chip>{t.state === 'revoked' ? 'Revoked' : 'Expired'}</Chip>}>
              <strong>{t.memberName} · {t.name}</strong>
              <div>{t.rights.map((r) => (r === 'sync' ? 'Sync' : 'Read')).join(', ')} · expires {day(t.expiresAt)} · {t.lastUsedAt ? `used ${formatRelative(t.lastUsedAt)}` : 'never used'}</div>
            </ListItem>
          ))}
        </List>
      )}
    </Card>
  );
}

const PROBLEMS: Record<string, string> = { gitlab_user_unknown: 'GitLab user unknown', no_extension: 'No extension connected', no_project: 'In no project' };

export function Attention() {
  const { team } = useMember();
  const live = useLive<Schemas['Attention']>('/attention');
  return (
    <Screen live={live} title={`Attention · ${team.name}`}>
      {(a) => {
        const quiet = a.needsOwner.length + a.authorsOutsideTeam.length + a.nobodyEligible.length + a.handedOffTwice.length + a.memberProblems.length + a.readerReports.length + a.joinRequests === 0;
        const mrs = (title: string, list: Schemas['MrSummary'][], why: string | ((mr: Schemas['MrSummary']) => string)) =>
          list.length > 0 && (
            <Card flush>
              <CardHeader title={`${title}  ${list.length}`} />
              <List card={false}>
                {list.map((mr) => <ListItem key={mr.id} to={`/mr/${mr.id}`}><strong>{mr.reference} {mr.title}</strong><div>{mr.projectName} · {typeof why === 'string' ? why : why(mr)}</div></ListItem>)}
              </List>
            </Card>
          );
        return (
          <Stack gap={4}>
            <Tabs tabs={TABS} label="Team" />
            {quiet && <EmptyState title="Nothing needs attention">Problems with merge requests, members and the extension show up here.</EmptyState>}
            {a.joinRequests > 0 && <Banner tone="info" action={<Link to="/members">Open Members</Link>}>{a.joinRequests} {a.joinRequests === 1 ? 'person is' : 'people are'} waiting for approval to join.</Banner>}
            {a.readerReports.map((r) => (
              <Banner key={`${r.gitlabVersion}-${r.readerVersion}`} tone="danger" title="The extension's reader is out of date">
                It could not read &quot;{r.detail}&quot; on GitLab {r.gitlabVersion ?? 'of an unknown version'} (reader {r.readerVersion}, reported {formatRelative(r.reportedAt)}). It sends nothing for what it cannot read. Update the extension.
              </Banner>
            ))}
            {mrs('Needs attention', a.handedOffTwice, 'handed off twice, Balto stopped reassigning')}
            {mrs('Needs owner', a.needsOwner, 'opened by an agent, no assignee')}
            {mrs('Authors outside the team', a.authorsOutsideTeam, 'Balto cannot reach the author')}
            {mrs('Needs reviewer', a.nobodyEligible, (mr) => (mr.nobodyEligible?.backFirstName ? `nobody eligible, ${backFirstText(mr.nobodyEligible)}` : 'nobody eligible'))}
            {a.memberProblems.length > 0 && (
              <Card flush>
                <CardHeader title={`Members  ${a.memberProblems.length}`} />
                <List card={false}>
                  {a.memberProblems.map((m) => <ListItem key={m.memberId}><strong>{m.name}</strong><Inline gap={2}>{m.problems.map((p) => <Chip key={p} tone="warn">{PROBLEMS[p] ?? p}</Chip>)}</Inline></ListItem>)}
                </List>
              </Card>
            )}
          </Stack>
        );
      }}
    </Screen>
  );
}
