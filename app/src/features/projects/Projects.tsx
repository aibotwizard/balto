// T5 Projects (UC-21): the GitLab projects the team tracks and who is allocated to each.
import { useState, type FormEvent } from 'react';
import { Banner, Button, Card, CardHeader, Checkbox, Chip, EmptyState, Form, Inline, List, ListItem, Sheet, Stack, TextField } from '../../design_system';
import { ApiError, api, messageOf, type Schemas } from '../../platform/api';
import { Screen } from '../../platform/Screen';
import { useLive } from '../../platform/live';
import { useMember } from '../../platform/session';

type Project = Schemas['Project'];

export function Projects() {
  const { isAdmin } = useMember();
  const projects = useLive<Schemas['ProjectList']>('/projects');
  const members = useLive<Schemas['MemberList']>('/members');
  const [url, setUrl] = useState('');
  const [error, setError] = useState<string>();
  const [busy, setBusy] = useState(false);
  const [editing, setEditing] = useState<Project>();
  const [chosen, setChosen] = useState<string[]>([]);
  const [failure, setFailure] = useState<string>();

  const add = async (event: FormEvent) => {
    event.preventDefault();
    setBusy(true);
    setError(undefined);
    try {
      await api.post('/projects', { url: url.trim() });
      setUrl('');
      await projects.reload();
    } catch (caught) {
      setError(messageOf(caught));
    } finally {
      setBusy(false);
    }
  };
  const change = async (id: string, patch: Schemas['ProjectPatch']) => {
    setFailure(undefined);
    try {
      await api.patch(`/projects/${id}`, patch);
      setEditing(undefined);
      await Promise.all([projects.reload(), members.reload()]);
    } catch (caught) {
      setFailure(caught instanceof ApiError ? caught.message : messageOf(caught));
    }
  };
  const active = members.data?.members.filter((m) => m.status === 'active') ?? [];

  return (
    <Screen live={projects} title="Projects" subtitle="The GitLab projects this team tracks">
      {({ projects: list }) => (
        <Stack gap={4}>
          {failure && <Banner tone="danger">{failure}</Banner>}
          <Card>
            <CardHeader title="Add a project" />
            <Form onSubmit={add}>
              <Stack gap={3}>
                <TextField
                  label="Project address in GitLab"
                  name="projectUrl"
                  value={url}
                  onChange={(e) => setUrl(e.target.value)}
                  placeholder="https://gitlab.company.com/group/project"
                  hint="It fills with merge requests when a member next opens it in GitLab. The extension can also add a project for you."
                  {...(error ? { error } : {})}
                />
                <Inline><Button type="submit" variant="primary" busy={busy}>Add project</Button></Inline>
              </Stack>
            </Form>
          </Card>
          {list.length === 0 ? (
            <EmptyState title="No projects yet">Paste a project&apos;s address above, or open its merge requests in GitLab with the extension.</EmptyState>
          ) : (
            <List>
              {list.map((p) => (
                <ListItem
                  key={p.id}
                  trailing={
                    isAdmin ? (
                      <Inline gap={2}>
                        <Button size="sm" variant="secondary" onClick={() => { setEditing(p); setChosen(p.memberIds); }}>Members</Button>
                        <Button size="sm" variant="quiet" onClick={() => void change(p.id, { archived: !p.archived })}>{p.archived ? 'Restore' : 'Archive'}</Button>
                      </Inline>
                    ) : undefined
                  }
                >
                  <Inline gap={2}>
                    <strong>{p.name}</strong>
                    {p.archived && <Chip>Archived</Chip>}
                    {p.warnings.includes('fewer_than_two_members') && <Chip tone="warn">Fewer than two members</Chip>}
                  </Inline>
                  <div>{p.gitlabPath}</div>
                  <div>{p.openMrCount} open · {p.memberIds.length} {p.memberIds.length === 1 ? 'member' : 'members'}</div>
                </ListItem>
              ))}
            </List>
          )}
          <Sheet
            open={editing !== undefined}
            onClose={() => setEditing(undefined)}
            title={editing ? `Who works on ${editing.name}` : ''}
            footer={<Button variant="primary" onClick={() => editing && void change(editing.id, { memberIds: chosen })}>Save</Button>}
          >
            <Stack gap={2}>
              <p>Only allocated members review in this project.</p>
              {active.map((m) => (
                <Checkbox
                  key={m.id}
                  label={`${m.firstName} ${m.lastName}`}
                  checked={chosen.includes(m.id)}
                  onChange={(e) => setChosen((ids) => (e.target.checked ? [...ids, m.id] : ids.filter((id) => id !== m.id)))}
                />
              ))}
              {chosen.length < 2 && <Banner tone="warn">With fewer than two members, a merge request by one of them may have nobody to review it.</Banner>}
            </Stack>
          </Sheet>
        </Stack>
      )}
    </Screen>
  );
}
