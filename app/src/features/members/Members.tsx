// T3 Members (UC-20, UC-19 A1). The list shows who is on the team and whether their extension
// reports. It never shows a speed number or a reason for time off: the API does not return any.
import { useState } from 'react';
import { Avatar, Banner, Button, Card, CardHeader, Chip, Inline, List, ListItem, Stack, formatRelative } from '../../design_system';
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

  const decide = async (id: string, approve: boolean) => {
    setFailure(undefined);
    try {
      await api.post(`/members/${id}/decision`, { approve });
      await members.reload();
    } catch (caught) {
      setFailure(messageOf(caught));
    }
  };
  const projectNames = (ids: string[]) =>
    ids.map((id) => projects.data?.projects.find((p) => p.id === id)?.name).filter(Boolean).join(', ') || 'No project';

  return (
    <Screen live={members} title="Members" subtitle="Everyone registered in the team">
      {({ members: list }) => {
        const requests = list.filter((m) => m.status === 'waiting_for_approval');
        const active = list.filter((m) => m.status === 'active');
        return (
          <Stack gap={4}>
            {failure && <Banner tone="danger">{failure}</Banner>}
            {isAdmin && requests.length > 0 && (
              <Card flush>
                <CardHeader title="Requests to join" count={requests.length} />
                <List card={false}>
                  {requests.map((m) => (
                    <ListItem
                      key={m.id}
                      leading={<Avatar name={`${m.firstName} ${m.lastName}`} id={m.id} />}
                      trailing={
                        <Inline gap={2}>
                          <Button size="sm" variant="primary" onClick={() => void decide(m.id, true)}>Approve</Button>
                          <Button size="sm" variant="secondary" onClick={() => void decide(m.id, false)}>Reject</Button>
                        </Inline>
                      }
                    >
                      <strong>{m.firstName} {m.lastName}</strong>
                      <div>{m.email}</div>
                    </ListItem>
                  ))}
                </List>
              </Card>
            )}
            <List>
              {active.map((m) => (
                <ListItem key={m.id} leading={<Avatar name={`${m.firstName} ${m.lastName}`} id={m.id} />}>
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
          </Stack>
        );
      }}
    </Screen>
  );
}
