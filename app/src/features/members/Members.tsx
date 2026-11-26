// T3 Members (UC-20). The list shows who is on the team and whether their extension reports.
// It never shows a speed number or a reason for time off: the API does not return any.
// Admins can remove a member; there are no requests to approve, the team link lets people in.
import { useState } from 'react';
import { Avatar, Banner, Button, Chip, Inline, List, ListItem, Sheet, Stack, formatRelative } from '../../design_system';
import { api, messageOf, type Schemas } from '../../platform/api';
import { Screen } from '../../platform/Screen';
import { useLive } from '../../platform/live';
import { useMember } from '../../platform/session';

const PROBLEMS: Record<string, string> = {
  gitlab_user_unknown: 'GitLab user unknown',
  no_extension: 'No extension connected',
  no_project: 'In no project',
};

export function Members() {
  const { isAdmin, member: me } = useMember();
  const members = useLive<Schemas['MemberList']>('/members');
  const projects = useLive<Schemas['ProjectList']>('/projects');
  const [failure, setFailure] = useState<string>();

  const [removing, setRemoving] = useState<Schemas['Member']>();
  const [busy, setBusy] = useState(false);

  const remove = async () => {
    if (!removing) return;
    setFailure(undefined);
    setBusy(true);
    try {
      await api.delete(`/members/${removing.id}`);
      setRemoving(undefined);
      await members.reload();
    } catch (caught) {
      setFailure(messageOf(caught));
      setRemoving(undefined);
    } finally {
      setBusy(false);
    }
  };
  const projectNames = (ids: string[]) =>
    ids.map((id) => projects.data?.projects.find((p) => p.id === id)?.name).filter(Boolean).join(', ') || 'No project';

  return (
    <Screen live={members} title="Members" subtitle="Everyone in the team">
      {({ members: list }) => {
        const active = list.filter((m) => m.status === 'active');
        return (
          <Stack gap={4}>
            {failure && <Banner tone="danger">{failure}</Banner>}
            <List>
              {active.map((m) => (
                <ListItem
                  key={m.id}
                  leading={<Avatar name={`${m.firstName} ${m.lastName}`} id={m.id} src={m.avatarUrl} />}
                  trailing={isAdmin && m.id !== me.id ? <Button size="sm" variant="secondary" onClick={() => setRemoving(m)}>Remove</Button> : undefined}
                >
                  <Inline gap={2}>
                    <strong>{m.firstName} {m.lastName}</strong>
                    {m.id === me.id && <Chip>You</Chip>}
                    {m.role === 'admin' && <Chip tone="info">Admin</Chip>}
                    {m.problems.map((p) => <Chip key={p} tone="warn">{PROBLEMS[p] ?? p}</Chip>)}
                  </Inline>
                  <div>{projectNames(m.projectIds)}</div>
                  <div>
                    {m.extensionLastReportAt
                      ? `Extension ${m.extensionConnected ? 'connected' : 'not reporting'} · last reported ${formatRelative(m.extensionLastReportAt)}`
                      : 'Extension not connected'}
                    {m.gitlabUsername ? ` · GitLab @${m.gitlabUsername}` : ''}
                  </div>
                </ListItem>
              ))}
            </List>
            <Sheet
              open={removing !== undefined}
              onClose={() => setRemoving(undefined)}
              title={`Remove ${removing ? `${removing.firstName} ${removing.lastName}` : ''}?`}
              footer={
                <>
                  <Button variant="quiet" onClick={() => setRemoving(undefined)}>Cancel</Button>
                  <Button variant="danger" busy={busy} onClick={() => void remove()}>Remove</Button>
                </>
              }
            >
              <p>Their access stops on every device and their API tokens stop working. The team link still works: to keep them out, also make a new link in Settings.</p>
            </Sheet>
          </Stack>
        );
      }}
    </Screen>
  );
}
